import { html, icon, money, pieces } from "./format.js";

const rubles = (name, label, value = "") => html`
  <label>${label}, ₽
    <input name="${name}" type="number" inputmode="decimal" min="0" max="100000000" step="0.01" value="${value}" required>
  </label>`;

const common = (today) => ({
  date: (name) => html`<label>Дата <input name="${name}" type="date" value="${today}" min="2020-01-01" max="2099-12-31" required></label>`,
  qty: html`<label>Количество, шт. <input name="qty" type="number" inputmode="numeric" min="1" max="1000000" step="1" required></label>`,
});

export function saleForm(report, today) {
  const fields = common(today);
  return frame("sale", "Новая продажа", "Добавить продажу", html`
    <fieldset class="choice">
      <legend>Площадка</legend>
      ${report.marketplaces.map((m, i) => html`
        <label><input type="radio" name="marketplace" value="${m.code}" ${i === 0 && "checked"} required><span>${m.name}</span></label>`)}
    </fieldset>
    <label class="wide">Товар
      <select name="product_id" required>
        ${report.products.map((p) => html`<option value="${p.id}">${p.name}, в наличии ${pieces(p.available)}</option>`)}
      </select>
    </label>
    ${fields.date("sold_on")}
    ${fields.qty}
    <div class="wide">${rubles("unit_price", "Цена за единицу")}</div>
    <fieldset class="triple">
      <legend>Расходы на всю продажу</legend>
      ${rubles("commission", "Комиссия", 0)}
      ${rubles("logistics", "Логистика", 0)}
      ${rubles("ads", "Реклама", 0)}
    </fieldset>`);
}

export function receiptForm(report, today) {
  const fields = common(today);
  return frame("receipt", "Новое поступление", "Добавить поступление", html`
    <label class="wide">Товар
      <select name="product_id" required>
        ${report.products.map((p) => html`<option value="${p.id}">${p.name}</option>`)}
        <option value="new">Новый товар…</option>
      </select>
    </label>
    <label class="wide" data-new-product hidden>Название нового товара
      <input name="new_product" maxlength="80" autocomplete="off" disabled required>
    </label>
    ${fields.date("received_on")}
    ${fields.qty}
    <div class="wide">${rubles("unit_cost", "Цена закупки за единицу")}</div>`);
}

const frame = (kind, title, submit, fields) => html`
  <form data-form="${kind}">
    <header><h2 id="form-title">${title}</h2><button type="button" class="button icon-only quiet" data-close aria-label="Закрыть">${icon("x")}</button></header>
    <div class="fields">${fields}</div>
    <p class="preview" data-preview></p>
    <p class="error" role="alert" data-error></p>
    <button class="button primary" type="submit">${submit}</button>
  </form>`;

/** Подсказка под формой: сумма видна до сохранения. */
export function preview(form) {
  const number = (name) => Math.round(Number(form.elements[name]?.value || 0) * 100);
  const qty = Number(form.elements.qty.value || 0);
  if (!qty) return "";
  if (form.dataset.form === "receipt") return `Сумма поступления ${money(qty * number("unit_cost"))}.`;
  const expenses = number("commission") + number("logistics") + number("ads");
  return `Выручка ${money(qty * number("unit_price"))}, расходы ${money(expenses)}. Себестоимость спишется по FIFO.`;
}

export function payload(form) {
  const data = Object.fromEntries(new FormData(form));
  if (data.product_id === "new") delete data.product_id;
  else data.product_id = Number(data.product_id);
  data.qty = Number(data.qty);
  return data;
}
