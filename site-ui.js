// site-ui.js — общий модуль страниц кроме app.html (homepage/market/valuate/list-apartment…):
// тема, переключатель языка (RU/PL) и кнопка профиля. Не импорт app.js: там логика карты и
// списка, а словарь и меню привязаны к разметке app.html.
//
// Меню профиля (одна разметка на всех страницах) показывает счётчики избранного/скрытых/мест
// из localStorage; пункты — ссылки на app.html?view=fav|hidden и app.html#places. Вход по
// личной ссылке из бота — syncProfile(): объединяет избранное и скрытые сайта с ботом
// (6.valuate/api.py: GET /profile, POST /profile/sync).
//
// Внешний файл, не инлайн-скрипт: CSP страниц — script-src 'self' без 'unsafe-inline'.

import { API_BASE } from "./api-base.js?v=920a2bb26b23";
import { pageDict } from "./lib/tr.js?v=920a2bb26b23";

/* Тексты меню профиля — общие для всех страниц; initLang() подмешивает их
 * под словарь страницы (ключи страницы главнее). */
const MENU_T = pageDict("ui_");   // тексты — 0.common/texts.json, ключи ui_…

/* Счётчик посещений (site_stats.py, api.py POST /hit): одна запись на
 * открытие страницы — страница, откуда пришли (домен) и метка ссылки ?src=
 * (например, ссылка, разосланная знакомым: ...?src=friends). Ни адреса, ни
 * cookie сайт не хранит. sendBeacon text/plain — без предварительного CORS-
 * запроса и не задерживает страницу. Локальная проверка (serve.py) не
 * считается. Модуль подключают все страницы — вызов здесь, один раз. */
/* Метка ссылки ?src= живёт всё посещение (sessionStorage): человек приходит
 * на главную, переходит в список — шаги воронки остаются за его меткой. */
function srcTag() {
  let s = (new URLSearchParams(location.search).get("src") || "").replace(/[^a-z0-9_-]/gi, "").slice(0, 20);
  try {
    if (s) sessionStorage.setItem("wf_src", s);
    else s = sessionStorage.getItem("wf_src") || "";
  } catch {}
  return s;
}

function trackVisit() {
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1") return;
  const page = (location.pathname.split("/").pop() || "index").replace(/\.html$/, "");
  let ref = "";
  try { const r = new URL(document.referrer); if (r.hostname !== host) ref = r.hostname; } catch {}
  const src = srcTag();
  try {
    navigator.sendBeacon(`${API_BASE}/hit`,
      new Blob([JSON.stringify({ p: page, r: ref, s: src })], { type: "text/plain" }));
  } catch {}
}
trackVisit();

/* Воронка (site_stats.py): шаги после открытия страницы — 'card' (открыл
 * карточку квартиры, шлёт app.js) и 'bot' (нажал ссылку на бота). Ссылкам на
 * бота дописываем ?start=web_<метка>: бот увидит её при первом /start и
 * запишет, что человек пришёл с сайта. */
export function trackEvent(e) {
  const host = location.hostname;
  if (host === "localhost" || host === "127.0.0.1") return;
  const page = (location.pathname.split("/").pop() || "index").replace(/\.html$/, "");
  const src = srcTag();
  try {
    navigator.sendBeacon(`${API_BASE}/hit`,
      new Blob([JSON.stringify({ p: page, s: src, e })], { type: "text/plain" }));
  } catch {}
}
document.addEventListener("click", (ev) => {
  const a = ev.target.closest?.('a[href^="https://t.me/Flats_Warsaw_Bot"]');
  if (!a) return;
  trackEvent("bot");
  try {
    const u = new URL(a.href);
    if (!u.searchParams.get("start")) {
      const src = srcTag();
      u.searchParams.set("start", src ? `web_${src}` : "web");
      a.href = u.toString();
    }
  } catch {}
}, true);

/* Ошибки сервера (6.valuate) приходят по-русски — в польской версии переводим известные и
 * подставляем общую фразу для остальных; технические сообщения JS («Failed to fetch»,
 * «Unexpected token») посетителю не показываем. */
