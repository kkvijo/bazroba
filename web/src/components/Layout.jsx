import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useCart } from '../cart.jsx';
import { LEGAL_PAGES } from '../pages/Legal.jsx';

export default function Layout() {
  const { user, logout } = useAuth();
  const { count } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  const [categories, setCategories] = useState([]);
  const [payments, setPayments] = useState(null);
  const [shop, setShop] = useState(null);

  useEffect(() => {
    api('/categories').then(setCategories).catch(() => {});
    api('/meta').then((m) => { setPayments(m.payments); setShop(m.shop); }).catch(() => {});
  }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);
  useEffect(() => { if (location.pathname === '/search') setQ(params.get('q') ?? ''); }, [location.pathname, params]);

  const submit = (e) => {
    e.preventDefault();
    navigate(`/search${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
  };

  return (
    <>
      {payments?.rail === 'simulator' && (
        <div className="devbar">სატესტო რეჟიმი: გადახდები მიდის ლოკალურ სიმულატორზე, რეალური თანხა არ ჩამოიჭრება.</div>
      )}
      <header className="header">
        <div className="container header-row">
          <Link to="/" className="logo"><span className="logo-mark">ბ</span><span>ბაზრობა</span></Link>
          <form className="search" onSubmit={submit} role="search">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="მოძებნე პროდუქტი, მაგ. iPhone, დივანი..." aria-label="ძიება" />
            <button type="submit" aria-label="ძებნა">🔍</button>
          </form>
          <nav className="header-actions">
            <Link to="/listings/new" className="btn btn-primary">+ დამატება</Link>
            <Link to="/cart" className="icon-btn" aria-label="კალათა">🛒{count > 0 && <span className="badge">{count}</span>}</Link>
            {user ? (
              <div className="user-menu">
                <Link to="/me" className="icon-btn" title={user.name}>👤</Link>
                <button className="link" onClick={logout}>გასვლა</button>
              </div>
            ) : (
              <Link to="/login" className="btn btn-ghost">შესვლა</Link>
            )}
          </nav>
        </div>
        <div className="catbar">
          <div className="container catbar-row">
            {categories.map((c) => (
              <NavLink key={c.slug} to={`/search?category=${c.slug}`} className="cat-link">{c.icon} {c.name}</NavLink>
            ))}
          </div>
        </div>
      </header>
      <main><Outlet /></main>
      <footer className="footer">
        <div className="container footer-row">
          <div>
            <div className="logo small"><span className="logo-mark">ბ</span><span>ბაზრობა</span></div>
            <p className="muted">იყიდე და გაყიდე მარტივად. უსაფრთხო ონლაინ გადახდა ბარათით.</p>
          </div>
          <div>
            <h4>მყიდველს</h4>
            <Link to="/search">ყველა განცხადება</Link>
            <Link to="/cart">კალათა</Link>
            <Link to="/me">ჩემი შეკვეთები</Link>
          </div>
          <div>
            <h4>გამყიდველს</h4>
            <Link to="/listings/new">განცხადების დამატება</Link>
            <Link to="/me">ჩემი განცხადებები</Link>
          </div>
          <div>
            <h4>ინფორმაცია</h4>
            {LEGAL_PAGES.map(([k, label]) => <Link key={k} to={`/info/${k}`}>{label}</Link>)}
          </div>
        </div>
        <div className="container copyright muted">
          © {new Date().getFullYear()} {shop?.legalName || 'ბაზრობა'}{shop?.address ? ` · ${shop.address}` : ''} · გადახდა: TBC Checkout (Visa, Mastercard)
        </div>
      </footer>
    </>
  );
}
