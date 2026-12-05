import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { ProductImage } from '../components/ProductCard.jsx';

const EMPTY = { title: '', category: '', price: '', condition: 'new', stock: '1', location: 'თბილისი', imageUrl: '', description: '' };

export default function ListingForm() {
  const { id } = useParams();
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const [categories, setCategories] = useState([]);
  const [cities, setCities] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api('/categories').then((c) => { setCategories(c); setForm((f) => ({ ...f, category: f.category || c[0]?.slug || '' })); });
    api('/meta').then((m) => setCities(m.cities.filter((c) => c !== 'სხვა')));
  }, []);
  useEffect(() => {
    if (!id || !user) return;
    api(`/my/products/${id}`).then((p) => setForm({
      title: p.title, category: p.category.slug, price: String(p.priceMinor / 100), condition: p.condition,
      stock: String(p.stock), location: p.location, imageUrl: p.imageUrl || '', description: p.description,
    })).catch((e) => setError(e.message));
  }, [id, user]);

  if (ready && !user) return <Navigate to={`/login?next=${encodeURIComponent(id ? `/listings/${id}/edit` : '/listings/new')}`} replace />;

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const icon = categories.find((c) => c.slug === form.category)?.icon;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const body = { ...form, stock: Number(form.stock) };
      const p = id ? await api(`/products/${id}`, { method: 'PATCH', body }) : await api('/products', { method: 'POST', body });
      navigate(`/product/${p.id}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className="container">
      <h1>{id ? 'განცხადების რედაქტირება' : 'ახალი განცხადება'}</h1>
      <form className="checkout-layout" onSubmit={submit}>
        <div className="panel form">
          {error && <div className="alert bad">{error}</div>}
          <label>სათაური<input required minLength={3} maxLength={120} value={form.title} onChange={set('title')} placeholder="მაგ. iPhone 13, 128GB, შავი" /></label>
          <div className="row2">
            <label>კატეგორია<select value={form.category} onChange={set('category')}>{categories.map((c) => <option key={c.slug} value={c.slug}>{c.icon} {c.name}</option>)}</select></label>
            <label>მდგომარეობა<select value={form.condition} onChange={set('condition')}><option value="new">ახალი</option><option value="used">მეორადი</option></select></label>
          </div>
          <div className="row3">
            <label>ფასი (₾)<input required inputMode="decimal" value={form.price} onChange={set('price')} placeholder="0.00" /></label>
            <label>რაოდენობა<input type="number" min={0} required value={form.stock} onChange={set('stock')} /></label>
            <label>მდებარეობა<select value={form.location} onChange={set('location')}>{cities.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
          <label>სურათის ბმული (არასავალდებულო)<input type="url" value={form.imageUrl} onChange={set('imageUrl')} placeholder="https://..." /></label>
          <label>აღწერა<textarea rows={6} maxLength={4000} value={form.description} onChange={set('description')} placeholder="მდგომარეობა, კომპლექტაცია, მიწოდება..." /></label>
          <button className="btn btn-primary btn-lg" disabled={busy}>{id ? 'შენახვა' : 'გამოქვეყნება'}</button>
        </div>
        <aside className="panel">
          <h3>გადახედვა</h3>
          <ProductImage imageUrl={form.imageUrl} icon={icon} id={Number(id) || 3} className="preview" />
          <p><b>{form.title || 'სათაური'}</b></p>
          <p className="price">{form.price ? `${form.price} ₾` : '— ₾'}</p>
        </aside>
      </form>
    </div>
  );
}
