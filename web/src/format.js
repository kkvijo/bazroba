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

// Card result codes as TBC documents them (/docs/result-code).
export const RESULT_CODE = {
  decline_general: 'ბანკმა გადახდა უარყო',
  decline_expired_card: 'ბარათს ვადა გასული აქვს',
  decline_suspected_fraud: 'ბანკმა გადახდა უსაფრთხოების მიზნით შეაჩერა',
  decline_restricted_card: 'ბარათზე შეზღუდვაა',
  decline_invalid_card_number: 'ბარათის ნომერი არასწორია',
  decline_not_sufficient_funds: 'ბარათზე არ არის საკმარისი თანხა',
  decline_card_not_effective: 'ბარათი არ არის აქტიური',
  check_with_acquirer: 'დაუკავშირდით ბანკს',
};

export const CONDITION ={ new: 'ახალი', used: 'მეორადი' };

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
