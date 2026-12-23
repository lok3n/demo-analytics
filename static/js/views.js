import { count, dateRange, dayAndMonth, html, icon, longDate, money, percent, pieces, shortDate } from "./format.js";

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
const BOXES_LIMIT = 24; // больше коробок в карточку партии не помещается, дальше полоса
const SPENT_VISIBLE = 2;

export const marketName = (report, code) => report.marketplaces.find((m) => m.code === code).name;
export const productName = (report, id) => report.products.find((p) => p.id === id).name;
export const mark = (code) => html`<i class="mark ${code}"></i>`;

const sum = (items, key) => items.reduce((total, item) => total + item[key], 0);
const best = (items, score) => items.reduce((a, b) => (score(b) > score(a) ? b : a));
/** В столбцах мало места: от миллиона рублей копейки не показываем, они есть в расшифровке. */
const chartMoney = (kopecks) => money(Math.abs(kopecks) < 1e8 ? kopecks : Math.round(kopecks / 100) * 100);
const tone = (kopecks) => (kopecks < 0 ? "loss" : "gain");

/* ---------- Главный ответ ---------- */

export function answer(report, period, market) {
  const { sales } = report;
  if (!sales.length) {
    return html`
      <h1 class="answer-title">За этот период продаж нет</h1>
      <p class="muted">Выберите другой период или добавьте продажу.</p>
      <button class="button" data-show-all>Показать всё время</button>`;
  }
  const data = scope(report, market);
  const dates = dateRange(period.from || sales.at(-1).sold_on, period.to || sales[0].sold_on);
  const figure = money(Math.abs(data.profit));
  const where = market === "all" ? "" : ` на\u00a0${marketName(report, market)}`;
  return html`
    <h1>
      <span class="answer-title">${data.profit < 0 ? "Убыток" : "Заработали"}${where} ${dates}</span>
      <button class="figure ${tone(data.profit)}" style="--length:${figure.length}"
        data-metric="profit" ${scopeAttributes(market)}>${figure}</button>
    </h1>
    <p class="muted">${percent(data.margin)} от выручки ${money(data.revenue)}</p>`;
}

const scope = (report, market) =>
  market === "all" ? report.totals : report.by_marketplace.find((row) => row.marketplace === market);
const scopeAttributes = (market) => market !== "all" && html`data-marketplace="${market}"`;

/** Каскад: высокая выручка, статьи расходов ступенями вниз, в конце прибыль. */
export function waterfall(report, market) {
  if (!report.sales.length) return "";
  const data = scope(report, market);
  const levels = [data.revenue];
  for (const cost of COSTS) levels.push(levels.at(-1) - data[cost]);
  // Общая шкала для всех площадок: при переключении видно, какую часть бизнеса даёт каждая.
  const high = Math.max(report.totals.revenue, 1);
  const low = Math.min(0, ...levels);
  const at = (value) => ((value - low) / (high - low)) * 100;

  const step = (metric, start, end, kind) => {
    const value = COSTS.includes(metric) ? -data[metric] : data[metric];
    const split = market === "all" && metric !== "profit" && report.by_marketplace
      .filter((row) => row[metric])
      .map((row) => `${marketName(report, row.marketplace)} ${money(row[metric])}`).join(", ");
    return html`
      <li><button class="step ${kind}" data-metric="${metric}" ${scopeAttributes(market)} ${split && html`data-tip="${split}"`}
        style="--from:${at(Math.min(start, end)).toFixed(3)};--size:${((Math.abs(end - start) / (high - low)) * 100).toFixed(3)}">
        <span class="step-name">${METRICS[metric]}</span>
        <span class="step-plot"><i class="step-bar" data-key="${metric}" data-scales></i></span>
        <span class="step-value" data-key="${metric}-value">${chartMoney(value)}</span>
        <span class="step-share">${percent(data.revenue ? data[metric] / data.revenue : null)}</span>
      </button></li>`;
  };
  return html`
    <ol class="steps" aria-label="Как из выручки получилась прибыль. Проценты: доля от выручки" style="--zero:${at(0).toFixed(3)}">
      ${step("revenue", 0, data.revenue, "total")}
      ${COSTS.map((cost, i) => step(cost, levels[i], levels[i + 1], "cost"))}
      ${step("profit", 0, data.profit, tone(data.profit))}
    </ol>`;
}

