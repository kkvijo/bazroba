import { Link } from 'react-router-dom';
import { useCart } from '../cart.jsx';
import { price } from '../format.js';
import { ProductImage } from '../components/ProductCard.jsx';

export default function Cart() {
  const { items, setQty, remove, totalMinor, count } = useCart();
  if (!items.length) {
    return (
      <div className="container empty">
        <div className="empty-icon">🛒</div>
        <h2>კალათა ცარიელია</h2>
        <Link to="/search" className="btn btn-primary">დაიწყე შოპინგი</Link>
      </div>
    );
  }
  return (
    <div className="container">
      <h1>კალათა <span className="muted">({count})</span></h1>
      <div className="checkout-layout">
        <div className="panel">
          {items.map((i) => (
            <div key={i.productId} className="cart-row">
              <Link to={`/product/${i.productId}`}><ProductImage imageUrl={i.imageUrl} icon={i.icon} id={i.productId} className="thumb" /></Link>
              <div className="cart-title">
                <Link to={`/product/${i.productId}`}>{i.title}</Link>
                <div className="muted small">{price(i.priceMinor)} / ც.</div>
              </div>
              <div className="qty">
                <button onClick={() => setQty(i.productId, i.qty - 1)}>−</button>
                <span>{i.qty}</span>
                <button onClick={() => setQty(i.productId, i.qty + 1)} disabled={i.stock && i.qty >= i.stock}>+</button>
              </div>
              <strong className="line-total">{price(i.qty * i.priceMinor)}</strong>
              <button className="link danger" onClick={() => remove(i.productId)} aria-label="წაშლა">✕</button>
            </div>
          ))}
        </div>
        <aside className="panel summary">
          <h3>შეჯამება</h3>
          <div className="sum-row"><span>პროდუქტები ({count})</span><span>{price(totalMinor)}</span></div>
          <div className="sum-row"><span>მიწოდება</span><span className="ok">უფასო</span></div>
          <div className="sum-row total"><span>სულ</span><span>{price(totalMinor)}</span></div>
          <Link to="/checkout" className="btn btn-primary btn-lg block">გაფორმება</Link>
        </aside>
      </div>
    </div>
  );
}
