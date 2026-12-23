import { detail } from "./detail.js";
import { payload, preview, receiptForm, saleForm } from "./forms.js";
import { html, money, shortDate } from "./format.js";
import { dragToClose, morph, segmented, themeButton, toaster, tooltips } from "./ui.js";
import * as views from "./views.js";

const $ = (id) => document.getElementById(id);
const state = {
  period: readPeriod(),
  market: "all",
  groupBy: "product",
  sort: { key: "profit", direction: -1 },
  journal: "sales",
  freshId: null, // только что добавленная операция, подсвечивается один раз
  report: null,
};

/* ---------- Период ---------- */

const iso = (date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const daysAgo = (days) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return iso(date);
};
const PRESETS = {
  all: () => ({ from: "", to: "" }),
  yesterday: () => ({ from: daysAgo(1), to: daysAgo(1) }),
  week: () => ({ from: daysAgo(6), to: daysAgo(0) }),
  month: () => ({ from: `${daysAgo(0).slice(0, 8)}01`, to: daysAgo(0) }),
};

function readPeriod() {
  const query = new URLSearchParams(location.search);
  const valid = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value ?? "") ? value : "");
  return { from: valid(query.get("from")), to: valid(query.get("to")) };
}

function setPeriod(period) {
  state.period = period;
  const query = new URLSearchParams(Object.entries(period).filter(([, value]) => value));
  history.replaceState(null, "", query.size ? `?${query}` : location.pathname);
  drawPeriod();
  return load();
}

function drawPeriod() {
  const { from, to } = state.period;
  const preset = Object.keys(PRESETS).find((key) => {
    const range = PRESETS[key]();
    return range.from === from && range.to === to;
  });
  controls.presets.select(preset);
  $("dates").elements.from.value = from;
  $("dates").elements.to.value = to;
  $("dates-label").textContent = preset || (!from && !to)
    ? "Выбрать даты"
    : [from && `с ${shortDate(from)}`, to && `по ${shortDate(to)}`].filter(Boolean).join(" ");
}

/* ---------- Данные ---------- */

async function request(path, options) {
  let response;
  try {
    response = await fetch(path, options);
  } catch {
    throw new Error("Нет связи с сервером. Проверьте интернет и повторите.");
  }
  const body = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) throw new Error(body?.detail ?? "Сервер не ответил на запрос. Повторите через минуту.");
  return body;
}

let lastLoad = 0;
async function load() {
  const current = ++lastLoad;
  const query = new URLSearchParams(Object.entries(state.period).filter(([, value]) => value));
  $("main").ariaBusy = "true";
  try {
    const report = await request(`api/report?${query}`);
    if (current !== lastLoad) return; // пока ждали, выбрали другой период
    state.report = report;
    draw();
  } catch (error) {
    if (current !== lastLoad) return;
    $("sections").hidden = true;
    $("hero").classList.add("message");
    $("answer").innerHTML = html`<h1 class="answer-title">Отчёт не загрузился</h1><p class="muted">${error.message}</p>
      <button class="button" data-retry>Повторить</button>`;
  }
  $("main").ariaBusy = "false";
}

/* ---------- Отрисовка ---------- */

function draw() {
  const { report } = state;
  const sells = (market) => market === "all" || report.by_marketplace.some((row) => row.marketplace === market);
  if (!sells(state.market)) state.market = "all";
  controls.market.enable(sells);

  $("hero").classList.toggle("message", !report.sales.length);
  $("breakdown-section").hidden = !report.sales.length;
  drawHero();
  $("insights").innerHTML = views.insights(report);
  drawBreakdown();
  $("stock").innerHTML = views.stock(report, state.period);
  drawOperations();
  $("footer").innerHTML = views.footer(report);
  $("sections").hidden = false;
}

function drawHero() {
  const { report, period, market } = state;
  controls.market.select(market);
  $("answer").innerHTML = views.answer(report, period, market);
  morph($("waterfall"), "[data-key]", () => { $("waterfall").innerHTML = views.waterfall(report, market); });
}

function drawBreakdown() {
  controls.group.select(state.groupBy);
  $("breakdown").innerHTML = state.report.sales.length ? views.breakdown(state.report, state) : "";
}

function drawOperations() {
  controls.journal.select(state.journal);
  $("operations").innerHTML = views.operations(state.report, state);
  state.freshId = null;
}