export function insights(report) {
  if (!report.sales.length) return "";
  const { totals, by_product: products, rows, stock } = report;
  const top = best(products, (p) => p.profit);
  const weak = best(rows, (r) => -(r.margin ?? 0));
  const cost = best(["commission", "logistics", "ads"], (key) => totals[key]);
  const item = (question, title, note, target) => html`
    <li><button class="insight" ${target}>
      <span class="muted">${question}</span>
      <strong>${title}</strong>
      <span class="muted">${note}</span>
    </button></li>`;
  return html`
    <ul class="insights">
      ${item(
        top.profit > 0 ? "Больше всего прибыли приносит" : "Меньше всего теряем на",
        productName(report, top.product_id),
        `${money(top.profit)}, маржинальность ${percent(top.margin)}`,
        html`data-metric="profit" data-product="${top.product_id}"`)}
      ${item(
        "Самая низкая маржинальность",
        `${weak.product} на ${marketName(report, weak.marketplace)}`,
        `${percent(weak.margin)}, ${weak.profit < 0 ? "убыток" : "прибыль"} ${money(Math.abs(weak.profit))}`,
        html`data-metric="profit" data-product="${weak.product_id}" data-marketplace="${weak.marketplace}"`)}
      ${totals.expenses > 0 && item(
        "Главный расход на площадках",
        METRICS[cost],
        `${money(totals[cost])} из ${money(totals.expenses)}`,
        html`data-metric="${cost}"`)}
      ${item(
        "Деньги в товаре",
        money(sum(stock, "value_left")),
        `${pieces(sum(stock, "qty_left"))} на складе`,
        html`data-metric="stock"`)}
    </ul>`;
}

/* ---------- Товары и площадки ---------- */

const COLUMNS = {
  profit: "Прибыль", margin: "Маржинальность", revenue: "Выручка", cogs: "Себестоимость",
  commission: "Комиссия", logistics: "Логистика", ads: "Реклама", qty: "Продано",
};

export function breakdown(report, { groupBy, sort }) {
  const byProduct = groupBy === "product";
  const key = byProduct ? "product_id" : "marketplace";
  const name = (row, isProduct) => (isProduct
    ? productName(report, row.product_id)
    : html`${mark(row.marketplace)}${marketName(report, row.marketplace)}`);

  const order = (rows) => [...rows].sort((a, b) =>
    sort.direction * ((a[sort.key] ?? -Infinity) - (b[sort.key] ?? -Infinity)));
  const groups = order(byProduct ? report.by_product : report.by_marketplace);
  const largest = Math.max(...groups.concat(report.rows).map((row) => Math.abs(row.profit)), 1);

  const value = (row, metric) =>
    (metric === "margin" ? percent(row.margin) : metric === "qty" ? pieces(row.qty) : money(row[metric]));
  const cell = (row, metric, isTotal) => html`
    <td class="col-${metric}">
      ${metric === "profit" && !isTotal && html`<i class="profit-bar ${tone(row.profit)}" style="--share:${Math.abs(row.profit) / largest}"></i>`}
      ${metric === "qty" ? value(row, metric) : html`
        <button class="cell ${metric === "profit" ? tone(row.profit) : ""}" data-metric="${metric}"
          ${row.product_id !== undefined && html`data-product="${row.product_id}"`}
          ${row.marketplace !== undefined && html`data-marketplace="${row.marketplace}"`}>${value(row, metric)}</button>`}
    </td>`;
  const cells = (row, isTotal = false) => Object.keys(COLUMNS).map((metric) => cell(row, metric, isTotal));
  const heading = ([metric, label]) => {
    const active = sort.key === metric;
    return html`
      <th class="col-${metric}" aria-sort="${active ? (sort.direction < 0 ? "descending" : "ascending") : "none"}">
        <button class="sort" data-sort="${metric}">${active && icon(sort.direction < 0 ? "caret-down" : "caret-up")}${label}</button>
      </th>`;
  };

  return html`
    <table class="breakdown">
      <thead><tr><th>${byProduct ? "Товар" : "Площадка"}</th>${Object.entries(COLUMNS).map(heading)}</tr></thead>
      ${groups.map((group) => html`
        <tbody>
          <tr class="group"><th scope="row">${name(group, byProduct)}</th>${cells(group)}</tr>
          ${order(report.rows.filter((row) => row[key] === group[key])).map((row) => html`
            <tr class="child"><th scope="row">${name(row, !byProduct)}</th>${cells(row)}</tr>`)}
        </tbody>`)}
      <tfoot><tr><th scope="row">Итого</th>${cells(report.totals, true)}</tr></tfoot>
    </table>`;
}

/* ---------- Остатки: партии в порядке списания ---------- */

export function stock(report, period) {
  const products = [...new Set(report.stock.map((b) => b.product_id))];
  return html`
    <div class="section-head">
      <h2>Остатки${period.to && ` на ${longDate(period.to)}`}</h2>
      <p class="legend">
        <span><i class="box left"></i>на складе</span>
        ${report.marketplaces.map((m) => html`<span><i class="box ${m.code}"></i>продано на ${m.name}</span>`)}
      </p>
    </div>
    ${products.length === 0
      ? html`<p class="muted">На эту дату товаров на складе ещё не было.</p>`
      : html`<div class="stock">${products.map((id) => productStock(report, id))}</div>`}`;
}