const SRV_PL = [
  ["Адрес должен быть текстом", "Adres musi być tekstem, np. „Prosta 67”"],
  ["Этаж (", "Piętro jest wyżej niż liczba pięter w budynku"],
  ["Комнаты: нужно целое число", "Pokoje: potrzebna liczba całkowita"],
  ["Этаж: нужно целое число", "Piętro: potrzebna liczba całkowita"],
  ["Этажей в доме: нужно целое число", "Pięter w budynku: potrzebna liczba całkowita"],
  ["Год постройки: нужно целое число", "Rok budowy: potrzebna liczba całkowita"],
  ["Все оси места на нуле", "Wszystkie osie lokalizacji mają wagę 0, a mieszkanie nie jest wypełnione — nie ma z czego policzyć oceny. Przywróć wagę choć jednej osi albo uzupełnij parametry mieszkania."],
  ["Лимит — 5 отчётов в день", "Limit to 5 raportów dziennie — na dziś został wyczerpany. Kolejne raporty jutro."],
  ["Точка вне Варшавы", "Punkt poza Warszawą"],
  ["Место вне Варшавы", "Miejsce poza Warszawą"],
  ["Адрес не найден в Варшаве", "Nie znaleziono adresu w Warszawie"],
  ["Введите адрес", "Wpisz adres"],
  ["Укажите адрес или ссылку", "Podaj adres albo link do ogłoszenia Otodom"],
  ["Укажите местоположение", "Podaj lokalizację: adres albo współrzędne"],
  ["Укажите адрес квартиры", "Podaj adres mieszkania"],
  ["Укажите, как к вам обращаться", "Podaj, jak się do Ciebie zwracać"],
  ["Пока разбираем только объявления Otodom", "Na razie analizujemy tylko ogłoszenia z Otodom. Wyślij adres mieszkania — zrobimy raport po adresie."],
  ["Это не похоже на ссылку на объявление", "To nie wygląda na link do ogłoszenia Otodom"],
  ["Объявление снято с публикации", "Ogłoszenie zostało zdjęte albo nie istnieje."],
  ["На странице объявления", "W ogłoszeniu nie ma współrzędnych — zrób raport po adresie."],
  ["Геокодирование недоступно", "Wyszukiwanie adresów jest chwilowo niedostępne — wpisz współrzędne"],
  ["Ссылка на профиль недействительна", "Link do profilu jest nieważny — wyślij do bota /profile"],
  ["Не удалось отправить заявку", "Nie udało się wysłać zgłoszenia, spróbuj później"],
  // 06.12.2026: лимиты, контакты, диапазоны чисел
  ["Поиск адресов на сегодня исчерпан", "Limit wyszukiwania adresów na dziś został wyczerpany — wskaż punkt na mapie albo spróbuj jutro"],
  ["Дневной лимит", "Dzienny limit zapytań z Twojego adresu został wyczerpany — spróbuj jutro."],
  ["Укажите хотя бы один способ связи", "Podaj co najmniej jeden kontakt: telefon, Telegram lub e-mail"],
  ["Описание слишком длинное", "Opis jest za długi"],
  ["Проверьте email", "Sprawdź adres e-mail"],
  ["Площадь:", "Powierzchnia: od 5 do 1000 m²"], ["Комнаты:", "Pokoje: od 1 do 20"], ["Этаж:", "Piętro: od −2 do 100"],
  ["Этажей в доме:", "Pięter w budynku: od 1 do 100"], ["Год постройки:", "Rok budowy: od 1800 do 2030"], ["Цена:", "Cena: podaj kwotę większą od zera"],
  ["Сейчас идёт обновление базы", "Trwa aktualizacja bazy — autouzupełnianie z linku jest chwilowo niedostępne."],
  ["Источник временно недоступен", "Źródło jest chwilowo niedostępne do automatycznego pobrania."],
  ["Укажите адрес", "Podaj adres"],   // в конце: короче остальных «Укажите адрес …» (поиск по началу строки)
];
export function srvMsg(text, fallback) {
  const s = String(text || "").trim();
  if (!s || /Failed to fetch|NetworkError|Unexpected token|JSON|Load failed/i.test(s)) return fallback;
  if (document.documentElement.lang !== "pl" || !/[а-яё]/i.test(s)) return s;
  const hit = SRV_PL.find(([ru]) => s.startsWith(ru));
  return hit ? hit[1] : fallback;
}

