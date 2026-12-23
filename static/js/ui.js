/* Поведение интерфейса, не связанное с данными отчёта. */
import { html } from "./format.js";

const EASE_IN_OUT = "cubic-bezier(.77, 0, .175, 1)";
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/* ---------- Переключатель ----------
   Поверх обычного списка лежит его «выбранная» копия, обрезанная clip-path.
   Двигается только обрезка, поэтому фон и цвет текста меняются вместе. */

export function segmented(root, options, onSelect) {
  const labels = Object.entries(options);
  root.innerHTML = html`
    <div class="segments">${labels.map(([value, label]) => html`<button type="button" data-value="${value}">${label}</button>`)}</div>
    <div class="segments chosen" aria-hidden="true">${labels.map(([, label]) => html`<span>${label}</span>`)}</div>`;
  const buttons = [...root.querySelectorAll("button")];
  const chosen = root.querySelector(".chosen");
  let current;

  function place() {
    const active = buttons.find((button) => button.dataset.value === current);
    const width = root.clientWidth;
    chosen.style.opacity = active ? 1 : 0;
    if (!active || !width) return;
    const right = width - active.offsetLeft - active.offsetWidth;
    chosen.style.clipPath = `inset(3px ${right}px 3px ${active.offsetLeft}px round 8px)`;
  }
  root.addEventListener("click", ({ target }) => {
    const button = target.closest("button");
    if (button) onSelect(button.dataset.value);
  });
  new ResizeObserver(() => { // смена ширины не действие пользователя, двигать плавно незачем
    chosen.style.transition = "none";
    place();
    chosen.offsetWidth;
    chosen.style.transition = "";
  }).observe(root);

  return {
    select(value) {
      current = value;
      for (const button of buttons) button.setAttribute("aria-pressed", button.dataset.value === value);
      place();
    },
    enable(isEnabled) {
      for (const button of buttons) button.disabled = !isEnabled(button.dataset.value);
    },
  };
}

/* ---------- Перестроение графика ----------
   Запоминаем, где столбцы были, и ведём их на новое место: видно, что изменилось. */

export function morph(root, selector, redraw) {
  const boxes = () => new Map([...root.querySelectorAll(selector)].map((el) => [el.dataset.key, el]));
  const before = new Map([...boxes()].map(([key, el]) => [key, el.getBoundingClientRect()]));
  redraw();
  if (calm.matches) return;
  for (const [key, el] of boxes()) {
    const from = before.get(key);
    const to = el.getBoundingClientRect();
    if (!from || !to.width || !to.height) continue;
    const scale = "scales" in el.dataset ? `scale(${from.width / to.width}, ${from.height / to.height})` : "";
    const start = `translate(${from.left - to.left}px, ${from.top - to.top}px) ${scale}`;
    el.animate([{ transformOrigin: "0 0", transform: start }, { transformOrigin: "0 0", transform: "none" }],
      { duration: 280, easing: EASE_IN_OUT });
  }
}

/* ---------- Подсказки ----------
   Первая ждёт, чтобы не мелькать под курсором, следующие появляются сразу. */

export function tooltips(tooltip) {
  let source = null;
  let timer;
  let closedAt = 0;

  function place(x, y) {
    const { offsetWidth: width, offsetHeight: height } = tooltip;
    const left = Math.max(8, Math.min(x - width / 2, innerWidth - width - 8));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${y - height - 12 < 8 ? y + 20 : y - height - 12}px`;
  }
  function open(next, x, y, delay) {
    if (next === source) return tooltip.dataset.open !== undefined && place(x, y);
    close();
    source = next;
    if (!next) return;
    const instant = performance.now() - closedAt < 300;
    timer = setTimeout(() => {
      tooltip.textContent = next.dataset.tip;
      tooltip.toggleAttribute("data-instant", instant);
      place(x, y);
      tooltip.dataset.open = "";
    }, instant ? 0 : delay);
  }
  function close() {
    clearTimeout(timer);
    if (tooltip.dataset.open !== undefined) closedAt = performance.now();
    delete tooltip.dataset.open;
    source = null;
  }

  document.addEventListener("pointermove", ({ target, clientX, clientY, pointerType }) => {
    if (pointerType === "mouse") open(target.closest?.("[data-tip]") ?? null, clientX, clientY, 250);
  });
  document.addEventListener("focusin", ({ target }) => {
    if (!target.matches("[data-tip]:focus-visible")) return;
    const box = target.getBoundingClientRect();
    open(target, box.left + box.width / 2, box.top + 24, 0);
  });
  document.addEventListener("focusout", close);
  document.addEventListener("pointerdown", close);
  return close;
}

/* ---------- Окно снизу на телефоне: тянется за шапку ---------- */

export function dragToClose(dialog) {
  let start = null;
  const stop = () => {
    start = null;
    dialog.classList.remove("dragging");
    dialog.style.transform = "";
  };
  dialog.addEventListener("pointerdown", (event) => {
    if (start || event.pointerType === "mouse" || !event.target.closest("header") || event.target.closest("button")) return;
    if (getComputedStyle(dialog).getPropertyValue("--from-bottom") !== "1") return;
    start = { y: event.clientY, time: performance.now(), id: event.pointerId };
    dialog.setPointerCapture(event.pointerId);
    dialog.classList.add("dragging");
  });
  dialog.addEventListener("pointermove", (event) => {
    if (event.pointerId !== start?.id) return;
    const distance = event.clientY - start.y;
    dialog.style.transform = `translateY(${distance > 0 ? distance : -Math.sqrt(-distance)}px)`;
  });
  dialog.addEventListener("pointerup", (event) => {
    if (event.pointerId !== start?.id) return;
    const distance = event.clientY - start.y;
    const velocity = distance / (performance.now() - start.time);
    stop();
    if (distance > 140 || (distance > 16 && velocity > 0.4)) dialog.close();
  });
  dialog.addEventListener("pointercancel", stop);
}

/* ---------- Уведомление ---------- */

export function toaster(toast) {
  let timer;
  return (text) => {
    toast.textContent = text;
    toast.dataset.open = "";
    clearTimeout(timer);
    timer = setTimeout(() => { delete toast.dataset.open; }, 5000);
  };
}

/* ---------- Тема ---------- */

export function themeButton(button) {
  const root = document.documentElement;
  const system = matchMedia("(prefers-color-scheme: dark)");
  const isDark = () => (root.style.colorScheme || (system.matches ? "dark" : "light")) === "dark";
  const draw = () => {
    button.querySelector("use").setAttribute("href", `icons.svg#${isDark() ? "sun" : "moon"}`);
    button.setAttribute("aria-label", isDark() ? "Включить светлую тему" : "Включить тёмную тему");
  };
  button.addEventListener("click", () => {
    root.style.colorScheme = isDark() ? "light" : "dark";
    try { localStorage.setItem("theme", root.style.colorScheme); } catch { /* приватный режим */ }
    draw();
  });
  system.addEventListener("change", draw);
  draw();
}
