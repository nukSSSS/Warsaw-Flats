/* help.js — «Вопросы и ответы»: справка для пользователей вместо
 * Notion-гида и страницы «Обучение». Тексты описывают ТЕКУЩЕЕ состояние сайта и
 * бота — при новых функциях дополнять здесь (Notion больше не основной источник).
 * Разделы → вопросы (раскрываются) → ответ: абзацы или список. Поиск фильтрует
 * вопросы по тексту вопроса и ответа и раскрывает найденные. */

import { initTheme, initLang, initProfile } from "./site-ui.js?v=d2e1f3f8f1b0";
import { pageDict } from "./lib/tr.js?v=d2e1f3f8f1b0";

const $ = (s) => document.querySelector(s);

const T = pageDict("help_");   // тексты — 0.common/texts.json, ключи help_…

const para = (x) => Array.isArray(x) ? `<ul>${x.map((li) => `<li>${li}</li>`).join("")}</ul>` : `<p>${x}</p>`;
const plain = (s) => s.replace(/<[^>]+>/g, " ").toLowerCase();

function render(tr, lang) {
  const secs = T[lang].sections;
  $("#hl-toc").innerHTML = secs.map(([id, h]) => `<a class="ds-pill" href="#hl-${id}">${h}</a>`).join("");
  $("#pv-body").innerHTML = secs.map(([id, h, qs]) =>
    `<section class="pv-card" id="hl-${id}"><h2>${h}</h2>${qs.map(([q, a]) =>
      `<details class="hl-q"><summary>${q}</summary><div class="hl-a">${a.map(para).join("")}</div></details>`).join("")}</section>`).join("");
  document.title = `Warsaw Flats — ${tr("pv_h1").toLowerCase()}`;
  filter();
}

/* Поиск: оставляем вопросы, где есть все слова запроса, найденные раскрываем */
function filter() {
  const words = ($("#hl-q").value || "").toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  document.querySelectorAll(".pv-card").forEach((sec) => {
    let n = 0;
    sec.querySelectorAll(".hl-q").forEach((d) => {
      const ok = words.every((w) => plain(d.textContent).includes(w));   // текст, не HTML: иначе находило «nbsp»
      d.hidden = !ok; d.open = ok && words.length > 0; n += ok;
    });
    sec.hidden = !n; shown += n;
  });
  $("#hl-toc").hidden = words.length > 0;
  $("#hl-empty").hidden = shown > 0;
}

initTheme();
initProfile();      // до initLang: тот читает состояние входа (как на privacy)
const langApi = initLang(T, (lang, tr) => render(tr, lang));
render(langApi.tr, langApi.lang());
$("#hl-q").addEventListener("input", filter);
