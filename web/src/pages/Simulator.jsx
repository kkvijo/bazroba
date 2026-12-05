import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { price } from '../format.js';

// Local stand-in for the bank's payment page. Only served when PAYMENT_RAIL=simulator.
const OUTCOMES = [
  ['success', '✅ წარმატებული გადახდა', 'btn-primary'],
  ['decline', '❌ ბარათი უარყოფილია', 'btn-light'],
  ['success_lost_callback', '📭 წარმატება, callback დაიკარგა', 'btn-light'],
  ['wrong_amount', '⚠️ ჩამოიჭრა სხვა თანხა (ტესტი)', 'btn-light'],
];

export default function Simulator() {
  const { payId } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => { api(`/dev/simulator/${payId}`).then(setInfo).catch((e) => setError(e.message)); }, [payId]);

  const act = async (outcome) => {
    setBusy(true);
    try {
      const r = await api(`/dev/simulator/${payId}`, { method: 'POST', body: { outcome } });
      window.location.assign(r.returnUrl);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <div className="sim-page">
      <div className="sim-card">
        <div className="sim-badge">სატესტო გადახდის სიმულატორი</div>
        <p className="muted small">ეს არ არის ბანკის გვერდი. რეალური თანხა არ ჩამოიჭრება. რეალურ რეჟიმში აქ გაიხსნება TBC Checkout.</p>
        {error && <div className="alert bad">{error}</div>}
        {info && (
          <>
            <div className="sim-amount">{price(info.amountMinor)}</div>
            <div className="sim-meta">
              <div><span>შეკვეთა</span><b>#{info.orderId}</b></div>
              <div><span>merchantPaymentId</span><code>{info.merchantPaymentId}</code></div>
              <div><span>payId</span><code>{info.payId}</code></div>
              <div><span>სტატუსი</span><b>{info.status}</b></div>
            </div>
            {info.status === 'Created' ? (
              <div className="sim-actions">
                {OUTCOMES.map(([o, label, cls]) => (
                  <button key={o} className={`btn ${cls} btn-lg block`} disabled={busy} onClick={() => act(o)}>{label}</button>
                ))}
              </div>
            ) : (
              <a className="btn btn-primary block" href={info.returnUrl}>შეკვეთაზე დაბრუნება</a>
            )}
            <p className="muted small">„callback დაიკარგა“ — სერვერი სტატუსს მაინც გაიგებს: დაბრუნების გვერდიდან ან sweep-ით.</p>
          </>
        )}
      </div>
    </div>
  );
}
