import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth.jsx';

function useNext() {
  const [params] = useSearchParams();
  const next = params.get('next') || '/me';
  return next.startsWith('/') && !next.startsWith('//') ? next : '/me';
}

export function Login() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const next = useNext();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await login(email, password); navigate(next); } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <div className="container auth">
      <form className="panel form" onSubmit={submit}>
        <h1>შესვლა</h1>
        {error && <div className="alert bad">{error}</div>}
        <label>ელფოსტა<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
        <label>პაროლი<input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></label>
        <button className="btn btn-primary btn-lg block" disabled={busy}>შესვლა</button>
        <p className="muted center">არ გაქვს ანგარიში? <Link to={`/register?next=${encodeURIComponent(next)}`}>რეგისტრაცია</Link></p>
      </form>
    </div>
  );
}

export function Register() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const next = useNext();
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { await register(form); navigate(next); } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <div className="container auth">
      <form className="panel form" onSubmit={submit}>
        <h1>რეგისტრაცია</h1>
        {error && <div className="alert bad">{error}</div>}
        <label>სახელი<input required minLength={2} value={form.name} onChange={set('name')} autoComplete="name" /></label>
        <label>ელფოსტა<input type="email" required value={form.email} onChange={set('email')} autoComplete="email" /></label>
        <label>ტელეფონი<input required minLength={5} value={form.phone} onChange={set('phone')} autoComplete="tel" /></label>
        <label>პაროლი (მინ. 8 სიმბოლო)<input type="password" required minLength={8} value={form.password} onChange={set('password')} autoComplete="new-password" /></label>
        <button className="btn btn-primary btn-lg block" disabled={busy}>ანგარიშის შექმნა</button>
        <p className="muted center">უკვე გაქვს ანგარიში? <Link to={`/login?next=${encodeURIComponent(next)}`}>შესვლა</Link></p>
      </form>
    </div>
  );
}
