import { Link } from 'react-router-dom';
import { CONDITION, price, timeAgo } from '../format.js';
import { useCart } from '../cart.jsx';

const GRADIENTS = [
  ['#fde68a', '#fca5a5'], ['#a7f3d0', '#93c5fd'], ['#c4b5fd', '#f9a8d4'], ['#fdba74', '#fde047'],
  ['#99f6e4', '#a5b4fc'], ['#fecaca', '#fed7aa'], ['#bbf7d0', '#fef08a'], ['#bae6fd', '#ddd6fe'],
];

export function ProductImage({ imageUrl, icon, id = 0, className = '' }) {
  if (imageUrl) return <img src={imageUrl} alt="" className={`pimg ${className}`} loading="lazy" />;
  const [a, b] = GRADIENTS[id % GRADIENTS.length];
  return (
    <div className={`pimg pimg-placeholder ${className}`} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} aria-hidden="true">
      <span>{icon || '📦'}</span>
    </div>
  );
}

export default function ProductCard({ product }) {
  const { add } = useCart();
  return (
    <article className="card">
      <Link to={`/product/${product.id}`} className="card-media">
        <ProductImage imageUrl={product.imageUrl} icon={product.category?.icon} id={product.id} />
        <span className={`chip chip-${product.condition}`}>{CONDITION[product.condition]}</span>
      </Link>
      <div className="card-body">
        <Link to={`/product/${product.id}`} className="card-title">{product.title}</Link>
        <div className="card-meta muted">📍 {product.location} · {timeAgo(product.createdAt)}</div>
        <div className="card-foot">
          <strong className="price">{price(product.priceMinor)}</strong>
          <button className="icon-btn small" onClick={() => add(product)} disabled={product.stock < 1} title="კალათაში დამატება" aria-label="კალათაში დამატება">🛒</button>
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({ items }) {
  if (!items?.length) return <div className="empty muted">განცხადებები ვერ მოიძებნა</div>;
  return <div className="grid">{items.map((p) => <ProductCard key={p.id} product={p} />)}</div>;
}
