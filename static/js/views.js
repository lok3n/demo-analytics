import { count, dateRange, html, longDate, money, percent, pieces, shortDate } from "./format.js";

export const METRICS = {
  revenue: "Выручка",
  cogs: "Себестоимость",
  commission: "Комиссия",
  logistics: "Логистика",
  ads: "Реклама",
  expenses: "Расходы площадок",
  profit: "Прибыль",
  margin: "Маржинальность",
  stock: "Деньги в товаре",
};
const COSTS = ["cogs", "commission", "logistics", "ads"];

export const marketName = (report, code) => report.marketplaces.find((m) => m.code === code).name;
export const productName = (report, id) => report.products.find((p) => p.id === id).name;
export const mark = (code) => html`<i class="mark ${code}"></i>`;

const sum = (items, key) => items.reduce((total, item) => total + item[key], 0);
const best = (items, score) => items.reduce((a, b) => (score(b) > score(a) ? b : a));

/* ---------- Главный экран: ответ на вопрос «сколько заработали» ---------- */

export function summary(report, period) {
  const { totals, sales } = report;
  if (!sales.length) {
    return html`
      <h1 class="headline">За этот период продаж нет</h1>
      <p class="lead">Выберите другой период или добавьте продажу.</p>
      <button class="button" data-preset="all">Показать всё время</button>`;
  }
  const from = period.from || sales.at(-1).sold_on;
  const to = period.to || sales[0].sold_on;
  const isLoss = totals.profit < 0;
  return html`
    <h1 class="headline">
      ${isLoss ? "Убыток" : "Заработали"}
      <button class="figure ${isLoss ? "loss" : "gain"}" data-metric="profit">${money(Math.abs(totals.profit))}</button>
    </h1>
    <p class="lead">
      ${dateRange(from, to)}. Выручка ${money(totals.revenue)}, маржинальность ${percent(totals.margin)}.
    </p>
    <div class="summary-grid">
      ${cascade(report)}
      ${answers(report)}
    </div>`;
}

/** Каскад от выручки к прибыли: каждая статья отнимает свой кусок. */
function cascade(report) {
  const { totals, by_marketplace: markets } = report;
  const levels = [totals.revenue];
  for (const cost of COSTS) levels.push(levels.at(-1) - totals[cost]);
  const low = Math.min(0, ...levels);
  const span = Math.max(...levels, 0) - low || 1;
  const x = (value) => ((value - low) / span) * 100;
  const ordered = report.marketplaces.map((m) => markets.find((row) => row.marketplace === m.code)).filter(Boolean);

  const split = (metric) =>
    ordered.filter((row) => row[metric]).map((row) => html`
      <i class="${row.marketplace}" style="flex-grow:${row[metric]}"
         data-tip="${marketName(report, row.marketplace)}: ${money(row[metric])}, ${percent(row[metric] / totals[metric])}"></i>`);

  const row = (metric, start, end, segments, next) => html`
    <li>
      <button class="cascade-row ${metric === "profit" ? "result" : ""}" data-metric="${metric}">
        <span class="cascade-name">${METRICS[metric]}</span>
        <span class="track">
          <span class="bar" style="left:${x(Math.min(start, end))}%;width:${(Math.abs(end - start) / span) * 100}%">${segments}</span>
          ${next !== undefined && html`<span class="step" style="left:${x(next)}%"></span>`}
        </span>
        <span class="amount">${COSTS.includes(metric) && totals[metric] > 0 ? "−" : ""}${money(totals[metric])}</span>
        <span class="share">${percent(totals.revenue ? totals[metric] / totals.revenue : null)}</span>
      </button>
    </li>`;

  return html`
    <div class="cascade">
      <div class="cascade-head">
        <h2>Из чего сложил${totals.profit < 0 ? "ся убыток" : "ась прибыль"}</h2>
        <p class="legend">${ordered.map((r) => html`<span>${mark(r.marketplace)}${marketName(report, r.marketplace)}</span>`)}</p>
      </div>
      <ol>
        ${row("revenue", 0, totals.revenue, split("revenue"), totals.revenue)}
        ${COSTS.map((cost, i) => row(cost, levels[i], levels[i + 1], split(cost), levels[i + 1]))}
        ${row("profit", 0, totals.profit, html`<i class="${totals.profit < 0 ? "loss" : "gain"}"></i>`)}
      </ol>
      <p class="hint">Справа доля от выручки. Нажмите на любую сумму, чтобы увидеть, из каких операций она сложилась.</p>
    </div>`;
}

