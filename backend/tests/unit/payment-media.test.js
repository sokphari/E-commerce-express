const { decodeDataUrl } = require("../../src/services/payment-media.service");

const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/O8sAAAAASUVORK5CYII=";

describe("payment evidence image validation", () => {
  test("accepts a structurally valid PNG and identifies its actual type", () => {
    const image = decodeDataUrl(validPng);
    expect(image.type).toBe("image/png");
    expect(image.ext).toBe("png");
    expect(image.data.subarray(1, 4).toString()).toBe("PNG");
  });

  test("rejects content whose declared data URL type does not match its bytes", () => {
    expect(() => decodeDataUrl("data:image/png;base64,ZXZpbA==")).toThrow("valid PNG");
  });

  test("rejects malformed image structure even when the file signature matches", () => {
    expect(() => decodeDataUrl("data:image/png;base64,iVBORw0KGgoAAAA=" )).toThrow("valid PNG");
  });

  test("rejects unsupported formats and non-base64 data URLs", () => {
    expect(() => decodeDataUrl("data:image/svg+xml;base64,PHN2Zy8+" )).toThrow("valid PNG");
    expect(() => decodeDataUrl("data:image/png,not-base64" )).toThrow("valid PNG");
  });
});
