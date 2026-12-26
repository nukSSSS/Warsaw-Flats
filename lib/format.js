/* Форматирование чисел, дат и текста — чистые функции без DOM и состояния страницы.
 * Тесты — tests/5.web/js/format.test.js. */

import { TEXTS } from "./texts.js?v=d2e1f3f8f1b0";

export const nf = new Intl.NumberFormat("ru-RU");

// Разница со знаком: «+1 000», «−1 000»; ноль после округления — без знака.
// Один способ на весь сайт (бот — notifier.signed).
export const signed = (v, fmt = (x) => nf.format(x)) => {
  const s = fmt(Math.abs(v));
  return (/[1-9]/.test(s) ? (v < 0 ? "−" : "+") : "") + s;
};
// доля в процентах: «3», «2,5»; меньше 0,05% — пусто, рядом стоит сумма («0%» ничего не говорит, B-1629)
export const pctOf = (v, base) => (v / base * 100).toFixed(1).replace(/\.0$/, "").replace(/^-?0$/, "").replace(".", ",");
export const money = (v) => (v == null ? "—" : nf.format(Math.round(v)) + " zł");
export const num = (v, unit = "") => (v == null ? "—" : nf.format(Math.round(v)) + unit);

// Бэкенд отдаёт даты как "YYYY-MM-DD" — в интерфейсе нужен дд.мм.гггг
export const fmtDate = (iso) => {
  if (!iso) return null;
  const [y, m, d] = iso.split("-");
  return y && m && d ? `${d}.${m}.${y}` : iso;
};
// Дней между двумя "YYYY-MM-DD"
export const daysBetween = (isoFrom, isoTo) => {
  if (!isoFrom || !isoTo) return null;
  return Math.round((new Date(isoTo) - new Date(isoFrom)) / 86400000);
};

/* Формы числа: 1 / 2–4 / 5+ (русский: 21 — как 1; польский: 1 — только сама единица) */
export function ruP(n, one, few, many) {
  return n % 10 === 1 && n % 100 !== 11 ? one
    : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many;
}
export function plP(n, one, few, many) {
  return n === 1 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many;
}

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

/* Ссылки из данных (Otodom) пускаем в href только если это http(s): esc() экранирует
 * кавычки, но не схему — `javascript:…` из внешнего источника дал бы XSS. */
export const safeUrl = (u) => (/^https?:\/\//i.test(String(u ?? "")) ? String(u) : "#");

/* Граница «тихо/шумно», дБ — config_scoring.QUIET_DB (сверяет tests/5.web/test_site_constants.py);
 * app.js берёт её из meta.json, страницы без meta (valuate) — отсюда. */
export const QUIET_DB = 55;

/* Полоса карты шума по её нижней границе — подписи в общем словаре (noise_bands), те же у бота */
export const noiseBand = (v) => TEXTS.noise_bands.ru[Math.min(75, v)] ?? String(v);
