import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, rememberOrder } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useCart } from '../cart.jsx';
import { price } from '../format.js';

export default function Checkout() {
  const { items, totalMinor, clear } = useCart();
  const { user } = useAuth();
  const navigate = useNavigate();
  const [cities, setCities] = useState(['თბილისი']);
  const [form, setForm] = useState({ name: '', phone: '', email: '', city: 'თბილისი', address: '' });
  const [busy, setBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { api('/meta').then((m) => setCities(m.cities)).catch(() => {}); }, []);
  useEffect(() => { if (user) setForm((f) => ({ ...f, name: f.name || user.name, phone: f.phone || user.phone || '', email: f.email || user.email })); }, [user]);

  if (!items.length) return <div className="container empty"><h2>კალათა ცარიელია</h2><Link to="/search">დაბრუნება</Link></div>;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const { order, token } = await api('/orders', {
        method: 'POST',
        body: { items: items.map((i) => ({ productId: i.productId, qty: i.qty })), customer: form, expectedTotalMinor: totalMinor },
      });
      rememberOrder(order.id, token);
      clear();
      try {
        const pay = await api(`/orders/${order.id}/pay?t=${encodeURIComponent(token)}`, { method: 'POST' });
        window.location.assign(pay.approvalUrl);
      } catch {
        navigate(`/orders/${order.id}?t=${encodeURIComponent(token)}`); // order saved; pay later from its page
      }
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="container">
      <h1>შეკვეთის გაფორმება</h1>
      <form className="checkout-layout" onSubmit={submit}>
        <div className="panel form">
          <h3>მიწოდების ინფორმაცია</h3>
          <label>სახელი და გვარი<input required minLength={2} value={form.name} onChange={set('name')} autoComplete="name" /></label>
          <div className="row2">
            <label>ტელეფონი<input required minLength={5} value={form.phone} onChange={set('phone')} autoComplete="tel" placeholder="5XX XX XX XX" /></label>
            <label>ელფოსტა (არასავალდებულო)<input type="email" value={form.email} onChange={set('email')} autoComplete="email" /></label>
          </div>
          <div className="row2">
            <label>ქალაქი
              <select value={form.city} onChange={set('city')}>{cities.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
            <label>მისამართი<input required minLength={4} value={form.address} onChange={set('address')} autoComplete="street-address" placeholder="ქუჩა, სახლი, ბინა" /></label>
          </div>
          {!user && <p className="muted small">გაქვს ანგარიში? <Link to="/login">შედი</Link>, რომ შეკვეთები პროფილში გამოჩნდეს.</p>}
        </div>
        <aside className="panel summary">
          <h3>შენი შეკვეთა</h3>
          {items.map((i) => (
            <div key={i.productId} className="sum-row"><span className="ellipsis">{i.title} × {i.qty}</span><span>{price(i.qty * i.priceMinor)}</span></div>
          ))}
          <div className="sum-row"><span>მიწოდება</span><span className="ok">უფასო</span></div>
          <div className="sum-row total"><span>გადასახდელი</span><span>{price(totalMinor)}</span></div>
          <label className="consent">
            <input type="checkbox" required checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            <span>ვეთანხმები <Link to="/info/terms" target="_blank">წესებსა და პირობებს</Link>, <Link to="/info/returns" target="_blank">დაბრუნების</Link> და <Link to="/info/delivery" target="_blank">მიწოდების</Link> პირობებს</span>
          </label>
          {error && <div className="alert bad">{error}</div>}
          <button className="btn btn-primary btn-lg block" disabled={busy || !agreed}>{busy ? 'გადამისამართება…' : `გადახდა ${price(totalMinor)}`}</button>
          <p className="muted small center">🔒 გადახდა მოხდება ბანკის დაცულ გვერდზე (TBC Checkout). ბარათის მონაცემები ჩვენთან არ ინახება.</p>
        </aside>
      </form>
    </div>
  );
}
