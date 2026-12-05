import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api, rememberedOrders } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ORDER_STATUS, price } from '../format.js';
import { ProductImage } from '../components/ProductCard.jsx';

export default function Me() {
  const { user, ready } = useAuth();
  const [tab, setTab] = useState('listings');
  const [listings, setListings] = useState(null);
  const [orders, setOrders] = useState(null);

  const loadListings = () => api('/my/products').then((d) => setListings(d.items)).catch(() => setListings([]));
  useEffect(() => {
    if (!user) return;
    loadListings();
    api('/my/orders').then(async (mine) => {
      // Add guest orders placed from this browser before signing in.
      const known = new Set(mine.map((o) => o.id));
      const guest = await Promise.all(rememberedOrders().filter((r) => !known.has(r.id)).map((r) =>
        api(`/orders/${r.id}?t=${encodeURIComponent(r.token)}`).then((o) => ({ ...o, publicToken: r.token })).catch(() => null)));
      setOrders([...mine, ...guest.filter(Boolean)].sort((a, b) => b.id - a.id));
    }).catch(() => setOrders([]));
  }, [user]);

  if (ready && !user) return <Navigate to="/login?next=/me" replace />;
  if (!user) return <div className="container loading">იტვირთება…</div>;

  const toggle = async (p) => { await api(`/products/${p.id}`, { method: 'PATCH', body: { status: p.status === 'active' ? 'hidden' : 'active' } }); loadListings(); };
  const remove = async (p) => { if (window.confirm(`წაიშალოს „${p.title}“?`)) { await api(`/products/${p.id}`, { method: 'DELETE' }); loadListings(); } };

  return (
    <div className="container">
      <div className="profile-head">
        <div className="avatar big">{user.name.slice(0, 1)}</div>
        <div><h1>{user.name}</h1><div className="muted">{user.email} · {user.phone}</div></div>
        <Link to="/listings/new" className="btn btn-primary">+ ახალი განცხადება</Link>
      </div>
      <div className="tabs">
        <button className={tab === 'listings' ? 'active' : ''} onClick={() => setTab('listings')}>ჩემი განცხადებები {listings && `(${listings.length})`}</button>
        <button className={tab === 'orders' ? 'active' : ''} onClick={() => setTab('orders')}>ჩემი შეკვეთები {orders && `(${orders.length})`}</button>
      </div>

      {tab === 'listings' && (
        <div className="panel">
          {!listings ? <div className="loading">იტვირთება…</div> : listings.length === 0 ? <div className="empty muted">ჯერ არ გაქვს განცხადება</div> : listings.map((p) => (
            <div key={p.id} className="cart-row">
              <ProductImage imageUrl={p.imageUrl} icon={p.category.icon} id={p.id} className="thumb" />
              <div className="cart-title">
                <Link to={`/product/${p.id}`}>{p.title}</Link>
                <div className="muted small">{price(p.priceMinor)} · მარაგი {p.stock} · 👁 {p.views} · {p.status === 'active' ? 'აქტიური' : 'დამალული'}</div>
              </div>
              <Link className="btn btn-ghost" to={`/listings/${p.id}/edit`}>რედაქტირება</Link>
              <button className="btn btn-ghost" onClick={() => toggle(p)}>{p.status === 'active' ? 'დამალვა' : 'გამოჩენა'}</button>
              <button className="link danger" onClick={() => remove(p)}>წაშლა</button>
            </div>
          ))}
        </div>
      )}

      {tab === 'orders' && (
        <div className="panel">
          {!orders ? <div className="loading">იტვირთება…</div> : orders.length === 0 ? <div className="empty muted">შეკვეთები არ არის</div> : orders.map((o) => {
            const st = ORDER_STATUS[o.status] ?? { label: o.status, tone: 'muted' };
            return (
              <Link key={o.id} to={`/orders/${o.id}?t=${encodeURIComponent(o.publicToken)}`} className="order-row">
                <b>#{o.id}</b>
                <span className="ellipsis">{o.items.map((i) => i.title).join(', ')}</span>
                <span className={`status status-${st.tone}`}>{st.label}</span>
                <strong>{price(o.totalMinor)}</strong>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
