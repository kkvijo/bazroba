import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { ProductGrid } from '../components/ProductCard.jsx';

export default function Home() {
  const [categories, setCategories] = useState([]);
  const [latest, setLatest] = useState(null);
  const [popular, setPopular] = useState(null);

  useEffect(() => {
    api('/categories').then(setCategories).catch(() => {});
    api('/products?sort=new&pageSize=10').then((d) => setLatest(d.items)).catch(() => setLatest([]));
    api('/products?sort=popular&pageSize=5').then((d) => setPopular(d.items)).catch(() => setPopular([]));
  }, []);

  return (
    <div className="container">
      <section className="hero">
        <div>
          <h1>იყიდე და გაყიდე<br />ერთ სივრცეში</h1>
          <p>ათასობით ახალი და მეორადი ნივთი მთელი საქართველოდან. გადაიხადე ბარათით უსაფრთხოდ.</p>
          <div className="hero-actions">
            <Link to="/search" className="btn btn-primary btn-lg">დაიწყე ძიება</Link>
            <Link to="/listings/new" className="btn btn-light btn-lg">გაყიდე ნივთი</Link>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">🛍️</div>
      </section>

      <section className="section">
        <h2>კატეგორიები</h2>
        <div className="cat-grid">
          {categories.map((c) => (
            <Link key={c.slug} to={`/search?category=${c.slug}`} className="cat-tile">
              <span className="cat-icon">{c.icon}</span>
              <span className="cat-name">{c.name}</span>
              <span className="muted small">{c.count} განცხადება</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head"><h2>🔥 პოპულარული</h2><Link to="/search?sort=popular">ყველა →</Link></div>
        {popular ? <ProductGrid items={popular} /> : <div className="loading">იტვირთება…</div>}
      </section>

      <section className="section">
        <div className="section-head"><h2>ახალი განცხადებები</h2><Link to="/search?sort=new">ყველა →</Link></div>
        {latest ? <ProductGrid items={latest} /> : <div className="loading">იტვირთება…</div>}
      </section>

      <section className="trust">
        <div><span>🔒</span><b>უსაფრთხო გადახდა</b><p className="muted">ბარათის მონაცემებს ჩვენ ვერ ვხედავთ — გადახდა ბანკის გვერდზე ხდება.</p></div>
        <div><span>🚚</span><b>მიწოდება</b><p className="muted">მიწოდება ყველა დიდ ქალაქში.</p></div>
        <div><span>💬</span><b>პირდაპირ გამყიდველთან</b><p className="muted">დაუკავშირდი გამყიდველს ტელეფონით.</p></div>
      </section>
    </div>
  );
}
