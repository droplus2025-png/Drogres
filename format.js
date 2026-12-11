// Display formats. Amounts are integers: money in cents, price in 1/10000, quantity in 1/1000.
export const money = (cents) => {
  const neg = cents < 0, a = Math.abs(cents);
  const s = `${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`.replace(/\.00$/, '');
  return (neg ? '-' : '') + s;
};
const trim = (s) => s.replace(/0+$/, '').replace(/\.$/, '');
export const price4 = (p) => trim((p / 10000).toFixed(4));
export const qtyStr = (q) => trim((q / 1000).toFixed(3));
export const priceShort = (p4) => { const v = p4 / 10000; const s = v >= 1000 ? String(Math.round(v)) : v.toFixed(2).replace(/\.?0+$/, ''); return s || '0'; };
export const fmtTime = (iso, tz) => {
  const o = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
  try { return new Date(iso).toLocaleTimeString('en-GB', { ...o, timeZone: tz || undefined }); } catch { return new Date(iso).toLocaleTimeString('en-GB', o); }
};
export const fmtWhen = (iso) => new Date(iso).toLocaleString('ar-MA-u-nu-latn', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const TYPE_AR = { sale: 'بيع', quick_sale: 'بيع سريع', quick_detail: 'تفصيل', purchase: 'شراء', deposit: 'إيداع', withdrawal: 'سحب', expense: 'مصروف',
  return_customer: 'إرجاع من زبون', return_supplier: 'إرجاع للمورد', collect: 'قبض دين', pay_supplier: 'دفع للمورد',
  opening_debt_customer: 'دين سابق', opening_debt_supplier: 'مستحق سابق', cash_adjustment: 'تسوية الصندوق' };
