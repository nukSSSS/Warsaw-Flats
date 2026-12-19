/* privacy.js — страница «Конфиденциальность» (10.10.2026, экспертный разбор:
 * политики не было, хотя бот и сайт хранят данные пользователей, а форма заявки
 * собирает контакты). Текст — RU/PL, тот же site-ui.js для темы/языка/профиля.
 * Факты в тексте должны совпадать с кодом: что хранит бот (4.bot/bot.py
 * settings), профиль (profiles.py), счётчик (site_stats.py), лимиты
 * (6.valuate/api.py::_budget_key), сроки копий (backup_settings.py, backup_db.py). */

import { initTheme, initLang, initProfile } from "./site-ui.js?v=150c1c340e12";
import { pageDict } from "./lib/tr.js?v=150c1c340e12";

const $ = (s) => document.querySelector(s);

const T = pageDict("priv_");   // тексты — 0.common/texts.json, ключи priv_…

function render(tr, lang) {
  $("#pv-body").innerHTML = T[lang].sections.map(([h, ps]) =>
    `<section class="pv-card"><h2>${h}</h2>${ps.length > 1
      ? `<ul>${ps.map((p) => `<li>${p}</li>`).join("")}</ul>` : `<p>${ps[0]}</p>`}</section>`).join("");
  document.title = `Warsaw Flats — ${tr("pv_h1").toLowerCase()}`;
}

initTheme();
initProfile();      // до initLang: тот читает состояние входа (аудит 21.10 — «без входа» у вошедших)
const langApi = initLang(T, (lang, tr) => render(tr, lang));
render(langApi.tr, langApi.lang());
