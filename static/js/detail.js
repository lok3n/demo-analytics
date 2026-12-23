import { count, html, icon, money, percent, pieces, shortDate } from "./format.js";
import { mark, marketName, METRICS, productName } from "./views.js";

const EXPLAIN = {
  revenue: "Количество, умноженное на цену продажи.",
  cogs: "Закупочная цена проданных штук. Первыми списываются самые старые партии.",
  commission: "Комиссия площадки по каждой продаже.",
  logistics: "Доставка по каждой продаже.",
  ads: "Реклама, отнесённая к каждой продаже.",
  expenses: "Комиссия, логистика и реклама вместе.",
  profit: "Выручка минус себестоимость, комиссия, логистика и реклама.",
  margin: "Прибыль, делённая на выручку.",
  stock: "Непроданные штуки каждой партии по её закупочной цене.",
};

const line = (label, amount) => html`<li><span>${label}</span><span>${amount}</span></li>`;
const batchLines = (sale) => sale.batches.map((b) =>
  line(`${pieces(b.qty)} из партии ${shortDate(b.received_on)} по ${money(b.unit_cost)}`, money(b.qty * b.unit_cost)));

/** Строки расчёта одной продажи для выбранного показателя. */
function saleLines(sale, metric) {
  const ofRevenue = (value) => line("Доля от выручки", percent(sale.revenue ? value / sale.revenue : null));
  switch (metric) {
    case "revenue": return line(`${pieces(sale.qty)} по ${money(sale.unit_price)}`, money(sale.revenue));
    case "cogs": return batchLines(sale);
    case "commission": case "logistics": case "ads": return ofRevenue(sale[metric]);
    case "expenses": return ["commission", "logistics", "ads"].map((key) => line(METRICS[key], money(sale[key])));
    default: return [
      line(`Выручка: ${pieces(sale.qty)} по ${money(sale.unit_price)}`, money(sale.revenue)),
      sale.batches.map((b) => line(
        `Себестоимость: ${pieces(b.qty)} из партии ${shortDate(b.received_on)} по ${money(b.unit_cost)}`,
        money(-b.qty * b.unit_cost))),
      ["commission", "logistics", "ads"].map((key) => line(METRICS[key], money(-sale[key]))),
    ];
  }
}

export function detail(report, { metric, product, marketplace, sale: saleId }) {
  const matches = (row) =>
    (!product || row.product_id === product) &&
    (!marketplace || row.marketplace === marketplace) &&
    (!saleId || row.id === saleId);

  let items;
  let total;
  if (metric === "stock") {
    const batches = report.stock.filter((b) => (!product || b.product_id === product) && b.qty_left);
    total = money(batches.reduce((acc, b) => acc + b.value_left, 0));
    items = batches.map((b) => html`
      <article>
        <h3><span>${b.product}, партия ${shortDate(b.received_on)}</span><span>${money(b.value_left)}</span></h3>
        <ul>${line(`Осталось ${count(b.qty_left)} из ${pieces(b.qty)} по ${money(b.unit_cost)}`, money(b.value_left))}</ul>
      </article>`);
  } else {
    const sales = report.sales.filter(matches);
    const add = (key) => sales.reduce((acc, s) => acc + s[key], 0);
    const show = (row) => (metric === "margin" ? percent(row.margin) : money(row[metric]));
    total = metric === "margin"
      ? percent(add("revenue") ? add("profit") / add("revenue") : null)
      : money(add(metric));
    items = sales.map((s) => html`
      <article>
        <h3><span>${mark(s.marketplace)}${shortDate(s.sold_on)}, ${marketName(report, s.marketplace)}, ${s.product}</span><span>${show(s)}</span></h3>
        <ul>${saleLines(s, metric)}</ul>
      </article>`);
    if (metric === "margin" && sales.length) {
      items.unshift(html`<p class="formula">${money(add("profit"))} прибыли / ${money(add("revenue"))} выручки = ${total}</p>`);
    }
  }

  const scope = [
    product && productName(report, product),
    marketplace && marketName(report, marketplace),
    saleId && "одна продажа",
  ].filter(Boolean).join(", ");
  return html`
    <header>
      <div>
        <h2 id="detail-title">${METRICS[metric]}${scope && `: ${scope}`}</h2>
        <p class="detail-total">${total}</p>
        <p class="muted">${EXPLAIN[metric]}</p>
      </div>
      <button class="button icon-only quiet" data-close aria-label="Закрыть">${icon("x")}</button>
    </header>
    <div class="detail-items">${items.length ? items : html`<p class="muted">Операций нет.</p>`}</div>`;
}
