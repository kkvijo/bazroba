import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api.js';
import { price } from '../format.js';

/*
 * Test payment page, served only when PAYMENT_RAIL=simulator. It looks like a card checkout but:
 *  - accepts ONLY the test card numbers below; any other number is refused and cleared,
 *  - never sends the card number, expiry or CVV anywhere: the server receives only the scenario name.
 * Real card numbers belong on the bank's own page (TBC Checkout), never here.
 */
export const TEST_CARDS = [
  { number: '4242424242424242', outcome: 'success', label: 'წარმატებული გადახდა' },
  { number: '5555555555554444', outcome: 'success', label: 'წარმატებული გადახდა (Mastercard)' },
  { number: '4000000000000002', outcome: 'decline', label: 'ბარათი უარყოფილია' },
  { number: '4000000000009995', outcome: 'insufficient_funds', label: 'არასაკმარისი თანხა' },
  { number: '4000000000000069', outcome: 'expired_card', label: 'ვადაგასული ბარათი' },
  { number: '4000000000000119', outcome: 'success_lost_callback', label: 'წარმატება, ბანკის შეტყობინება იკარგება' },
  { number: '4000000000000127', outcome: 'wrong_amount', label: 'ჩამოიჭრა სხვა თანხა (დაცვის ტესტი)' },
];
const TEST_OTP = '123456';

const digits = (s) => s.replace(/\D/g, '');
const groups = (s) => digits(s).slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');
function luhn(num) {
  let sum = 0;
  for (let i = 0; i < num.length; i++) {
    let d = Number(num[num.length - 1 - i]);
    if (i % 2) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
  }
  return num.length >= 12 && sum % 10 === 0;
}
const brand = (n) => (n.startsWith('4') ? 'VISA' : /^5[1-5]/.test(n) ? 'Mastercard' : '');

