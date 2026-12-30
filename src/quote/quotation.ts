import { type estimate, partLabel, usd } from './estimate';

export type Report = ReturnType<typeof estimate>;

// Only these values may cross the customer document boundary. Free text and
// the RFQ reference are entered or approved in the quotation editor.
export function customerPricing(report: Report) {
  if (report.totalCents === null || report.priced !== report.lines.length)
    throw Error('Resolve every line before preparing a quotation.');
  function lot({amount,range}:Report['lines'][number]['options'][number]) {
    if (!amount || amount.quantity * amount.unitCents !== amount.lotCents)
      throw Error('Check the quantity and unit price.');
    const price = (key:'unitCents'|'lotCents') => range
      ? usd(range.low[key]) + ' – ' + usd(range.high[key]) : usd(amount[key]);
    return {qty:amount.quantity, unit:price('unitCents'), amount:price('lotCents')};
  }
  const lines=report.lines.map(line=>({
    description:partLabel(line.input),material:line.amount!.material,...lot(line),
    alternatives:line.options.length ? line.options.map(lot) : undefined
  }));
  const range = report.totalRange;
  return {lines, range:report.planning, total:report.hasBreaks?'Choose one quantity per part':range ? usd(range.low) + ' – ' + usd(range.high) : usd(report.totalCents)};
}

export const defaults = {
  shop:'', contact:'', address:'', paper:'Letter', lead:'', payment:'',
  delivery:'', ordering:'Reference this quotation number and revision on your purchase order.',
};
export const storageKey = 'helios.quotation.shop.v1';
export function shopDefaults() {
  const result = {...defaults};
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    for (const key of Object.keys(defaults) as (keyof typeof defaults)[])
      if (typeof saved[key] === 'string') result[key] = saved[key];
  } catch { /* Storage may be disabled. */ }
  return result;
}
export function newOffer(report: Report) {
  const date = new Date();
  function day() {return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');}
  const issued = day();
  date.setDate(date.getDate()+30);
  return {shop:shopDefaults(), prices:customerPricing(report), issued, expires:day(),
    number:'', revision:'0', customer:'', attention:'', reference:report.reference, scope:'', firm:false};
}
export type Offer = ReturnType<typeof newOffer>;
export function issue(o:Offer) {
  if (!o.number.trim() || !o.revision.trim() || !o.customer.trim() || !o.shop.shop.trim() || !o.shop.contact.trim())
    return 'Enter a quotation number, revision, customer, shop and contact.';
  if (!o.issued || !o.expires || o.expires < o.issued) return 'Validity must end on or after the issue date.';
  if (o.prices.lines.some(l=>!l.description.trim())) return 'Give each part a description.';
  if (!o.scope.trim() || !o.shop.payment.trim() || !o.shop.lead.trim() || !o.shop.delivery.trim() || !o.shop.ordering.trim())
    return 'Complete the scope, lead time, payment, delivery and ordering terms.';
  if (o.firm && o.prices.range) return 'Geometry ranges require a budgetary estimate.';
  return '';
}
