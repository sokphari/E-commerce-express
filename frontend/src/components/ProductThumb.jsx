import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

function artworkPosition(name = "") {
  const index = [...name].reduce((value, character) => (value * 31 + character.charCodeAt(0)) >>> 0, 7) % 6;
  const columns = ["0%", "50%", "100%"];
  const rows = ["0%", "100%"];
  return `${columns[index % 3]} ${rows[Math.floor(index / 3)]}`;
}

export default function ProductThumb({ name, imageUrl, to, className = "", ariaLabel }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [imageUrl]);

  const classes = `product-image ${className}`.trim();
  const image = imageUrl && !imageFailed
    ? <img src={imageUrl} alt={name || "Product"} loading="lazy" onError={() => setImageFailed(true)} />
    : <span className="product-artwork" style={{ backgroundPosition: artworkPosition(name) }} role="img" aria-label={`Illustrative product image for ${name || "phone"}`} />;

  if (to) {
    return (
      <Link to={to} className={classes} aria-label={ariaLabel || name}>
        {image}
      </Link>
    );
  }

  return <div className={classes} aria-hidden={!imageUrl}>{image}</div>;
}