function answers(report) {
  const { totals, by_product: products, rows, stock } = report;
  const top = best(products, (p) => p.profit);
  const weak = best(rows, (r) => -(r.margin ?? 0));
  const cost = best(["commission", "logistics", "ads"], (key) => totals[key]);
  const item = (question, answer, note, target) => html`
    <li><button class="answer" ${target}>
      <span class="question">${question}</span>
      <strong>${answer}</strong>
      <span class="note">${note}</span>
    </button></li>`;
  return html`
    <ul class="answers">
      ${item(
        top.profit > 0 ? "Больше всего прибыли приносит" : "Меньше всего теряем на",
        productName(report, top.product_id),
        `${money(top.profit)}, маржинальность ${percent(top.margin)}`,
        html`data-metric="profit" data-product="${top.product_id}"`)}
      ${item(
        "Самая низкая маржинальность",
        `${weak.product} на ${marketName(report, weak.marketplace)}`,
        `${percent(weak.margin)}, прибыль ${money(weak.profit)}`,
        html`data-metric="profit" data-product="${weak.product_id}" data-marketplace="${weak.marketplace}"`)}
      ${totals.expenses > 0 && item(
        "Главный расход на площадках",
        METRICS[cost],
        `${money(totals[cost])} из ${money(totals.expenses)} расходов`,
        html`data-metric="${cost}"`)}
      ${item(
        "Деньги в товаре",
        money(sum(stock, "value_left")),
        `${pieces(sum(stock, "qty_left"))} на складе`,
        html`data-metric="stock"`)}
    </ul>`;
}

/* ---------- Таблица «товары × площадки» ---------- */

// Прибыль первой: это главный вопрос, и на телефоне она видна без прокрутки.
const COLUMNS = ["profit", "margin", "revenue", "cogs", "commission", "logistics", "ads"];

export function breakdown(report, groupBy) {
  if (!report.rows.length) return "";
  const byProduct = groupBy === "product";
  const groups = byProduct ? report.by_product : report.by_marketplace;
  const key = byProduct ? "product_id" : "marketplace";

  const product = (row) => productName(report, row.product_id);
  const market = (row) => html`${mark(row.marketplace)}${marketName(report, row.marketplace)}`;
  const cells = (row, scope) => html`
    ${COLUMNS.map((metric) => html`
      <td><button class="cell ${metric === "profit" ? (row.profit < 0 ? "loss" : "gain") : ""}"
        data-metric="${metric}" ${scope}>${metric === "margin" ? percent(row.margin) : money(row[metric])}</button></td>`)}
    <td>${pieces(row.qty)}</td>`;
  const scopeOf = (row) => html`
    ${row.product_id !== undefined && html`data-product="${row.product_id}"`}
    ${row.marketplace !== undefined && html`data-marketplace="${row.marketplace}"`}`;

  return html`
    <div class="section-head">
      <h2>Товары и площадки</h2>
      ${tabs("group", groupBy, { product: "По товарам", marketplace: "По площадкам" })}
    </div>
    <div class="table-wrap"><table>
      <thead><tr>
        <th>${byProduct ? "Товар" : "Площадка"}</th>
        ${COLUMNS.map((metric) => html`<th>${METRICS[metric]}</th>`)}<th>Продано</th>
      </tr></thead>
      ${groups.map((group) => html`
        <tbody>
          <tr class="group"><th scope="row">${byProduct ? product(group) : market(group)}</th>${cells(group, scopeOf(group))}</tr>
          ${report.rows.filter((row) => row[key] === group[key]).map((row) => html`
            <tr class="child"><th scope="row">${byProduct ? market(row) : product(row)}</th>${cells(row, scopeOf(row))}</tr>`)}
        </tbody>`)}
      <tfoot><tr><th scope="row">Итого</th>${cells(report.totals, "")}</tr></tfoot>
    </table></div>`;
}

/* ---------- Остатки по партиям ---------- */