export function initTheme() {
  const btn = document.getElementById("theme");
  if (!btn) return;
  try {
    const saved = localStorage.getItem("wf_theme");
    const theme = saved || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", theme);
    btn.setAttribute("aria-pressed", String(theme === "dark"));
  } catch {}
  btn.onclick = () => {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    btn.setAttribute("aria-pressed", String(next === "dark"));
    try { localStorage.setItem("wf_theme", next); } catch {}
  };
}

/* T — {ru:{...}, pl:{...}}, свой на каждой странице (текст там разный).
 * onChange(lang, tr) — необязательный хук для текста, которого нет в
 * разметке как data-i18n* (например, текст, который страница сама
 * генерирует в JS — сообщения об ошибках, подписи результата). Вызывается
 * и сразу при загрузке (с сохранённым языком), и при каждом переключении.
 *
 * ?lang= в адресе главнее localStorage — тот же паритет, что в app.js
 * (комментарий там: «бот шлёт lang= осознанно, под язык подписчика»). Без
 * этого будущая диплинк-ссылка бота на любую из этих страниц игнорировала
 * бы выбранный подписчиком язык. */
export function initLang(T, onChange) {
  const btn = document.getElementById("lang");
  let LANG;
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "pl" || q === "ru") {
    LANG = q;
  } else {
    try { LANG = localStorage.getItem("wf_lang") || "ru"; } catch { LANG = "ru"; }
  }
  T = { ru: { ...MENU_T.ru, ...T.ru }, pl: { ...MENU_T.pl, ...T.pl } };
  const tr = (k) => (T[LANG] && T[LANG][k] !== undefined ? T[LANG][k] : T.ru[k]) ?? k;

  function apply() {
    document.documentElement.lang = LANG;
    if (btn) btn.textContent = LANG === "ru" ? "PL" : "RU";
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = tr(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = tr(el.dataset.i18nPh); });
    document.querySelectorAll("[data-i18n-title]").forEach((el) => { el.title = tr(el.dataset.i18nTitle); });
    document.querySelectorAll("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", tr(el.dataset.i18nAria)); });
    // заголовок вкладки по-польски: страница с page_title в словаре
    if (T[LANG] && typeof T[LANG].page_title === "string") document.title = T[LANG].page_title;
    if (onChange) onChange(LANG, tr);
  }

  if (btn) {
    btn.onclick = () => {
      LANG = LANG === "ru" ? "pl" : "ru";
      try { localStorage.setItem("wf_lang", LANG); } catch {}
      // lang= в адресе — та же ссылка на эту страницу дальше открывается
      // на выбранном языке (скопировал/переслал — язык не потерялся).
      const p = new URLSearchParams(location.search);
      p.set("lang", LANG);
      history.replaceState(null, "", `?${p}`);
      apply();
    };
  }
  apply();
  return { lang: () => LANG, tr };
}

/* Кнопка профиля и её меню. Вызывать ДО initLang(): здесь выбирается ключ
 * строки состояния (вошли / без входа), текст подставит initLang(). */
/* Разделы сайта в меню профиля: до 1140 px верхнее меню .top-nav скрыто — копируем ссылки
 * шапки в начало меню; видны только на узком экране (app.css .menu-nav). */
export function addMenuNav() {
  const list = document.querySelector("#profile-menu .menu-list");
  const links = document.querySelectorAll(".top-nav a");
  if (!list || !links.length || list.querySelector(".menu-nav")) return;
  const box = document.createElement("div");
  box.className = "menu-nav";
  links.forEach((a) => {
    const c = a.cloneNode(true);
    c.className = "menu-row";
    box.appendChild(c);
  });
  list.prepend(box);
}

/* Текущая страница в меню: «Мой профиль», «Справка», «Конфиденциальность». Ссылки на разделы
 * приложения (app.html?view=…) — не страницы. */
function markMenuPage() {
  if (document.querySelector("#profile-menu .menu-nav [aria-current]")) return;   // уже отмечена в разделах
  const here = location.pathname.split("/").pop();
  document.querySelectorAll("#profile-menu a.menu-row[href]").forEach((a) => {
    if (a.getAttribute("href").split("#")[0] === here) a.setAttribute("aria-current", "page");
  });
}

