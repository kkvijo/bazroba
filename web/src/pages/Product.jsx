import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useCart } from '../cart.jsx';
import { CONDITION, price, timeAgo } from '../format.js';
import { ProductGrid, ProductImage } from '../components/ProductCard.jsx';

export default function Product() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { add } = useCart();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [qty, setQty] = useState(1);
  const [showPhone, setShowPhone] = useState(false);
  const [added, setAdded] = useState(false);

  useEffect(() => {
    setData(null); setError(''); setQty(1); setShowPhone(false);
    api(`/products/${id}`).then(setData).catch((e) => setError(e.message));
  }, [id]);

  if (error) return <div className="container empty"><h2>{error}</h2><Link to="/search">დაბრუნება ძიებაზე</Link></div>;
  if (!data) return <div className="container loading">იტვირთება…</div>;
  const p = data.product;
  const out = p.stock < 1;

  const addToCart = () => { add(p, qty); setAdded(true); setTimeout(() => setAdded(false), 1800); };
  const buyNow = () => { add(p, qty); navigate('/checkout'); };

  return (
    <div className="container">
      <nav className="crumbs muted"><Link to="/">მთავარი</Link> / <Link to={`/search?category=${p.category.slug}`}>{p.category.name}</Link> / <span>{p.title}</span></nav>
      <div className="product">
        <div className="product-media"><ProductImage imageUrl={p.imageUrl} icon={p.category.icon} id={p.id} className="large" /></div>
        <div className="product-info">
          <div className="tags"><span className={`chip chip-${p.condition}`}>{CONDITION[p.condition]}</span><span className="muted">ID: {p.id} · 👁 {p.views} · {timeAgo(p.createdAt)}</span></div>
          <h1>{p.title}</h1>
          <div className="big-price">{price(p.priceMinor)}</div>
          <div className="muted">📍 {p.location} · მარაგში: {out ? 'ამოიწურა' : `${p.stock} ც.`}</div>

          <div className="buy-box">
            <div className="qty">
              <button onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={out}>−</button>
              <span>{qty}</span>
              <button onClick={() => setQty((q) => Math.min(p.stock, q + 1))} disabled={out || qty >= p.stock}>+</button>
            </div>
            <button className="btn btn-light btn-lg" onClick={addToCart} disabled={out}>{added ? '✓ დაემატა' : '🛒 კალათაში'}</button>
            <button className="btn btn-primary btn-lg" onClick={buyNow} disabled={out}>ყიდვა</button>
          </div>

          <div className="seller">
            <div className="avatar">{p.seller.name.slice(0, 1)}</div>
            <div>
              <b>{p.seller.name}</b>
              <div className="muted small">ბაზრობაზე {new Date(p.seller.since).toLocaleDateString('ka-GE')}-დან</div>
            </div>
            <button className="btn btn-ghost" onClick={() => setShowPhone(true)}>{showPhone ? `📞 ${p.seller.phone}` : '📞 ნომრის ნახვა'}</button>
          </div>

          <h3>აღწერა</h3>
          <p className="description">{p.description || 'აღწერა არ არის.'}</p>
        </div>
      </div>
      {data.reviews?.length > 0 && (
        <section className="section reviews">
          <h2>შეფასებები ({data.reviews.length})</h2>
          {data.reviews.map((r, i) => (
            <div key={i} className="review">
              <div className="review-head"><b>{r.author}</b><span className="stars">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</span></div>
              <p className="review-text">{r.text}</p>
            </div>
          ))}
        </section>
      )}
      {data.similar.length > 0 && (
        <section className="section"><h2>მსგავსი განცხადებები</h2><ProductGrid items={data.similar.slice(0, 5)} /></section>
      )}
    </div>
  );
}
