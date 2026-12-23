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
export const dayAndMonth = (iso) => dayMonth.format(parse(iso));
export const shortDate = (iso) => iso.split("-").reverse().join(".");

/** «за 5 декабря 2026» или «с 5 по 7 декабря 2026»: общие месяц и год не повторяются. */
export function dateRange(from, to) {
  const unbroken = (text) => text.replaceAll(" ", "\u00a0"); // дата не рвётся между строками
  if (from === to) return unbroken(`за ${longDate(from)}`);
  const start = from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8))
    : from.slice(0, 4) === to.slice(0, 4) ? dayMonth.format(parse(from))
    : longDate(from);
  return unbroken(`с ${start} по ${longDate(to)}`);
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

export const icon = (name) => html`<svg class="icon" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`;