export function initProfile() {
  addMenuNav();
  markMenuPage();
  const btn = document.getElementById("profile-btn");
  const menu = document.getElementById("profile-menu");
  if (!btn || !menu) return;
  const logged = !!profileToken();
  const status = document.getElementById("menu-status");
  if (status) status.dataset.i18n = logged ? "profile_in" : "profile_device";
  const foot = document.getElementById("menu-login-foot");
  if (foot) foot.hidden = logged;
  const tg = document.getElementById("tg-login");   // кнопка в шапке (редизайн 02.12.2026)
  if (tg) tg.hidden = logged;

  function setOpen(on) {
    menu.hidden = !on;
    btn.setAttribute("aria-expanded", String(on));
  }
  btn.onclick = (e) => { e.stopPropagation(); setOpen(menu.hidden); };
  menu.addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => setOpen(false));
  // Esc закрывает меню и возвращает фокус на кнопку
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !menu.hidden) { setOpen(false); btn.focus(); }
  });

  refreshMenuBadges();
  // вошли — избранное/скрытые из бота доливаются к себе, счётчики обновятся
  if (logged) syncProfile().then(() => refreshMenuBadges());
}

function _stored(key) {
  try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
  catch { return []; }
}

/* Квартиры в продаже — по квартире список её ключей (export.py → live.json, flat_keys.site_keys:
 * номер, группа, старые номера, повторы). Избранное/скрытые хранят и снятые с продажи — считать
 * их нельзя: список их всё равно не покажет. Тот же приём с версией, что в app.js::load():
 * meta.json мимо кеша, apartments.json — по его версии (обычно уже в кеше
 * браузера после списка). Не загрузилось — null, считаем все сохранённые. */
let _live = null;
export function liveKeys() {
  if (_live) return _live;
  _live = (async () => {
    try {
      const meta = await fetch(`data/meta.json?_=${Date.now()}`, { cache: "no-store" }).then((r) => r.json());
      // маленький список ключей (export.py → live.json) вместо 2 МБ квартир ради двух чисел
      const v = encodeURIComponent(meta.data_hash || meta.generated || "");
      const r = await fetch(`data/live.json?v=${v}`);
      if (r.ok) return (await r.json()).map((ks) => (Array.isArray(ks) ? ks : [ks]).map(String));
      const apts = await fetch(`data/apartments.json?v=${encodeURIComponent(meta.generated || "")}`).then((x) => x.json());
      return apts.map((a) => [...new Set([a.g || a.id, a.id, ...(a.ak || []), ...(a.gm || [])].map(String))]);
    } catch { return null; }
  })();
  return _live;
}

/* Сколько сохранённых (wf_fav / wf_hidden) квартир сейчас в продаже: квартира — один раз, если
 * сохранена под любым своим ключом. Избранное: скрытая под любым ключом считается, только если в
 * избранном под ключом карточки (первый в live.json) — app.js relistCarry не переносит в
 * избранное скрытую. Правило — flat_keys.live_count (бот). */
export async function liveCount(key) {
  const flats = await liveKeys();
  const saved = new Set(_stored(key).map(String));
  const hid = key === "wf_fav" ? new Set(_stored("wf_hidden").map(String)) : new Set();
  return flats ? flats.filter((ks) => ks.some((k) => saved.has(k))
    && (saved.has(ks[0]) || !ks.some((k) => hid.has(k)))).length : saved.size;
}

/* Счётчики меню. На app.html свои живые счётчики — там эта функция не
 * вызывается. */
export async function refreshMenuBadges() {
  const counts = { "menu-fav": await liveCount("wf_fav"), "menu-hidden": await liveCount("wf_hidden"),
                   "menu-places": _stored("wf_places").length };
  for (const [id, n] of Object.entries(counts)) {
    const b = document.querySelector(`#${id} .menu-badge`);
    if (b) { b.hidden = n === 0; b.textContent = String(n); }
  }
  const dot = document.getElementById("profile-dot");
  if (dot) dot.hidden = !(counts["menu-fav"] || counts["menu-hidden"]);
}

/* Вход по личной ссылке: профиль с сервера + объединение избранного и
 * скрытых с ботом (в обе стороны, объединением — удаление на одной стороне
 * другую не трогает). Один раз на загрузку страницы. Возвращает
 * {prefs, bot} или null (нет входа, ссылка отозвана, сервер недоступен).
 * Отозванная ссылка (401) — забываем токен: дальше страница без входа. */
let _sync = null;
/* Изменения избранного/скрытого → бот (POST /profile/sync). Тело — любые из
 * favorites/hidden/unfavorites/unhidden. Без входа — ничего. */