export default function Simulator() {
  const { payId } = useParams();
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [step, setStep] = useState('card'); // card -> otp -> processing
  const [card, setCard] = useState({ number: '', exp: '', cvv: '', name: '' });
  const [otp, setOtp] = useState('');
  const [outcome, setOutcome] = useState(null);
  const [showCards, setShowCards] = useState(true);

  useEffect(() => { api(`/dev/simulator/${payId}`).then(setInfo).catch((e) => setError(e.message)); }, [payId]);

  const setField = (k) => (e) => {
    let v = e.target.value;
    if (k === 'number') v = groups(v);
    if (k === 'exp') v = digits(v).slice(0, 4).replace(/^(\d{2})(\d)/, '$1/$2');
    if (k === 'cvv') v = digits(v).slice(0, 3);
    setCard({ ...card, [k]: v });
  };

  const submitCard = (e) => {
    e.preventDefault();
    setError('');
    const num = digits(card.number);
    const test = TEST_CARDS.find((c) => c.number === num);
    if (!test) {
      setCard({ number: '', exp: '', cvv: '', name: card.name });
      setError(luhn(num)
        ? 'ეს არ არის სატესტო ბარათი. ნამდვილი ბარათის მონაცემები აქ არ შეიყვანოთ — გამოიყენეთ ქვემოთ მოცემული სატესტო ბარათი.'
        : 'ბარათის ნომერი არასწორია. გამოიყენეთ სატესტო ბარათი.');
      return;
    }
    const [mm, yy] = card.exp.split('/').map(Number);
    const now = new Date();
    if (!mm || mm > 12 || yy === undefined || 2000 + yy < now.getFullYear() || (2000 + yy === now.getFullYear() && mm < now.getMonth() + 1)) {
      setError('მიუთითეთ მომავალი თარიღი, მაგ. 12/30.');
      return;
    }
    if (card.cvv.length !== 3) { setError('CVV — ნებისმიერი 3 ციფრი.'); return; }
    setOutcome(test.outcome);
    setStep('otp');
  };

  const confirmOtp = async (e) => {
    e.preventDefault();
    if (otp !== TEST_OTP) { setError(`არასწორი კოდი. სატესტო კოდია ${TEST_OTP}.`); return; }
    setError('');
    setStep('processing');
    try {
      const r = await api(`/dev/simulator/${payId}`, { method: 'POST', body: { outcome } });
      setTimeout(() => window.location.assign(r.returnUrl), 900);
    } catch (err) {
      setError(err.message);
      setStep('card');
    }
  };

  const num = digits(card.number);

  return (
    <div className="sim-page">
      <div className="sim-card">
        <div className="sim-head">
          <span className="sim-badge">სატესტო გადახდა</span>
          <span className="muted small">🔒 ფული არ ჩამოიჭრება</span>
        </div>
        <p className="muted small">ეს არის მაღაზიის სატესტო გადახდის გვერდი და არა ბანკის. რეალურ რეჟიმში აქ გაიხსნება TBC Checkout.</p>

        {info && (
          <div className="sim-summary">
            <div><span className="muted small">შეკვეთა #{info.orderId}</span><div className="sim-amount">{price(info.amountMinor)}</div></div>
          </div>
        )}
        {error && <div className="alert bad">{error}</div>}

        {info && info.status !== 'Created' && (
          <>
            <p>ეს გადახდა უკვე დასრულებულია ({info.status}).</p>
            <a className="btn btn-primary block" href={info.returnUrl}>შეკვეთაზე დაბრუნება</a>
          </>
        )}

        {info && info.status === 'Created' && step === 'card' && (
          <form className="form card-form" onSubmit={submitCard} autoComplete="off">
            <label>ბარათის ნომერი
              <div className="card-input">
                <input inputMode="numeric" placeholder="4242 4242 4242 4242" value={card.number} onChange={setField('number')} required autoComplete="off" />
                {brand(num) && <span className="card-brand">{brand(num)}</span>}
              </div>
            </label>
            <div className="row2">
              <label>ვადა (MM/YY)<input inputMode="numeric" placeholder="12/30" value={card.exp} onChange={setField('exp')} required autoComplete="off" /></label>
              <label>CVV<input inputMode="numeric" placeholder="123" value={card.cvv} onChange={setField('cvv')} required autoComplete="off" /></label>
            </div>
            <label>ბარათის მფლობელი (არასავალდებულო)<input value={card.name} onChange={setField('name')} placeholder="GIORGI TEST" autoComplete="off" /></label>
            <button className="btn btn-primary btn-lg block">გადახდა {price(info.amountMinor)}</button>
          </form>
        )}

        {step === 'otp' && (
          <form className="form" onSubmit={confirmOtp}>
            <h3>დადასტურება SMS კოდით</h3>
            <p className="muted small">ბარათი {brand(num)} •••• {num.slice(-4)}. სატესტო კოდი: <b>{TEST_OTP}</b></p>
            <label>SMS კოდი<input inputMode="numeric" autoFocus maxLength={6} value={otp} onChange={(e) => setOtp(digits(e.target.value))} required /></label>
            <button className="btn btn-primary btn-lg block">დადასტურება</button>
            <button type="button" className="link block" onClick={() => { setStep('card'); setOtp(''); }}>← უკან</button>
          </form>
        )}

        {step === 'processing' && <div className="sim-processing"><div className="spinner" />მიმდინარეობს გადახდის დამუშავება…</div>}

        {step === 'card' && info?.status === 'Created' && (
          <div className="test-cards">
            <button type="button" className="link" onClick={() => setShowCards((s) => !s)}>🧪 სატესტო ბარათები {showCards ? '▲' : '▼'}</button>
            {showCards && (
              <>
                <table>
                  <tbody>
                    {TEST_CARDS.map((c) => (
                      <tr key={c.number} onClick={() => setCard({ ...card, number: groups(c.number), exp: card.exp || '12/30', cvv: card.cvv || '123' })} title="დააჭირე შესავსებად">
                        <td><code>{groups(c.number)}</code></td>
                        <td>{c.label}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="muted small">ვადა: ნებისმიერი მომავალი (მაგ. 12/30) · CVV: ნებისმიერი 3 ციფრი · SMS კოდი: {TEST_OTP}. დააჭირე სტრიქონს შესავსებად.</p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