export function stock(report, period) {
  const total = sum(report.stock, "value_left");
  const products = [...new Set(report.stock.map((b) => b.product_id))];

  const batch = (b, largest) => {
    const used = report.stock_usage.filter((u) => u.receipt_id === b.receipt_id);
    const sold = report.marketplaces
      .map((m) => ({ ...m, qty: sum(used.filter((u) => u.marketplace === m.code), "qty") }))
      .filter((m) => m.qty);
    return html`
      <tr class="child ${b.qty_left ? "" : "spent"}">
        <th scope="row">${shortDate(b.received_on)}</th>
        <td>${count(b.qty_left)} из ${pieces(b.qty)}</td>
        <td>${money(b.value_left)}</td>
        <td>${money(b.unit_cost)}</td>
        <td class="batch-cell"><span class="batch" style="width:${(b.qty / largest) * 100}%">
          ${sold.map((m) => html`<i class="${m.code} sold" style="flex-grow:${m.qty}" data-tip="Продано на ${m.name}: ${pieces(m.qty)}"></i>`)}
          ${b.qty_left > 0 && html`<i class="left" style="flex-grow:${b.qty_left}" data-tip="Осталось: ${pieces(b.qty_left)}"></i>`}
        </span></td>
      </tr>`;
  };

  return html`
    <div class="section-head">
      <h2>Остатки${period.to ? ` на ${longDate(period.to)}` : ""}</h2>
      <p class="legend">
        <span><i class="mark left"></i>осталось</span>
        ${report.marketplaces.map((m) => html`<span><i class="mark ${m.code} sold"></i>продано на ${m.name}</span>`)}
      </p>
    </div>
    ${products.length === 0
      ? html`<p class="muted">На эту дату товаров на складе ещё не было.</p>`
      : html`
      <div class="table-wrap"><table class="stock-table">
        <thead><tr><th>Партия</th><th>Осталось</th><th>Стоимость</th><th>Цена закупки</th><th class="batch-cell">Списание по FIFO, сверху вниз</th></tr></thead>
        ${products.map((id) => {
          const batches = report.stock.filter((b) => b.product_id === id);
          const largest = Math.max(...batches.map((b) => b.qty));
          return html`
            <tbody>
              <tr class="group">
                <th scope="row">${batches[0].product}</th>
                <td>${pieces(sum(batches, "qty_left"))}</td>
                <td><button class="cell" data-metric="stock" data-product="${id}">${money(sum(batches, "value_left"))}</button></td><td colspan="2"></td>
              </tr>
              ${batches.map((b) => batch(b, largest))}
            </tbody>`;
        })}
        <tfoot><tr><th scope="row">Итого</th><td>${pieces(sum(report.stock, "qty_left"))}</td>
          <td><button class="cell" data-metric="stock">${money(total)}</button></td><td colspan="2"></td></tr></tfoot>
      </table></div>`}`;
}

/* ---------- Журнал операций ---------- */

export function operations(report, tab) {
  const { sales, receipts } = report;
  const figure = (sale, metric, tone = "") =>
    html`<td><button class="cell ${tone}" data-metric="${metric}" data-sale="${sale.id}">${money(sale[metric])}</button></td>`;
  const salesTable = () => html`
    <table class="journal">
      <thead><tr><th>Дата</th><th class="text">Площадка</th><th class="text">Товар</th><th>Количество</th><th>Цена</th>
        <th>Выручка</th><th>Себестоимость</th><th>Расходы</th><th>Прибыль</th></tr></thead>
      <tbody>${sales.map((s) => html`
        <tr>
          <th scope="row">${shortDate(s.sold_on)}</th>
          <td class="text">${mark(s.marketplace)}${marketName(report, s.marketplace)}</td>
          <td class="text">${s.product}</td>
          <td>${pieces(s.qty)}</td><td>${money(s.unit_price)}</td>${figure(s, "revenue")}
          ${figure(s, "cogs")}${figure(s, "expenses")}${figure(s, "profit", s.profit < 0 ? "loss" : "gain")}
        </tr>`)}</tbody>
    </table>`;
  const receiptsTable = () => html`
    <table class="journal">
      <thead><tr><th>Дата</th><th class="text">Товар</th><th>Количество</th><th>Цена закупки</th><th>Сумма</th></tr></thead>
      <tbody>${receipts.map((r) => html`
        <tr><th scope="row">${shortDate(r.received_on)}</th><td class="text">${r.product}</td>
          <td>${pieces(r.qty)}</td><td>${money(r.unit_cost)}</td><td>${money(r.total)}</td></tr>`)}</tbody>
    </table>`;
  const isSales = tab === "sales";
  const rows = isSales ? sales : receipts;
  return html`
    <div class="section-head">
      <h2>Операции</h2>
      ${tabs("journal", tab, { sales: `Продажи, ${sales.length}`, receipts: `Поступления, ${receipts.length}` })}
    </div>
    ${rows.length
      ? html`<div class="table-wrap">${isSales ? salesTable() : receiptsTable()}</div>`
      : html`<p class="muted">За этот период ${isSales ? "продаж" : "поступлений"} нет.</p>`}`;
}

export function footer(report) {
  return html`
    <p>
      ${report.sandbox
        ? "Демо с тестовыми данными. Добавленные операции видите только вы, они хранятся 7 дней."
        : "Прототип с тестовыми данными."}
      Себестоимость считается по FIFO, склад общий для всех площадок.
    </p>
    ${(!report.sandbox || report.changed) && html`<button class="button" data-reset>Вернуть исходные данные</button>`}`;
}

const tabs = (name, active, options) => html`
  <div class="switch">${Object.entries(options).map(([value, label]) => html`
    <button type="button" data-${name}="${value}" aria-pressed="${value === active}">${label}</button>`)}</div>`;
