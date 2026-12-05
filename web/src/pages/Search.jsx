import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { ProductGrid } from '../components/ProductCard.jsx';

const SORTS = [['new', 'ახალი'], ['popular', 'პოპულარული'], ['price_asc', 'ფასი: ზრდადი'], ['price_desc', 'ფასი: კლებადი']];

export default function Search() {
  const [params, setParams] = useSearchParams();
  const [categories, setCategories] = useState([]);
  const [data, setData] = useState(null);
  const [min, setMin] = useState(params.get('min') ?? '');
  const [max, setMax] = useState(params.get('max') ?? '');

  const get = (k) => params.get(k) ?? '';
  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    if (!('page' in patch)) next.delete('page');
    setParams(next);
  };

  useEffect(() => { api('/categories').then(setCategories).catch(() => {}); }, []);
  useEffect(() => {
    setData(null);
    const query = Object.fromEntries(params.entries());
    api(`/products${qs({ ...query, pageSize: 20 })}`).then(setData).catch(() => setData({ items: [], total: 0, page: 1, pages: 1 }));
  }, [params]);

  const category = categories.find((c) => c.slug === get('category'));
  const page = Number(get('page') || 1);

  return (
    <div className="container search-page">
      <aside className="filters">
        <h3>კატეგორია</h3>
        <button className={`filter-item ${!get('category') ? 'active' : ''}`} onClick={() => update({ category: '' })}>ყველა</button>
        {categories.map((c) => (
          <button key={c.slug} className={`filter-item ${get('category') === c.slug ? 'active' : ''}`} onClick={() => update({ category: c.slug })}>
            {c.icon} {c.name} <span className="muted">{c.count}</span>
          </button>
        ))}
        <h3>ფასი (₾)</h3>
        <form className="price-range" onSubmit={(e) => { e.preventDefault(); update({ min, max }); }}>
          <input inputMode="decimal" placeholder="დან" value={min} onChange={(e) => setMin(e.target.value)} />
          <input inputMode="decimal" placeholder="მდე" value={max} onChange={(e) => setMax(e.target.value)} />
          <button className="btn btn-ghost" type="submit">✓</button>
        </form>
        <h3>მდგომარეობა</h3>
        {[['', 'ყველა'], ['new', 'ახალი'], ['used', 'მეორადი']].map(([v, l]) => (
          <label key={v} className="radio"><input type="radio" name="cond" checked={get('condition') === v} onChange={() => update({ condition: v })} /> {l}</label>
        ))}
      </aside>

      <section>
        <div className="results-head">
          <div>
            <h1>{get('q') ? `„${get('q')}“` : category ? `${category.icon} ${category.name}` : 'ყველა განცხადება'}</h1>
            <span className="muted">{data ? `${data.total} განცხადება` : 'იტვირთება…'}</span>
          </div>
          <select value={get('sort') || 'new'} onChange={(e) => update({ sort: e.target.value })} aria-label="სორტირება">
            {SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
        {data ? <ProductGrid items={data.items} /> : <div className="loading">იტვირთება…</div>}
        {data && data.pages > 1 && (
          <div className="pager">
            <button className="btn btn-ghost" disabled={page <= 1} onClick={() => update({ page: String(page - 1) })}>← წინა</button>
            <span>{page} / {data.pages}</span>
            <button className="btn btn-ghost" disabled={page >= data.pages} onClick={() => update({ page: String(page + 1) })}>შემდეგი →</button>
          </div>
        )}
      </section>
    </div>
  );
}