export async function pushLists(changes, tok = profileToken()) {
  if (!tok) return;
  try {
    const r = await fetch(`${API_BASE}/profile/sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Profile-Token": tok },
      body: JSON.stringify(changes),
    });
    // ушло в бот — это и есть новое общее состояние: иначе отмена в боте при следующей
    // загрузке перебивалась бы снова
    if (r.ok) {
      for (const [key, add, del] of [["wf_fav", "favorites", "unfavorites"], ["wf_hidden", "hidden", "unhidden"]]) {
        if (!changes[add] && !changes[del]) continue;
        let base;
        try { base = JSON.parse(localStorage.getItem(`${key}_base`) || "null"); } catch { base = null; }
        if (!Array.isArray(base)) continue;
        const set = new Set(base.map(String));
        (changes[add] || []).forEach((k) => set.add(String(k)));
        (changes[del] || []).forEach((k) => set.delete(String(k)));
        try { localStorage.setItem(`${key}_base`, JSON.stringify([...set])); } catch {}
      }
    }
  } catch {}
}

export function syncProfile() {
  if (_sync) return _sync;
  _sync = (async () => {
    const tok = profileToken();
    if (!tok) return null;
    let data;
    try {
      const r = await fetch(`${API_BASE}/profile`, { headers: { "X-Profile-Token": tok } });
      if (r.status === 401) { forgetProfileToken(); return null; }
      if (!r.ok) return null;
      data = await r.json();
    } catch { return null; }
    const bot = data.bot || {};
    /* Сверка «трёх сторон»: этот браузер, бот и последнее общее состояние (wf_*_base). Было в
     * общем состоянии, а в боте нет — удалили в боте; в браузере нет — удалили здесь. Первая
     * сверка (базы ещё нет): общего прошлого нет — отметки объединяются. */
    const merged = {};
    for (const [key, name] of [["wf_fav", "favorites"], ["wf_hidden", "hidden"]]) {
      const mine = _stored(key).map(String);
      const theirs = (bot[name] || []).map(String);
      let base;
      try { base = JSON.parse(localStorage.getItem(`${key}_base`) || "null"); } catch { base = null; }
      if (!Array.isArray(base)) base = [];     // первый вход: отметки до входа — к отметкам бота, а не долой (B-1649)
      const gone = new Set(base.map(String).filter((k) => !theirs.includes(k) || !mine.includes(k)));
      merged[name] = [...new Set([...mine, ...theirs])].filter((k) => !gone.has(k));
    }
    // избранное и скрытое исключают друг друга; «и там, и там» — остаётся избранным
    merged.hidden = merged.hidden.filter((k) => !merged.favorites.includes(k));
    const push = {};
    for (const [key, name, un] of [["wf_fav", "favorites", "unfavorites"], ["wf_hidden", "hidden", "unhidden"]]) {
      const theirs = (bot[name] || []).map(String);
      const add = merged[name].filter((k) => !theirs.includes(k));
      const del = theirs.filter((k) => !merged[name].includes(k));
      if (add.length) push[name] = add;
      if (del.length) push[un] = del;
      try {
        localStorage.setItem(key, JSON.stringify(merged[name]));
        localStorage.setItem(`${key}_base`, JSON.stringify(merged[name]));
      } catch {}
    }
    if (Object.keys(push).length) await pushLists(push, tok);
    // места из профиля — и в этот браузер (счётчик меню на любой странице)
    // …но пустым списком не стираем добавленное до первого входа: app.js отправит его профилю (B-1696)
    // а к местам профиля добавляем недостающие, не больше трёх: базу ставим, только когда добавить нечего
    const theirs = (data.prefs || {}).places;
    // вход был до появления отметки, а в профиле мест никогда не сохраняли — то же, что первый вход
    if (localStorage.getItem("wf_places_base") === null && !(theirs || []).length && !(data.prefs || {}).places_at) {
      try { localStorage.setItem("wf_places_base", "0"); } catch {}
    }
    const seen = localStorage.getItem("wf_places_base") !== "0";
    if (Array.isArray(theirs)) {
      const kept = seen ? theirs : _without(theirs, _stored("wf_places_gone"));      // удалённое без входа — удалено (B-1753)
      const extra = seen ? [] : _without(_stored("wf_places"), [...theirs, ..._stored("wf_places_was")]).slice(0, Math.max(0, 3 - kept.length));
      try {
        const moved = !seen && localStorage.getItem("wf_places_moved") === "1";      // «Сделать первым» без связи: порядок здешний
        const order = _stored("wf_places");
        const at = (m) => { const i = order.findIndex((p) => !_without([m], [p]).length); return i < 0 ? order.length : i; };
        const all = [...kept, ...extra];
        localStorage.setItem("wf_places", JSON.stringify(moved ? all.sort((x, y) => at(x) - at(y)) : all));
        localStorage.setItem("wf_places_was", JSON.stringify(kept));
        if (!moved && !extra.length && kept.length === theirs.length) sharedPlaces(theirs);
      } catch {}
    }
    return { prefs: data.prefs || {}, bot };
  })();
  return _sync;
}

/* «Мои места» без связи с профилем (вышел, сервер недоступен): wf_places_was — общие с профилем и до сих пор не тронутые,
 * wf_places_gone — общие, но удалённые здесь, wf_places_moved — порядок меняли здесь. Место одно и то же, если точка та же. */
const _without = (list, drop) => list.filter((m) => m && !drop.some((p) => Math.abs(p.lat - m.lat) < 1e-4 && Math.abs(p.lon - m.lon) < 1e-4));
export function trackPlaces(places) {
  try {
    const was = _stored("wf_places_was");
    const gone = _without(was, places);
    const at = _without(was, gone).map((m) => places.findIndex((p) => !_without([m], [p]).length));
    if (at.some((x, i) => i && x < at[i - 1])) localStorage.setItem("wf_places_moved", "1");
    localStorage.setItem("wf_places_was", JSON.stringify(_without(was, gone)));
    localStorage.setItem("wf_places_gone", JSON.stringify([..._without(_stored("wf_places_gone"), places), ...gone]));
    if (localStorage.getItem("wf_ptoken")) localStorage.setItem("wf_places_base", "0");      // ещё не дошло до профиля
  } catch {}
}
/** Места записаны в профиль или совпали с ним. */
export function sharedPlaces(places) {
  localStorage.setItem("wf_places_base", "1");
  localStorage.setItem("wf_places_was", JSON.stringify(places));
  localStorage.removeItem("wf_places_gone");
  localStorage.removeItem("wf_places_moved");
}

/* Встроенный браузер Telegram: у него своё хранилище, и «Открыть в Chrome/Safari» уносит только
 * адрес — токен из адреса не убираем. Признаки: TelegramWebviewProxy (Android и iOS) и
 * «Telegram» в User-Agent (Android). */
export function inTelegramBrowser() {
  return typeof window.TelegramWebviewProxy !== "undefined" || /Telegram/i.test(navigator.userAgent || "");
}

/* Токен личного профиля (profiles.py): бот выдаёт ссылку вида ...?t=<токен>.
 * Любая страница, открытая по такой ссылке, забирает токен в localStorage
 * (wf_ptoken) и убирает его из адресной строки — чтобы он не остался в
 * истории/закладках и не ушёл дальше при копировании ссылки. Исключение —
 * встроенный браузер Telegram: там токен остаётся в адресе (и возвращается
 * туда, если его уже нет), чтобы «Открыть в браузере» перенесло и вход. */
export function profileToken() {
  const p = new URLSearchParams(location.search);
  const t = p.get("t");
  if (t) {
    try {      // первый вход в этом браузере: его места ещё не сверены с профилем («0» — syncProfile добавит недостающие)
      if (!localStorage.getItem("wf_ptoken")) localStorage.setItem("wf_places_base", "0");
      localStorage.setItem("wf_ptoken", t);
    } catch {}
    if (!inTelegramBrowser()) {
      p.delete("t");
      const q = p.toString();
      history.replaceState(null, "", location.pathname + (q ? `?${q}` : "") + location.hash);
    }
    return t;
  }
  let saved = null;
  try { saved = localStorage.getItem("wf_ptoken"); } catch {}
  if (saved && inTelegramBrowser()) {
    p.set("t", saved);
    history.replaceState(null, "", `${location.pathname}?${p}${location.hash}`);
  }
  return saved;
}

export function forgetProfileToken() {
  try {      // места, уже общие с профилем: при новом входе это не «добавленные до входа»
    if (localStorage.getItem("wf_places_base") === "1") localStorage.setItem("wf_places_was", localStorage.getItem("wf_places") || "[]");
    ["wf_ptoken", "wf_places_base"].forEach((k) => localStorage.removeItem(k));
  } catch {}
}

/* ── «Как считается рейтинг» ─────────────────────────────────────────────────
 * Значок ⓘ у слова «Рейтинг» (список, карточка, «Оценить квартиру») и нажатие на название оси
 * открывают одно окно: что такое общий рейтинг и что входит в каждую ось. Окно — <dialog>
 * (Esc и клик мимо закрывают), на телефоне — шторкой снизу. Порядок осей — SCORE_AXES. */
const GUIDE_URL = "help.html";   // справка сайта вместо старого гида в Notion (06.12.2026)
const RH = pageDict("rh_");   // тексты — 0.common/texts.json, ключи rh_…
/* «Как считается время до мест» — то же окно, другой текст. Пункты — dt/dd, как оси. */
const RH_COMMUTE = pageDict("rhc_");   // тексты — 0.common/texts.json, ключи rhc_…
/* «Что рядом»: что из списка входит в рейтинг и что показано на карте */
const RH_NEAR = pageDict("rhn_");   // тексты — 0.common/texts.json, ключи rhn_…
const RH_KIND = { commute: RH_COMMUTE, near: RH_NEAR };
const rhLang = () => (document.documentElement.lang === "pl" ? "pl" : "ru");

/** HTML значка ⓘ; клик обрабатывается делегированием ниже. */
// inCard — внутри карточки списка (сама карточка — кнопка): мышью кликается, но в порядок
// Tab не попадает, иначе лишние остановки на каждой карточке
export function rateHelpBtn(inCard = false, kind = "") {
  const t = (RH_KIND[kind] || RH)[rhLang()];
  return `<button type="button" class="rh-btn" data-rh="${kind}" aria-label="${t.btn}" title="${t.btn}"${inCard ? ' tabindex="-1"' : ""}>?</button>`;
}

export function openRateHelp(axis = null, kind = "") {
  let t = (RH_KIND[kind] || RH)[rhLang()];
  // телефон: наводить нечем — свой текст пункта (t.touch = [индекс, текст])
  if (t.touch && !matchMedia("(hover: hover)").matches) {
    const ax = t.axes.slice(); ax[t.touch[0]] = [ax[t.touch[0]][0], t.touch[1]]; t = { ...t, axes: ax };
  }
  let dlg = document.getElementById("rh-dlg");
  if (!dlg) {
    dlg = document.createElement("dialog");
    dlg.id = "rh-dlg";
    dlg.className = "rh";
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });   // клик по подложке
    document.body.appendChild(dlg);
  }
  dlg.setAttribute("aria-labelledby", "rh-title");
  dlg.innerHTML = `<div class="rh-body">
      <div class="rh-head"><h2 id="rh-title">${t.title}</h2>
        <button type="button" class="rh-close" aria-label="${t.close}">✕</button></div>
      <p class="rh-intro">${t.intro}</p>
      <dl class="rh-axes">${t.axes.map(([n, d], i) =>
        `<div class="rh-ax${axis === i ? " rh-ax--on" : ""}"><dt>${n}</dt><dd>${d}</dd></div>`).join("")}</dl>
      <p class="rh-not">${t.not} <a href="${GUIDE_URL}?lang=${rhLang()}#hl-${kind === "commute" ? "profile" : "rating"}" target="_blank" rel="noopener">${t.more}</a></p>
    </div>`;
  dlg.querySelector(".rh-close").onclick = () => dlg.close();
  if (!dlg.open) dlg.showModal();
  dlg.querySelector(".rh-ax--on")?.scrollIntoView({ block: "nearest" });
}

// ⓘ и названия осей (data-rh-axis="0…4") — в любом месте страницы; не даём клику
// дойти до карточки/строки сводки (иначе она бы раскрылась или выбралась)
document.addEventListener("click", (e) => {
  const el = e.target.closest?.("[data-rh], [data-rh-axis]");
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  openRateHelp(el.dataset.rhAxis != null ? Number(el.dataset.rhAxis) : null, el.dataset.rh || "");
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const el = e.target.closest?.("[data-rh-axis]");
  if (!el) return;
  e.preventDefault();
  e.stopPropagation();
  openRateHelp(Number(el.dataset.rhAxis));
}, true);