const whenReady = (action) => (value) => { if (state.report) action(value); };
const controls = {
  presets: segmented($("presets"), { all: "Всё время", yesterday: "Вчера", week: "7 дней", month: "Этот месяц" },
    (value) => setPeriod(PRESETS[value]())),
  market: segmented($("market"), { all: "Все", ozon: "Ozon", wb: "Wildberries" },
    whenReady((value) => { state.market = value; drawHero(); })),
  group: segmented($("group"), { product: "По товарам", marketplace: "По площадкам" },
    whenReady((value) => { state.groupBy = value; drawBreakdown(); })),
  journal: segmented($("journal"), { sales: "Продажи", receipts: "Поступления" },
    whenReady((value) => { state.journal = value; drawOperations(); })),
};

/* ---------- Действия ---------- */

const openers = {
  sale: () => saleForm(state.report, daysAgo(0)),
  receipt: () => receiptForm(state.report, daysAgo(0)),
};

document.addEventListener("click", ({ target: clicked }) => {
  if (clicked.matches("dialog")) return clicked.close(); // клик по фону
  const target = clicked.closest("button");
  if (!target) return;
  const { metric, product, marketplace, sale, openForm, sort } = target.dataset;
  if (metric) {
    show("detail", detail(state.report, { metric, marketplace, product: Number(product), sale: Number(sale) }));
  } else if (sort) {
    const isSame = state.sort.key === sort;
    state.sort = { key: sort, direction: isSame ? -state.sort.direction : -1 };
    drawBreakdown();
    document.querySelector(`[data-sort="${sort}"]`).focus();
  } else if (openForm && state.report) show("form", openers[openForm]());
  else if ("close" in target.dataset) target.closest("dialog").close();
  else if ("showAll" in target.dataset) setPeriod(PRESETS.all());
  else if ("retry" in target.dataset) load();
  else if ("reset" in target.dataset) reset();
});

function show(id, content) {
  closeTooltip();
  $(id).innerHTML = content;
  $(id).showModal();
  $(id).scrollTop = 0;
}

async function reset() {
  if (!confirm("Удалить добавленные операции и вернуть исходные данные?")) return;
  try {
    await request("api/reset", { method: "POST" });
    await load();
    toast("Исходные данные восстановлены.");
  } catch (error) {
    toast(error.message);
  }
}

$("dates").addEventListener("change", ({ currentTarget: { elements } }) => {
  const period = { from: elements.from.value, to: elements.to.value };
  if (period.from && period.to && period.from > period.to) [period.from, period.to] = [period.to, period.from];
  setPeriod(period);
});
$("dates").addEventListener("submit", (event) => {
  event.preventDefault();
  $("dates").hidePopover();
});
$("dates").addEventListener("beforetoggle", ({ newState }) => {
  if (newState !== "open") return;
  const box = $("dates-open").getBoundingClientRect();
  const width = 300;
  const left = Math.max(16, Math.min(box.left, innerWidth - width - 16));
  Object.assign($("dates").style, { top: `${box.bottom + 8}px`, left: `${left}px`, width: `${width}px`,
    transformOrigin: `${box.left + box.width / 2 - left}px 0` });
});

$("form").addEventListener("input", ({ target }) => {
  if (target.name === "product_id") {
    const field = target.form.querySelector("[data-new-product]");
    if (field) {
      field.hidden = target.value !== "new";
      field.querySelector("input").disabled = field.hidden;
    }
  }
  target.form.querySelector("[data-preview]").textContent = preview(target.form);
});

$("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector("[type=submit]");
  const isSale = form.dataset.form === "sale";
  const error = form.querySelector("[data-error]");
  error.textContent = "";
  button.disabled = true;
  try {
    const { id } = await request(isSale ? "api/sales" : "api/receipts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload(form)),
    });
    $("form").close();
    state.journal = isSale ? "sales" : "receipts";
    state.freshId = id;
    await load();
    toast(savedMessage(isSale, id));
  } catch (failure) {
    error.textContent = failure.message;
  } finally {
    button.disabled = false;
  }
});

function savedMessage(isSale, id) {
  const saved = state.report[isSale ? "sales" : "receipts"].find((row) => row.id === id);
  const done = isSale ? "Продажа добавлена." : "Поступление добавлено.";
  if (!saved) return `${done} Дата вне выбранного периода, поэтому в отчёте её не видно.`;
  if (!isSale) return `${done} Показатели пересчитаны.`;
  const result = saved.profit < 0 ? "убыток" : "прибыль";
  return `${done} Себестоимость ${money(saved.cogs)}, ${result} ${money(Math.abs(saved.profit))}.`;
}

const toast = toaster($("toast"));
const closeTooltip = tooltips($("tooltip"));
dragToClose($("detail"));
themeButton($("theme"));
drawPeriod();
load();
