// Small helper functions used all over the app.

// ---------- Safe HTML building ----------
// Anything you type (plant names, notes...) is "escaped" before it is put on
// the page, so a name like  <b>Phal</b>  shows up as text instead of breaking
// the layout. Use html`...` to build page pieces and raw() for trusted HTML.

class SafeHtml {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}

export const raw = (text) => new SafeHtml(String(text));

export function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function piece(v) {
  if (v == null || v === false) return '';
  if (v instanceof SafeHtml) return v.text;
  if (Array.isArray(v)) return v.map(piece).join('');
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  values.forEach((v, i) => { out += piece(v) + strings[i + 1]; });
  return new SafeHtml(out);
}

// ---------- IDs ----------
// A hidden, never-changing ID for every record. We build it ourselves because
// Safari only offers crypto.randomUUID() on https pages, and the Wi-Fi test
// address is plain http.
export function newId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function randomInt(min, max) {
  const [r] = crypto.getRandomValues(new Uint32Array(1));
  return min + (r % (max - min + 1));
}

// ---------- Dates ----------
// Calendar dates are stored as plain "YYYY-MM-DD" text, so time zones can never
// move a date by a day.
export function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isISODate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

export function formatDate(iso) {
  if (!isISODate(iso)) return '';
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

export function daysBetween(fromTs, toTs = Date.now()) {
  return Math.floor((toTs - fromTs) / 86400000);
}

// ---------- Money ----------
// Prices are stored as whole cents (24.99 -> 2499) so math is always exact.
export function parsePriceToCents(text) {
  const t = String(text ?? '').replace(/[$,\s]/g, '');
  if (t === '') return null;
  if (!/^\d+(\.\d{0,2})?$/.test(t)) return NaN;
  const [whole, frac = ''] = t.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

export function centsToInput(cents) {
  if (cents == null) return '';
  return (cents / 100).toFixed(2);
}

export function formatMoney(cents, currency = 'USD') {
  if (cents == null) return '';
  try {
    return new Intl.NumberFormat(undefined, { style: 'currency', currency }).format(cents / 100);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}

export function formatNumber(n) {
  return n == null ? '' : Number(n).toLocaleString();
}

// ---------- Little UI helpers ----------
export function toast(message) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2200);
}

export function plural(n, one, many = `${one}s`) {
  return `${formatNumber(n)} ${n === 1 ? one : many}`;
}
