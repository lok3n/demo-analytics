import { detail } from "./detail.js";
import { payload, preview, receiptForm, saleForm } from "./forms.js";
import { html, money } from "./format.js";
import * as views from "./views.js";

const $ = (id) => document.getElementById(id);
const state = { period: readPeriod(), group: "product", journal: "sales", report: null };

/* ---------- Период ---------- */

const iso = (date) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
const daysAgo = (days) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  return iso(date);
};
const PRESETS = {
  all: ["Всё время", () => ({ from: "", to: "" })],
  yesterday: ["Вчера", () => ({ from: daysAgo(1), to: daysAgo(1) })],
  week: ["7 дней", () => ({ from: daysAgo(6), to: daysAgo(0) })],
  month: ["Этот месяц", () => ({ from: `${daysAgo(0).slice(0, 8)}01`, to: daysAgo(0) })],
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
  return load();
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
  try {
    const report = await request(`api/report?${query}`);
    if (current !== lastLoad) return; // пока ждали, выбрали другой период
    state.report = report;
    draw();
  } catch (error) {
    $("sections").hidden = true;
    $("summary").innerHTML = html`<h1 class="headline">Отчёт не загрузился</h1><p class="lead">${error.message}</p>
      <button class="button" data-retry>Повторить</button>`;
  }
}

function draw() {
  const { report, period } = state;
  const same = (p) => p.from === period.from && p.to === period.to;
  $("presets").innerHTML = html`${Object.entries(PRESETS).map(([key, [label, range]]) => html`
    <button type="button" data-preset="${key}" aria-pressed="${same(range())}">${label}</button>`)}`;
  $("period").elements.from.value = period.from;
  $("period").elements.to.value = period.to;

  $("summary").innerHTML = views.summary(report, period);
  $("breakdown").innerHTML = views.breakdown(report, state.group);
  $("breakdown").hidden = !report.rows.length;
  $("stock").innerHTML = views.stock(report, period);
  $("operations").innerHTML = views.operations(report, state.journal);
  $("footer").innerHTML = views.footer(report);
  $("sections").hidden = false;
}

/* ---------- Действия ---------- */

const openers = {
  sale: () => saleForm(state.report, daysAgo(0)),
  receipt: () => receiptForm(state.report, daysAgo(0)),
};

document.addEventListener("click", async (event) => {
  const target = event.target.closest("button");
  if (!target) {
    if (event.target.matches("dialog")) event.target.close(); // клик по фону
    return;
  }
  const { preset, group, journal, metric, openForm } = target.dataset;
  if (preset) setPeriod(PRESETS[preset][1]());
  else if (group) redraw("breakdown", `[data-group="${group}"]`, () => { state.group = group; });
  else if (journal) redraw("operations", `[data-journal="${journal}"]`, () => { state.journal = journal; });
  else if (metric) {
    const { product, marketplace, sale } = target.dataset;
    show("detail", detail(state.report, { metric, marketplace, product: Number(product), sale: Number(sale) }));
  } else if (openForm && state.report) show("form", openers[openForm]());
  else if ("close" in target.dataset) target.closest("dialog").close();
  else if ("retry" in target.dataset) load();
  else if ("reset" in target.dataset) reset();
});

function redraw(section, focus, change) {
  change();
  $(section).innerHTML = section === "breakdown"
    ? views.breakdown(state.report, state.group)
    : views.operations(state.report, state.journal);
  $(section).querySelector(focus).focus();
}

function show(id, content) {
  hideTooltip();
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

$("period").addEventListener("change", ({ currentTarget: { elements } }) => {
  const period = { from: elements.from.value, to: elements.to.value };
  if (period.from && period.to && period.from > period.to) [period.from, period.to] = [period.to, period.from];
  setPeriod(period);
});
$("period").addEventListener("submit", (event) => event.preventDefault());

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
  return isSale
    ? `${done} Себестоимость ${money(saved.cogs)}, прибыль ${money(saved.profit)}.`
    : `${done} Показатели пересчитаны.`;
}

let toastTimer;
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("visible"), 6000);
}

/* ---------- Подсказки на графиках ---------- */

const hideTooltip = () => { $("tooltip").hidden = true; };
document.addEventListener("pointermove", ({ target, clientX, clientY, pointerType }) => {
  const source = pointerType === "mouse" && target.closest?.("[data-tip]");
  if (!source) return hideTooltip();
  const tooltip = $("tooltip");
  tooltip.textContent = source.dataset.tip;
  tooltip.hidden = false;
  const left = Math.min(clientX + 12, innerWidth - tooltip.offsetWidth - 8);
  tooltip.style.translate = `${left}px ${clientY + 16}px`;
});

load();
