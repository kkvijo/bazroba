export function price(minor) {
  const v = minor / 100;
  return `${v.toLocaleString('ka-GE', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 })} ₾`;
}

export const ORDER_STATUS = {
  awaiting_payment: { label: 'გადახდის მოლოდინში', tone: 'warn' },
  paid: { label: 'გადახდილია', tone: 'ok' },
  failed: { label: 'გადახდა ვერ მოხერხდა', tone: 'bad' },
  cancelled: { label: 'გაუქმებულია', tone: 'muted' },
  refunded: { label: 'თანხა დაბრუნებულია', tone: 'muted' },
};

export const CONDITION = { new: 'ახალი', used: 'მეორადი' };

export function timeAgo(iso) {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'ახლახან';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} წუთის წინ`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} საათის წინ`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} დღის წინ`;
  return new Date(iso).toLocaleDateString('ka-GE');
}
