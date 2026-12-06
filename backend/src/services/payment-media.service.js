const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const env = require("../config/env");

const MAX_BYTES = 5 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;
const TYPES = {
  "image/png": { ext: "png", signature: Buffer.from([137,80,78,71,13,10,26,10]) },
  "image/jpeg": { ext: "jpg", signature: Buffer.from([255,216,255]) },
  "image/webp": { ext: "webp", signature: Buffer.from("RIFF") },
};

function invalid(message = "Upload a valid PNG, JPG, or WEBP image (maximum 5 MB)") {
  throw Object.assign(new Error(message), { statusCode: 400 });
}

function checkDimensions(width, height) {
  if (!width || !height || width > 6000 || height > 6000 || width * height > MAX_PIXELS) invalid("Image dimensions exceed the supported limit");
}

function inspectPng(data) {
  if (data.length < 45 || !data.subarray(12, 16).equals(Buffer.from("IHDR"))) invalid();
  const width=data.readUInt32BE(16),height=data.readUInt32BE(20),depth=data[24],color=data[25],interlace=data[28];
  checkDimensions(width,height);
  const channels={0:1,2:3,3:1,4:2,6:4}[color];
  if (!channels || ![1,2,4,8,16].includes(depth) || interlace!==0) invalid("Unsupported PNG encoding");
  const compressed=[];let offset=8,ended=false;
  while(offset+12<=data.length){const size=data.readUInt32BE(offset);if(size>MAX_BYTES||offset+12+size>data.length)invalid();const type=data.toString("ascii",offset+4,offset+8);const body=data.subarray(offset+8,offset+8+size);if(type==="IDAT")compressed.push(body);if(type==="IEND"){ended=size===0;offset+=12;break;}offset+=12+size;}
  if(!ended||!compressed.length||offset!==data.length)invalid();
  const rowBytes=Math.ceil(width*channels*depth/8)+1;let decoded;
  try{decoded=zlib.inflateSync(Buffer.concat(compressed),{maxOutputLength:rowBytes*height});}catch{invalid();}
  if(decoded.length!==rowBytes*height)invalid();
}

function inspectJpeg(data) {
  if(data.length<16||data.at(-2)!==255||data.at(-1)!==217)invalid();
  let i=2,dimensions=false,scan=false;
  while(i<data.length-4){if(data[i]!==255){i++;continue;}while(data[i]===255)i++;const marker=data[i++];if(marker===217)break;if(marker===218){scan=true;break;}if(marker===216||marker===1||(marker>=208&&marker<=215))continue;if(i+2>data.length)invalid();const length=data.readUInt16BE(i);if(length<2||i+length>data.length)invalid();if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){if(length<7)invalid();checkDimensions(data.readUInt16BE(i+5),data.readUInt16BE(i+3));dimensions=true;}i+=length;}
  if(!dimensions||!scan)invalid();
}

function inspectWebp(data) {
  if(data.length<30||data.toString("ascii",8,12)!=="WEBP"||data.readUInt32LE(4)+8!==data.length)invalid();
  const kind=data.toString("ascii",12,16);let width,height;
  if(kind==="VP8X"){width=1+data.readUIntLE(24,3);height=1+data.readUIntLE(27,3);}
  else if(kind==="VP8 "){if(data[23]!==157||data[24]!==1||data[25]!==42)invalid();width=data.readUInt16LE(26)&0x3fff;height=data.readUInt16LE(28)&0x3fff;}
  else if(kind==="VP8L"){if(data[20]!==47)invalid();width=1+data[21]+((data[22]&0x3f)<<8);height=1+(data[22]>>6)+(data[23]<<2)+((data[24]&0x0f)<<10);}
  else invalid();
  checkDimensions(width,height);
}

function decodeDataUrl(dataUrl) {
  if(typeof dataUrl!=="string"||dataUrl.length>Math.ceil(MAX_BYTES*4/3)+128)invalid();
  const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if(!match)invalid();const type=match[1],data=Buffer.from(match[2],"base64");
  if(!data.length||data.length>MAX_BYTES||data.toString("base64")!==match[2])invalid();
  if(!data.subarray(0,TYPES[type].signature.length).equals(TYPES[type].signature))invalid();
  if(type==="image/png")inspectPng(data);else if(type==="image/jpeg")inspectJpeg(data);else inspectWebp(data);
  return{data,type,ext:TYPES[type].ext};
}

function baseDir(){return path.resolve(env.paymentMediaDir);}
async function save(dataUrl,kind){const {data,type,ext}=decodeDataUrl(dataUrl);const key=`${crypto.randomUUID()}.${ext}`;const dir=path.join(baseDir(),kind);await fs.mkdir(dir,{recursive:true,mode:kind==="private"?0o700:0o755});const target=path.join(dir,key);await fs.writeFile(target,data,{flag:"wx",mode:kind==="private"?0o600:0o644});return{key,type,bytes:data.length};}
async function saveQr(dataUrl){return save(dataUrl,"public");}
async function saveReceipt(dataUrl){return save(dataUrl,"private");}
async function readQr(key){if(!/^[0-9a-f-]{36}\.(png|jpg|webp)$/i.test(key||""))return null;const target=path.join(baseDir(),"public",key);try{await fs.access(target);return{path:target,type:key.endsWith(".png")?"image/png":key.endsWith(".webp")?"image/webp":"image/jpeg"};}catch(error){if(error.code==="ENOENT")return null;throw error;}}
async function readPrivate(key){if(!/^[0-9a-f-]{36}\.(png|jpg|webp)$/i.test(key||""))return null;try{return{data:await fs.readFile(path.join(baseDir(),"private",key)),type:key.endsWith(".png")?"image/png":key.endsWith(".webp")?"image/webp":"image/jpeg"};}catch(error){if(error.code==="ENOENT")return null;throw error;}}
async function removePrivate(key){if(/^[0-9a-f-]{36}\.(png|jpg|webp)$/i.test(key||""))await fs.unlink(path.join(baseDir(),"private",key)).catch(()=>{});}
async function removeQr(key){if(/^[0-9a-f-]{36}\.(png|jpg|webp)$/i.test(key||""))await fs.unlink(path.join(baseDir(),"public",key)).catch(()=>{});}
module.exports={decodeDataUrl,saveQr,saveReceipt,readQr,readPrivate,removePrivate,removeQr};