function productStock(report, id) {
  const batches = report.stock.filter((b) => b.product_id === id);
  const spent = batches.filter((b) => !b.qty_left);
  const hidden = spent.length > SPENT_VISIBLE ? spent.slice(0, -SPENT_VISIBLE) : [];
  const next = batches.find((b) => b.qty_left);
  return html`
    <article class="stock-product">
      <div>
        <h3>${batches[0].product}</h3>
        <button class="cell stock-value" data-metric="stock" data-product="${id}">${money(sum(batches, "value_left"))}</button>
        <p class="muted">${pieces(sum(batches, "qty_left"))} на складе</p>
      </div>
      <div>
        ${hidden.length > 0 && html`
          <details><summary>Раньше продано партий: ${hidden.length}</summary>
            <ul class="batches">${hidden.map((b) => batch(report, b))}</ul></details>`}
        <ul class="batches">${batches.filter((b) => !hidden.includes(b)).map((b) => batch(report, b, b === next))}</ul>
      </div>
    </article>`;
}

function batch(report, b, isNext) {
  const used = report.stock_usage.filter((u) => u.receipt_id === b.receipt_id);
  const parts = [
    ...report.marketplaces.map((m) => ({
      code: m.code, label: `Продано на ${m.name}`, qty: sum(used.filter((u) => u.marketplace === m.code), "qty"),
    })),
    { code: "left", label: "На складе", qty: b.qty_left },
  ].filter((part) => part.qty);
  const tip = (part) => html`data-tip="${part.label}: ${pieces(part.qty)}"`;
  return html`
    <li class="batch ${b.qty_left ? "" : "spent"}">
      <p class="batch-head"><strong>${dayAndMonth(b.received_on)}</strong><span>по ${money(b.unit_cost)}</span></p>
      ${b.qty <= BOXES_LIMIT
        ? html`<p class="boxes">${parts.map((part) => Array(part.qty).fill(html`<i class="box ${part.code}" ${tip(part)}></i>`))}</p>`
        : html`<p class="boxes bar">${parts.map((part) => html`<i class="${part.code}" style="flex-grow:${part.qty}" ${tip(part)}></i>`)}</p>`}
      <p class="batch-foot">
        <span>${b.qty_left ? `Осталось ${count(b.qty_left)} из ${count(b.qty)}` : "Продана полностью"}</span>
        ${b.qty_left > 0 && html`<strong>${money(b.value_left)}</strong>`}
      </p>
      ${isNext && html`<p class="batch-next">Спишется следующей</p>`}
    </li>`;
}

/* ---------- Журнал операций ---------- */

export function operations(report, { journal, freshId }) {
  const { sales, receipts } = report;
  const fresh = (row) => (row.id === freshId ? "fresh" : "");
  if (journal === "receipts") {
    if (!receipts.length) return html`<p class="muted">За этот период поступлений нет.</p>`;
    return html`
      <table class="journal receipts">
        <thead><tr><th>Дата</th><th class="text">Товар</th><th>Количество</th><th class="col-price">Цена закупки</th><th>Сумма</th></tr></thead>
        <tbody>${receipts.map((r) => html`
          <tr class="${fresh(r)}"><th scope="row">${shortDate(r.received_on)}</th><td class="text col-name">${r.product}</td>
            <td class="col-qty">${pieces(r.qty)}</td><td class="col-price">${money(r.unit_cost)}</td><td class="col-main">${money(r.total)}</td></tr>`)}</tbody>
      </table>`;
  }
  if (!sales.length) return html`<p class="muted">За этот период продаж нет.</p>`;
  const figure = (sale, metric, className = "") => html`
    <td class="${className}"><button class="cell ${metric === "profit" ? tone(sale.profit) : ""}"
      data-metric="${metric}" data-sale="${sale.id}">${money(sale[metric])}</button></td>`;
  return html`
    <table class="journal sales">
      <thead><tr><th>Дата</th><th class="text">Площадка</th><th class="text">Товар</th><th>Количество</th><th class="col-price">Цена</th>
        <th>Выручка</th><th class="col-cogs">Себестоимость</th><th>Расходы</th><th>Прибыль</th></tr></thead>
      <tbody>${sales.map((s) => html`
        <tr class="${fresh(s)}">
          <th scope="row">${shortDate(s.sold_on)}</th>
          <td class="text col-market">${mark(s.marketplace)}${marketName(report, s.marketplace)}</td>
          <td class="text col-name">${s.product}</td>
          <td class="col-qty">${pieces(s.qty)}</td><td class="col-price">${money(s.unit_price)}</td>
          ${figure(s, "revenue", "extra")}${figure(s, "cogs", "extra col-cogs")}${figure(s, "expenses", "extra")}${figure(s, "profit", "col-main")}
        </tr>`)}</tbody>
    </table>`;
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
