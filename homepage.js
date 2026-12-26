// homepage.html — главная: тёмный первый экран с проверкой
// квартиры по ссылке Otodom или адресу, «чего не покажет портал», три шага,
// сравнение. Тема/язык/профиль — общий site-ui.js. Внешний модуль, не инлайн:
// CSP страницы (script-src 'self') инлайн-скрипт не пустит.

import { initTheme, initLang, initProfile, srvMsg, profileToken } from "./site-ui.js?v=d2e1f3f8f1b0";
import { pageDict } from "./lib/tr.js?v=d2e1f3f8f1b0";
import { API_BASE } from "./api-base.js?v=d2e1f3f8f1b0";

const T = pageDict("home_");   // тексты — 0.common/texts.json, ключи home_…

const lang = () => (document.documentElement.lang === "pl" ? "pl" : "ru");
const tr = (k) => T[lang()][k];
// Число квартир на главной не показываем
const paintAll = () => {
  const a = document.getElementById("hp-all");
  if (a) a.textContent = tr("hint_all0");
  // снимок карточки на языке страницы
  const ph = document.getElementById("hp-phone");
  if (ph) ph.src = `img/home-phone-${lang()}.jpg`;
  paintMsg();
};

/* Под полем — подсказка или сообщение проверки. Сообщение хранится функцией: при смене языка
 * пишется заново на новом. */
const hint = document.getElementById("hp-hint");
let msg = null;   // {text: () => строка, err}
function paintMsg() {
  document.getElementById("hp-or").hidden = !!msg;
  document.getElementById("hp-msg").textContent = msg ? msg.text() : "";
  hint.classList.toggle("err", !!msg?.err);
}
const say = (text, err) => { msg = text ? { text, err } : null; paintMsg(); };

initTheme();
initProfile();
initLang(T, paintAll);
paintAll();


/* Проверка: ссылка → отчёт по объявлению (есть в базе — обычный отчёт, нет — вне базы),
 * иначе — отчёт по адресу. Тот же POST /report/ext, что у кнопки на valuate.html. */
const form = document.getElementById("hp-check");
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = document.getElementById("hp-q").value.trim();
  const btn = document.getElementById("hp-go");
  if (!q) { say(() => tr("empty"), true); document.getElementById("hp-q").focus(); return; }
  const isUrl = /^https?:\/\/|otodom\.pl/i.test(q);
  const body = isUrl ? { otodom_url: /^https?:/i.test(q) ? q : "https://" + q } : { address: q };
  btn.disabled = true;
  say(() => tr("busy"));
  try {
    const r = await fetch(`${API_BASE}/report/ext`, { method: "POST", headers: { "Content-Type": "application/json", ...(profileToken() ? { "X-Profile-Token": profileToken() } : {}) }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));   // туннель при сбое отдаёт HTML
    if (j.base_id) { location.href = `app.html?report=${encodeURIComponent(j.base_id)}&lang=${lang()}`; return; }
    if (!r.ok || !j.code) throw new Error(j.error || "");
    location.href = `app.html?report=x${encodeURIComponent(j.code)}&lang=${lang()}`;
  } catch (err) {
    say(() => srvMsg(err.message, tr("err")), true);
    btn.disabled = false;
  }
});
document.getElementById("hp-q").addEventListener("input", () => {
  if (msg?.err) say(null);
});
