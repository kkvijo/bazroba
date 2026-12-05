import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';

// Orders placed by AI agents through the MCP create_checkout / confirm_payment tools.
const STATUS = {
  AWAITING_PAYMENT: { label: 'გადახდის მოლოდინში', tone: 'warn' },
  PAID: { label: 'გადახდილია', tone: 'ok' },
  REFUNDED: { label: 'დაბრუნებულია', tone: 'muted' },
};

export default function Orders() {
  const [orders, setOrders] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => { api('/agent-orders').then(setOrders).catch((e) => setError(e.message)); }, []);

  if (error) return <div className="container empty"><h2>{error}</h2><Link to="/">მთავარი</Link></div>;
  if (!orders) return <div className="container loading">იტვირთება…</div>;

  return (
    <div className="container narrow">
      <h1>შეკვეთები — AI სავაჭრო აგენტები</h1>
      <p className="muted small">ეს შეკვეთები გაფორმდა MCP-ის <code>create_checkout</code> ხელსაწყოთი. სტატუსი ახლდება <code>confirm_payment</code>-ით.</p>
      {orders.length === 0 ? (
        <p className="muted" style={{ marginTop: 20 }}>ჯერ არცერთი შეკვეთა არ არის.</p>
      ) : (
        <table className="orders-table">
          <thead>
            <tr><th>Order ID</th><th>პროდუქტი</th><th>თანხა</th><th>სტატუსი</th><th>Payment ID</th></tr>
          </thead>
          <tbody>
            {orders.map((o) => {
              const st = STATUS[o.status] ?? { label: o.status, tone: 'muted' };
              return (
                <tr key={o.order_id}>
                  <td><code>{o.order_id}</code></td>
                  <td>{o.items.map((i) => `${i.title} ×${i.quantity}`).join(', ')}</td>
                  <td>{o.total_gel} ₾</td>
                  <td><span className={`status status-${st.tone}`}>{st.label}</span></td>
                  <td>{o.payment_id ? <code>{o.payment_id}</code> : '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <p style={{ marginTop: 24 }}><Link to="/">← მთავარი</Link></p>
    </div>
  );
}
