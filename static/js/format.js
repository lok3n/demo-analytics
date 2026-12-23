const whole = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const share = new Intl.NumberFormat("ru-RU", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const dayMonth = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", timeZone: "UTC" });
const dayMonthYear = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

const minus = (text) => text.replace("-", "−");

/** Копейки → «1 610 ₽». Копейки показываются, только если они есть. */
export const money = (kopecks) =>
  `${minus((kopecks % 100 ? cents : whole).format(kopecks / 100))}\u00a0₽`;

export const percent = (value) => (value === null ? "нет" : minus(share.format(value)));
export const count = (qty) => whole.format(qty);
export const pieces = (qty) => `${whole.format(qty)}\u00a0шт.`;

const parse = (iso) => new Date(`${iso}T00:00:00Z`);
export const longDate = (iso) => dayMonthYear.format(parse(iso)).replace(/\s*г\.$/, "");
export const shortDate = (iso) => iso.split("-").reverse().join(".");

export function dateRange(from, to) {
  if (from === to) return longDate(from);
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${longDate(to)}`;
  if (from.slice(0, 4) === to.slice(0, 4)) return `${dayMonth.format(parse(from))} – ${longDate(to)}`;
  return `${longDate(from)} – ${longDate(to)}`;
}

class SafeHtml {
  constructor(text) { this.text = text; }
  toString() { return this.text; }
}
const escapes = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const render = (value) => {
  if (value instanceof SafeHtml) return value.text;
  if (Array.isArray(value)) return value.map(render).join("");
  if (value === null || value === undefined || value === false) return "";
  return String(value).replace(/[&<>"']/g, (char) => escapes[char]);
};

/** Шаблон, который экранирует всё, кроме вложенных html`…`. */
export const html = (strings, ...values) =>
  new SafeHtml(strings.reduce((out, part, i) => out + render(values[i - 1]) + part));
