import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { ORDER_STATUS, RESULT_CODE, price } from '../format.js';
import { ProductImage } from '../components/ProductCard.jsx';

const POLL_MS = 3000;
const POLL_MAX = 20;

export default function Order() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const t = params.get('t') ?? '';
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [payError, setPayError] = useState('');
  const [paying, setPaying] = useState(false);
  const polls = useRef(0);

  const suffix = `?t=${encodeURIComponent(t)}`;

  useEffect(() => {
    let timer;
    let alive = true;
    polls.current = 0;
    // Returning from the bank: ask the server to re-check the payment, then poll while it is pending.
    const tick = async () => {
      try {
        const o = await api(`/orders/${id}/refresh${suffix}`, { method: 'POST' });
        if (!alive) return;
        setOrder(o);
        if (o.status === 'awaiting_payment' && o.payment?.status === 'pending' && ++polls.current < POLL_MAX) timer = setTimeout(tick, POLL_MS);
      } catch (e) {
        if (alive) setError(e.message);
      }
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [id, suffix]);

  const pay = async () => {
    setPaying(true); setPayError('');
    try {
      const r = await api(`/orders/${id}/pay${suffix}`, { method: 'POST' });
      window.location.assign(r.approvalUrl);
    } catch (e) {
      setPayError(e.message);
      setPaying(false);
    }
  };

  if (error) return <div className="container empty"><h2>{error}</h2><Link to="/">მთავარი</Link></div>;
  if (!order) return <div className="container loading">შეკვეთის სტატუსი მოწმდება…</div>;
  const st = ORDER_STATUS[order.status] ?? { label: order.status, tone: 'muted' };
  const payable = order.status === 'awaiting_payment' || order.status === 'failed';
  const checking = order.status === 'awaiting_payment' && order.payment?.status === 'pending';

  return (
    <div className="container narrow">
      <div className={`order-hero tone-${st.tone}`}>
        <div className="order-icon">{order.status === 'paid' ? '✅' : order.status === 'failed' ? '⚠️' : order.status === 'refunded' ? '↩️' : '⏳'}</div>
        <div>
          <h1>შეკვეთა #{order.id}</h1>
          <span className={`status status-${st.tone}`}>{st.label}</span>
          {order.status === 'paid' && <p>გმადლობთ! გადახდა მიღებულია. გამყიდველი მალე დაგიკავშირდებათ.</p>}
          {order.status === 'failed' && (
            <p>
              გადახდა ვერ განხორციელდა{RESULT_CODE[order.payment?.resultCode] ? `: ${RESULT_CODE[order.payment.resultCode]}` : ''}.
              {' '}შეკვეთა შენახულია — შეგიძლიათ სცადოთ ხელახლა.
            </p>
          )}
          {checking && <p>ბანკიდან პასუხს ველოდებით… ეს გვერდი თავად განახლდება.</p>}
        </div>
      </div>

      {payable && (
        <div className="panel">
          {payError && <div className="alert bad">{payError}</div>}
          <button className="btn btn-primary btn-lg block" onClick={pay} disabled={paying}>{paying ? 'გადამისამართება…' : `გადახდა ${price(order.totalMinor)}`}</button>
        </div>
      )}

      <div className="panel">
        <h3>პროდუქტები</h3>
        {order.items.map((i) => (
          <div key={i.productId} className="cart-row compact">
            <ProductImage imageUrl={i.imageUrl} icon={i.icon} id={i.productId} className="thumb" />
            <div className="cart-title"><Link to={`/product/${i.productId}`}>{i.title}</Link><div className="muted small">{i.qty} × {price(i.unitPriceMinor)}</div></div>
            <strong>{price(i.qty * i.unitPriceMinor)}</strong>
          </div>
        ))}
        <div className="sum-row total"><span>სულ</span><span>{price(order.totalMinor)}</span></div>
      </div>

      <div className="panel">
        <h3>მიწოდება</h3>
        <p>{order.customer.name} · {order.customer.phone}<br />{order.customer.city}, {order.customer.address}</p>
        <p className="muted small">შეკვეთის თარიღი: {new Date(order.createdAt).toLocaleString('ka-GE')}</p>
      </div>
    </div>
  );
}
