/* Warsaw Flats — прототип интерфейса.
 *
 * Данные приходят готовыми из 5.web/export.py (apartments.json + meta.json).
 * Питон здесь ничего не рисует: вся вёрстка живёт в html/css/js, поэтому правка
 * интерфейса не требует трогать пайплайн — ради этого модуль и заводился.
 *
 * Разделение обязанностей:
 *   state   — что выбрано пользователем
 *   apply() — единственное место, где считается «что показывать»
 *   render* — только рисуют, ничего не решают
 */

import { API_BASE } from "./api-base.js?v=920a2bb26b23";
import { profileToken, syncProfile, pushLists, trackEvent, rateHelpBtn, addMenuNav, srvMsg, trackPlaces, sharedPlaces } from "./site-ui.js?v=920a2bb26b23";
import { nf, pctOf, signed, money, num, fmtDate, daysBetween, esc, safeUrl, noiseBand } from "./lib/format.js?v=920a2bb26b23";
import { searchFromParams, matchesSearch } from "./lib/search.js?v=920a2bb26b23";
import { makeTr } from "./lib/tr.js?v=920a2bb26b23";
import { copiesBySeller } from "./lib/copies.js?v=920a2bb26b23";
import { saveLocal, turnOn } from "./lib/saved.js?v=920a2bb26b23";

// #places / #want — переход из «Мой профиль» («Изменить»). Запомнить до того,
// как apply() перепишет адрес фильтрами (replaceState без хэша).
let shortOpen = null;   // открыт поиск по ?s=<код> (resolveShort/syncUrl)
const START_HASH = location.hash;
/* ?card=<id> — открыть карточку квартиры сразу (ссылка из бота, в том числе на снятую:
 * на Otodom объявления уже нет, у нас карточка осталась). Запоминаем до первого syncUrl(). */
const START_CARD = new URLSearchParams(location.search).get("card");

const $ = (s) => document.querySelector(s);

const state = {
  all: [], meta: null, shown: [],
  layers: {}, collapsed: false, axes: [],
  cmpId: null,          // первая отложенная квартира; вторая берётся из карточки
  rooms: new Set(), market: new Set(), districts: new Set(), subs: new Set(),
  seller: new Set(), cond: new Set(),
  sort: "p", activeId: null,
  base: [],             // выдача после всех фильтров, КРОМЕ «рядом с остановкой»
  near: null,           // {p:[lat,lon], r, name} — фильтр «квартиры рядом с остановкой»
  want: [],             // «Важно для меня»: коды удобств (AMEN) по важности — порядок, не фильтр
  places: [],           // «Мои места»: [{name, q, lat, lon}], первое — для фильтра «≤ N мин»
  placeTimes: [],       // [{otodom_id: минуты}] — по месту на элемент places
  placeWalk: [],        // [{otodom_id: мин}] — пешком до первой остановки у квартиры
  placeAlt: [],         // [{otodom_id: мин}] — автобусом, если быстрее основного пути на 10+ мин
  walkMax: (() => { try { const v = +localStorage.getItem("wf_walk_max"); return [10, 15, 20].includes(v) ? v : 15; } catch { return 15; } })(),
  placeModes: [],       // [{otodom_id: "mb"}] — каким транспортом это время (m метро, t трамвай, r поезд, b автобус; "" пешком)
  profilePrefs: null,   // профиль с сервера (вход по ссылке из бота) — места пишутся туда
  activeArch: false,    // открыта карточка СНЯТОЙ квартиры (её нет в state.shown — apply() её не закрывает)
  favArchOpen: false,   // раскрыта ли строка «Сняты с продажи — N из избранного»
  visited: {},          // «Посещённая»: {ключ квартиры: {v, at}} — localStorage wf_visited, при входе и профиль
  remoteNotes: {},      // заметки, как их последний раз прислал сервер, — для «сохранено в профиле»
  notes: {},            // «Моя заметка»: {ключ квартиры: {t, at}} — localStorage wf_notes, при входе и профиль
  bot: null,            // что знает бот (вход по ссылке): {query, subscribed, …} — кнопка «Уведомлять»
  hidden: new Set(),    // мой чёрный список: ключи групп/квартир (hideKey), хранится в localStorage
  showHidden: false,    // true — в списке ТОЛЬКО скрытые (посмотреть и вернуть)
  favorites: new Set(), // избранное: ключи групп/квартир (favKey), независимо от чёрного списка
  onlyFav: false,        // true — в списке ТОЛЬКО избранное (доп. фильтр, не режим просмотра)
};

let map;   // maplibregl.Map (см. «Карта»)
/* id квартиры, чья карточка открыла шторку — восстанавливаем фокус по НЕМУ,
 * а не по ссылке на DOM-узел: paintWindow() пересобирает карточки списка
 * через innerHTML при каждом select()/apply(), и любая захваченная ссылка на
 * узел становится отсоединённой раньше, чем шторку успевают закрыть. */
let sheetOpenerId = null;

/* Дебаунс: числовые фильтры дёргают apply() на каждый символ, а это фильтрация, сортировка,
 * перерисовка списка и маркеров и history.replaceState (Safari бросает SecurityError при
 * частых replaceState). */
function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
const debouncedApply = debounce(() => apply(), 200);

// ── Форматирование ──────────────────────────────────────────────────────────
// Снятые с продажи: "на рынке с <дата добавления> → снято <дата>" + суммарно дней. Нет r.on —
// без диапазона.
function removedPeriod(r) {
  const off = fmtDate(r.off);
  if (!r.on) return off ? `${tr("roff")} ${off}` : "—";
  const on = fmtDate(r.on);
  const days = daysBetween(r.on, r.off);
  return `${tr("f_since")} ${on} → ${tr("roff")} ${off}${days != null ? ` · ${days} ${tr("days_u")}` : ""}`;
}

/** Этаж: 0 — «партер» / «parter» */
const floorTxt = (f) => +f === 0 ? tr("ground_floor") : f;
// «выше 10-го» без точного этажа в тексте (ad_facts.above_10): в расчётах 11, на экране «>10»
const floorNo = (a) => a.fh ? ">10" : a.fl;

/* ── Переводы ────────────────────────────────────────────────────────────────
 * Все тексты — в общем словаре проекта 0.common/texts.json (сайт, бот, отчёты); сюда он
 * приходит модулем lib/texts.js (собирает ops/build_texts.py). Логика подписей — какие
 * значения подставить, какой вариант текста выбрать — lib/tr.js. Подписи осей и GIS-слоёв
 * приходят в meta.i18n из того же словаря и из карты. */

/* Язык: ?lang= из ссылки бота → выбор прошлого визита → русский.
 * Ссылка главнее localStorage: бот шлёт lang= осознанно, под язык подписчика. */
let LANG = (() => {
  const q = new URLSearchParams(location.search).get("lang");
  if (q === "pl" || q === "ru") return q;
  try { return localStorage.getItem("wf_lang") || "ru"; } catch { return "ru"; }
})();

/* tr, а не L: короткое имя затеняло бы глобальные объекты библиотек. */
const tr = makeTr(() => LANG);
// Подписи осей и слоёв приходят из meta.i18n (словарь бота + карта)
const axisName = (i) => state.meta?.i18n?.[LANG]?.axes?.[i] ?? state.meta.axes[i];
const distName = (ru) => state.meta?.i18n?.[LANG]?.dist?.[ru] ?? ru;

const LABEL = {
  get ut() { return tr("ut"); },
  get mt() { return tr("mt"); },
  get cs() { return tr("cs"); },
};

/** Аннуитетный платёж — те же параметры, что в боте (config.MORTGAGE_*),
 *  чтобы «владение» на сайте и в Telegram совпадало до злотого. */
/** «Владение» в месяц — считает 0.common/ownership.py при выгрузке (a.ow; тот же расчёт у бота):
 *  рата + czynsz из объявления, только факты. czynszu нет или отопление не городское — итог «от»
 *  (full=false). Свет и интернет не считаем — у всех разные. */
function ownCost(a) {
  const o = a.ow;
  if (!o) return null;
  return { rata: o.r, cz: a.cz || 0, czKnown: !!o.k, heatSep: !!o.s, full: !!o.f, total: o.t };
}

/** Строка «Владение» в карточке: итог + из чего он + откуда czynsz (HTML). */
function ownHtml(a) {
  // кредит — от «Реальной цены» (со всеми возможными паркингом и кладовкой; export.py, поле ow)
  const o = ownCost(a);
  if (!o) return "—";
  const f = (v) => nf.format(Math.round(v));
  const items = [`${tr("own_rata")}\u00a0${f(o.rata)}`];   // \u00a0 — сумма не отрывается от подписи
  if (a.czs === "none") items.push(tr("own_nocz"));
  else if (o.czKnown) items.push(`czynsz\u00a0${f(o.cz)}`);
  // строки: итог · из чего · чего нет в объявлении (уточнить) · что не входит
  const notes = [!o.czKnown ? tr("own_cz_ask") : a.czs === "desc" ? tr("own_desc") : "",
    o.heatSep ? tr("own_heat_ask")(tr("ht")[a.ht] || "") : ""].filter(Boolean);
  // итог — той же точности, что слагаемые (иначе «от ~4 440» при кредите 4 445)
  return esc(`${o.full ? "" : tr("own_from") + " "}${f(o.total)} ${tr("mo")}`) + `<span class="place-sub">${esc(items.join(" · "))}</span>` +
    notes.map((n) => `<span class="place-sub">${esc(n)}</span>`).join("") +
    `<span class="place-sub own-note">${esc(tr(a.czs === "none" ? "own_excl_none" : "own_excl"))}</span>`;
}

// ── Загрузка ────────────────────────────────────────────────────────────────
async function load() {
  applyStatic();
  /* Токен личного профиля (?t= из бота) — забрать ДО readUrl(): тот
   * переписывает адресную строку фильтрами и ?t= потерялся бы. */
  profileToken();
  /* Личные зоны — только по токену из ссылки. Нет токена или файл не найден
   * (чужой/устаревший токен) — молча остаёмся без них: фильтр «Дорога» сам
   * спрячется, а карточка не покажет строку про дорогу до дома. */
  const isoTok = new URLSearchParams(location.search).get("iso");
  const isoReq = isoTok && /^[0-9a-f]{6,32}$/.test(isoTok)
    ? fetch(`data/iso/${isoTok}.json?v=${Date.now()}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    : Promise.resolve(null);

  /* GitHub Pages отдаёт всё с max-age=600: браузер десять минут не спрашивает
   * сервер вообще, и после прогона страница показывала вчерашние цены.
   *
   * Схема: сперва тянем meta.json МИМО кеша (4 КБ, дёшево), берём из него
   * generated и подставляем как версию ко всем остальным файлам. Пока данные
   * те же — работает обычный кеш; пересобрался пайплайн — версия изменилась,
   * и браузер честно перекачает. Гасить кеш у всех файлов подряд нельзя:
   * это 1.5 МБ квартир на каждое обновление страницы. */
  // ответ не 200 (404/503 туннеля) — понятная ошибка, а не «Unexpected token <»
  const okJson = (r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); };
  const meta = await fetch(`data/meta.json?_=${Date.now()}`, { cache: "no-store" }).then(okJson);
  const v = encodeURIComponent(meta.generated || "");
  BUILD = v;

  const [apts, layers] = await Promise.all([
    fetch(`data/apartments.json?v=${v}`).then(okJson),
    fetch(`data/layers.json?v=${v}`).then((r) => r.json()).catch(() => ({})),
  ]);
  state.all = apts;
  state.meta = meta;
  QUIET_DB = meta.quiet_db ?? QUIET_DB;
  LOW_FLOOR = meta.low_floor ?? LOW_FLOOR;
  SCORE_COLORS = meta.score_colors ?? SCORE_COLORS;
  state.layers = layers;
  const iso = await isoReq;
  if (iso) {
    // приводим к тому же виду, что был у общей выгрузки — остальной код не знает
    // и не должен знать, откуда зоны взялись
    state.layers.iso = [{ tok: isoTok, bands: iso.bands }];
    state.layers.tt = { [isoTok]: iso.tt };
  }
  buildFilters();
  bindPlaces();
  bindNotify();
  bindArchLinks();
  measureChrome();
  initGutter();
  watchFreshness();
  loadHidden();       // чёрный список из localStorage — ДО readUrl(): ?hide= из бота дольётся в него
  loadFavorites();    // избранное из localStorage — ДО readUrl(): ?fav= из бота дольётся в него
  watchOtherTabs();
  loadWant();         // «Важно для меня» из localStorage — ДО readUrl(): ?want= из ссылки главнее
  loadSort();         // сортировка из localStorage — ДО readUrl(): ?sort= из ссылки может переопределить
  $("#sort").value = state.sort;
  fitSort();
  await resolveShort();   // ?s=<код> — короткая ссылка: подставить сохранённый поиск
  readUrl();          // фильтры из ссылки — до первого apply()
  loadVisited();      // «Посещённая» — localStorage; с профилем сливается в loadPlaces
  loadNotes();        // «Моя заметка» — localStorage; с профилем сливается в loadPlaces
  relistCarry();      // избранное/скрытое/заметки — на новые id переразмещённых квартир
  buildWant();
  restorePlaceTimes();   // минуты до «Моих мест» с прошлого раза — фильтр «≤ N мин» верен с первого числа
  initMap();
  // Фильтр по дороге задан, а минут ещё нет: число без него было бы больше настоящего и падало
  // через секунду (B-1590) — держим «загрузка…» до ответа, но не дольше COUNT_WAIT_MS
  countWaits = !hasCommute() && commuteAsked() && !START_CARD && !START_REPORT
    && !new URLSearchParams(location.search).get("report");
  if (!countWaits) apply();
  initMenu();
  const placesReady = loadPlaces();   // вход по ссылке из бота (избранное/скрытые с ботом) и «Мои места» — в фоне
  if (countWaits) {
    Promise.race([placesReady, new Promise((ok) => setTimeout(ok, COUNT_WAIT_MS))]).catch(() => {})
      .then(() => { if (countWaits) apply(); });
  }
  // ?report=<id> — отчёт по квартире; читаем адрес заново: короткая ?s=<код> раскрывается выше (resolveShort)
  const repId = new URLSearchParams(location.search).get("report") || START_REPORT;
  if (repId) { openReport(repId); return; }
  if (START_CARD) {   // в продаже — обычная карточка, снятая — карточка из архива
    // id повтора (gm) или квартиры, свёрнутой в ЖК (jm), — открываем видимую карточку. У соседних
    // карточек той же квартиры gm общий: повтор стоит в той, у которой есть группа (g)
    const a = state.all.find((x) => x.id === START_CARD)
      || state.all.find((x) => x.g && x.gm?.includes(START_CARD))
      || state.all.find((x) => x.gm?.includes(START_CARD) || x.jm?.includes(START_CARD));
    if (a) {
      // по ссылке — и карта к квартире: сразу, если готова, иначе по готовности
      linkCardId = a.id;
      select(a.id);
      if (mapReady && a.lat != null) mapTo(a.lat, a.lon, 15, 0);
      else cardFly = a.id;
    } else openArch(START_CARD, true);
  }
}

/* Меню профиля (разметка общая для всех страниц, см. site-ui.js): строка
 * «вошли / без входа», ссылка входа, «Мои места» открывает окно мест здесь
 * же. Переход с других страниц — app.html#places. */
function initMenu() {
  const logged = !!profileToken();
  $("#menu-status").dataset.i18n = logged ? "profile_in" : "profile_device";
  $("#menu-status").textContent = tr($("#menu-status").dataset.i18n);
  $("#menu-login-foot").hidden = logged;
  if ($("#tg-login")) $("#tg-login").hidden = logged;   // вошёл — кнопка в шапке не нужна
  $("#menu-places").onclick = () => { setProfileOpen(false); setPlacesOpen(true); };
  if (START_HASH === "#places") {
    setPlacesOpen(true);
  } else if (START_HASH === "#want") {
    $("#want-toggle").click();
    $("#want").scrollIntoView({ block: "center" });
  }
}

// ── Фильтры ─────────────────────────────────────────────────────────────────
/* Кнопки чипов в реестре: URL умеет их не только читать, но и включать.
 * Ключ — имя набора в state (rooms/market/seller/cond). */
const chipBtns = {};

function chip(host, label, value, set, name) {
  (chipBtns[name] ||= {})[value] = null;
  const b = document.createElement("button");
  b.type = "button";
  b.className = "chip ds-chip";
  chipBtns[name][value] = b;
  b.textContent = label;
  b.setAttribute("aria-pressed", "false");
  b.onclick = () => {
    const on = b.getAttribute("aria-pressed") === "true";
    b.setAttribute("aria-pressed", String(!on));
    on ? set.delete(value) : set.add(value);
    apply();
  };
  host.appendChild(b);
}

/* Плейсхолдеры границ (год/цена/площадь) — берём из meta.ranges, а не хардкодим,
 * иначе плейсхолдер врал бы про диапазон при первом же изменении данных.
 * Вызывается и из buildFilters(), и из applyLang(): общий цикл [data-i18n-ph]
 * в applyLang() иначе стирал бы число обратно на голое «от»/«od» при смене языка. */
/* Плейсхолдер — голое число, без «от»/«до»: то теперь пишут ВИДИМЫЕ подписи
 * рядом с полем (см. разметку панели в app.html), а вторая копия того же
 * слова внутри поля читалась бы как дубль. */
function labelRangePlaceholders() {
  const set = (id, txt) => { const el = $(id); if (el) el.placeholder = txt; };
  const [ymin, ymax] = state.meta.ranges.year;
  set("#f-ymin", `${ymin}`);
  set("#f-ymax", `${ymax}`);
  const [pmin, pmax] = state.meta.ranges.price;
  set("#f-pmin", `${Math.round(pmin / 1000)}`);
  set("#f-pmax", `${Math.round(pmax / 1000)}`);
  const [amin] = state.meta.ranges.area;
  set("#f-amin", `${Math.round(amin)}`);
  // «до» — «любая»: максимум по базе ломает одно кривое объявление (7542 м²)
  set("#f-amax", tr("any"));
  set("#f-smin", "0");
  set("#f-smax", "100");
}

/* Пары «от/до» в полосе фильтров: <label> связан только с ПЕРВЫМ input'ом,
 * у второго подпись — placeholder, который для скринридера исчезает при вводе.
 * aria-label собираем из уже существующих переводов (название поля + from/to),
 * новых ключей в словаре заводить не пришлось. */
const PAIR_LABELS = [
  ["#f-pmin", "f_price", "from"], ["#f-pmax", "f_price", "to"],
  ["#f-amin", "f_area", "from"], ["#f-amax", "f_area", "to"],
  ["#f-smin", "f_score", "from"], ["#f-smax", "f_score", "to"],
  ["#f-ymin", "f_year", "from"], ["#f-ymax", "f_year", "to"],
];
function labelPairedInputs() {
  PAIR_LABELS.forEach(([id, fieldKey, dirKey]) => {
    const el = $(id);
    if (el) el.setAttribute("aria-label", `${tr(fieldKey)} ${tr(dirKey)}`);
  });
}

// Чипы комнат (скрапер берёт от config.ROOMS_MIN).
const ROOM_CHIPS = ["2", "3", "4", "5+"];

function buildFilters() {
  ROOM_CHIPS.forEach((r) => chip($("#f-rooms"), r, r === "5+" ? "5" : r, state.rooms, "rooms"));
  Object.entries(LABEL.mt).forEach(([k, v]) => chip($("#f-market"), v, k, state.market, "market"));
  Object.entries(LABEL.ut).forEach(([k, v]) => chip($("#f-seller"), v, k, state.seller, "seller"));
  Object.entries(LABEL.cs).forEach(([k, v]) => chip($("#f-cond"), v, k, state.cond, "cond"));

  buildDistrictFilters();
  buildAxisFilters();

  /* «Дорога, мин» есть только в личной сборке: в публичной изохрон нет, и
   * фильтр по ним отсеял бы всё в ноль. Прячем поле целиком (подпись + ввод),
   * а не оставляем мёртвым. */
  if (!hasCommute()) {
    const f = $("#f-tmax");
    f.value = "";
    f.disabled = true;
    $("#commute-field")?.setAttribute("hidden", "");
  }

  labelRangePlaceholders();
  labelPairedInputs();

  // Дебаунс: см. debounce() выше — без него один введённый символ гоняет
  // полную перерисовку списка и карты и может засыпать history.replaceState
  ["#f-pmin", "#f-pmax", "#f-amin", "#f-amax", "#f-smin", "#f-tmax",
   "#f-ymin", "#f-ymax", "#f-smax"].forEach((id) => {
    $(id).oninput = debouncedApply;
  });
  $("#sort").onchange = (e) => { state.sort = e.target.value; saveSort(); fitSort(); apply(); };
  initSortMenu();
  $("#reset").onclick = resetAll;
  $("#panel-reset").onclick = resetAll;
  // Название сайта — обычная ссылка на homepage.html, как на остальных страницах; сброс
  // фильтров — отдельной кнопкой «Сбросить всё» (#reset/#panel-reset).
  $("#menu-fav").onclick = () => {
    // Живой счётчик (_liveCount): иначе кнопка включила бы «только избранное» ради пустого
    // списка (всё избранное снято с продажи). Пусто — закрыть меню и сказать.
    if (!_liveCount(state.favorites, favKey) && !state.onlyFav) { setProfileOpen(false); toast(tr("fav_empty_toast")); return; }
    state.onlyFav = !state.onlyFav;
    if (state.onlyFav) state.showHidden = false;     // «Избранное» и «Скрытые» — разные виды
    setProfileOpen(false);
    apply(false);   // не прыгать наверх — юзер переключает вид, не меняет критерии поиска
  };
  $("#count-hidden").onclick = () => $("#menu-hidden").onclick();
  $("#count-fav").onclick = () => $("#menu-fav").onclick();
  $("#menu-hidden").onclick = () => {
    if (!_liveCount(state.hidden, hideKey) && !state.showHidden) { setProfileOpen(false); toast(tr("hid_empty_toast")); return; }
    state.showHidden = !state.showHidden;
    if (state.showHidden) state.onlyFav = false;
    setProfileOpen(false);
    apply(false);   // тот же приём, что и «Избранное» выше
  };
  $("#theme").onclick = () => {
    const next = currentTheme() === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("wf_theme", next); } catch {}
    refreshThemeBtn();
    applyMapTheme(next);
  };
  refreshThemeBtn();
  $("#sheet-close").onclick = closeSheet;

  /* Сортировка живёт в строке над списком (.list-head) на любой ширине. */

  layoutFilters();
  window.addEventListener("resize", debounce(layoutFilters, 100));   // не на каждый пиксель (рой 11.12.2026)

  /* Телефон: список и карта — ВКЛАДКИ, а не две полосы одного экрана.
   * Делить 6-дюймовый экран между ними бессмысленно: обе половины неудобны.
   * На широком экране вкладки скрыты (CSS), там работает разделитель. */
  const showTab = (which) => {
    document.body.classList.toggle("tab-map", which === "map");
    $("#tab-list").setAttribute("aria-selected", String(which !== "map"));
    $("#tab-map").setAttribute("aria-selected", String(which === "map"));
    // Карта мерит контейнер при инициализации; пока она была скрыта,
    // её размер равен нулю — без пересчёта останется пустой
    if (which === "map") setTimeout(() => {
      map?.resize();
      if (sheetCardId) placeKey = placeSig();      // карту открыли из карточки («Что рядом») — она на объекте
      else placeFit();
    }, 0);
    else {
      rowMeasuredNormal = 0; rowMeasuredGap = 0;
      paintWindow();
      // Докручиваем отложенную с прошлого раза цель (см. scrollListTo) —
      // список только что снова стал видим, clientHeight настоящий.
      if (pendingScrollId != null) {
        const id = pendingScrollId;
        pendingScrollId = null;
        scrollListTo(id);
        paintWindow();
      }
    }
  };
  $("#tab-list").onclick = () => {
    // объект «Что рядом» показан на карте, а карточка спрятана за ней: ушли в «Список» —
    // карточку закрываем вместе с кнопкой «‹ К квартире» (сама кнопка прячется раньше)
    const back = $("#near-back");
    if (back && !back.hidden) { back.hidden = true; closeSheet(); }
    showTab("list");
  };
  $("#tab-map").onclick = () => showTab("map");
  // Стрелки влево/вправо переключают вкладки — стандартная клавиатурная
  // навигация для role="tablist" (WAI-ARIA Authoring Practices)
  $("#tabs")?.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const tabs = [...document.querySelectorAll("#tabs .tab")];
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    e.preventDefault();
    const next = tabs[(idx + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    next.focus();
    next.click();
  });

  $("#flt-done").onclick = () => {
    document.body.classList.remove("flt-open");
    refreshFilterBtn();
    setTimeout(measureChrome, 0);
  };

  $("#flt-toggle").onclick = () => {
    document.body.classList.toggle("flt-open");
    refreshFilterBtn();
    setTimeout(measureChrome, 210);   // полоса появилась/исчезла — верх шторки другой
  };

  $("#collapse").onclick = () => setCollapsed(!state.collapsed);
  // Выбор прошлого визита: свернул список — он и остался свёрнутым. Только на ширине, где
  // есть кнопка разворота: на телефоне #collapse скрыт, и свёрнутый список запер бы интерфейс.
  try {
    if (localStorage.getItem("wf_collapsed") === "1" && window.innerWidth > 700) setCollapsed(true);
  } catch {}

  $("#lang").onclick = () => setLang(LANG === "ru" ? "pl" : "ru");

  initFilterPopovers();
  applyLang();
}

/* ── Поповеры компактной строки, полная панель, меню профиля ────────────────
 * Один открыт — остальные закрыты (как соседние всплывающие панели в проекте,
 * см. LayersPanel в initMap: тот же приём — stopPropagation внутри панели,
 * закрытие по клику снаружи документа). Клик ВНУТРИ любой из них не должен
 * доходить до document, иначе она гасла бы сама на каждом чипе/чекбоксе. */
function closeAllFilterUI() {
  ["price", "rooms", "district", "work"].forEach((k) => {
    $(`#pop-${k}-box`).hidden = true;
    $(`#pill-${k}`).setAttribute("aria-expanded", "false");
  });
  setPanelOpen(false);
  setProfileOpen(false);
  setSortOpen(false);
}

function togglePop(key) {
  const box = $(`#pop-${key}-box`);
  const willOpen = box.hidden;
  closeAllFilterUI();
  if (!willOpen) return;
  box.hidden = false;
  $(`#pill-${key}`).setAttribute("aria-expanded", "true");
  if (key === "district") moveDistrictHome(box);
}

function setPanelOpen(on) {
  const panel = $("#flt-panel"), btn = $("#btn-more"), ov = $("#flt-overlay");
  panel.hidden = !on;
  btn.setAttribute("aria-expanded", String(on));
  const wide = window.innerWidth > 700;
  if (on && wide) {
    // Окно — под кнопкой «Ещё фильтры», не шире экрана (как на макете)
    const host = $("#filters").getBoundingClientRect();
    const b = btn.getBoundingClientRect();
    const w = Math.min(460, host.width - 32);
    panel.style.left = `${Math.max(16, Math.min(b.left - host.left, host.width - w - 16))}px`;
    panel.style.top = `${b.bottom - host.top + 6}px`;
    // затемнение — всё, что ниже полосы фильтров
    ov.style.top = `${host.bottom}px`;
  } else {
    panel.style.left = panel.style.top = "";
  }
  ov.hidden = !(on && wide);
  if (on && !wide) moveDistrictHome($("#fgrp-loc"));
}

function togglePanel() {
  const willOpen = $("#flt-panel").hidden;
  closeAllFilterUI();
  if (willOpen) setPanelOpen(true);
}

function setProfileOpen(on) {
  $("#profile-menu").hidden = !on;
  $("#profile-btn").setAttribute("aria-expanded", String(on));
}

function toggleProfile() {
  const willOpen = $("#profile-menu").hidden;
  closeAllFilterUI();
  if (willOpen) setProfileOpen(true);
}

function initFilterPopovers() {
  ["price", "rooms", "district", "work"].forEach((k) => {
    $(`#pill-${k}`).onclick = (e) => { e.stopPropagation(); togglePop(k); };
    $(`#pop-${k}-box`).addEventListener("click", (e) => e.stopPropagation());
  });
  $("#btn-more").onclick = (e) => { e.stopPropagation(); togglePanel(); };
  $("#panel-close").onclick = () => {
    if (window.innerWidth <= 700) $("#flt-done").click();
    else setPanelOpen(false);
  };
  // «Работа»: ползунок пишет в прежнее скрытое #f-tmax (его читает фильтр)
  $("#work-range").oninput = (e) => {
    $("#f-tmax").value = e.target.value;
    $("#work-range-val").textContent = `${e.target.value} ${tr("min")}`;
    debouncedApply();
  };
  $("#work-off").onclick = () => { $("#f-tmax").value = ""; apply(); closeAllFilterUI(); };
  $("#work-done").onclick = () => {
    if (hasCommute() && $("#f-tmax").value === "") { $("#f-tmax").value = $("#work-range").value; apply(); }
    closeAllFilterUI();
  };
  $("#flt-panel").addEventListener("click", (e) => e.stopPropagation());
  // Чипы активных фильтров лежат СНАРУЖИ поповеров/панели (это отдельная строка
  // под компактной строкой), но крестик на них не должен гасить открытую
  // «Ещё фильтры» как случайный клик по пустому месту.
  $("#flt-chips").addEventListener("click", (e) => e.stopPropagation());
  $("#panel-apply").onclick = () => {
    // На телефоне «полная панель» — вся шторка фильтров: «Показать N квартир» закрывает её
    if (window.innerWidth <= 700) $("#flt-done").click();
    else setPanelOpen(false);
  };
  $("#profile-btn").onclick = (e) => { e.stopPropagation(); toggleProfile(); };
  $("#profile-menu").addEventListener("click", (e) => e.stopPropagation());
  addMenuNav();
  // Клик где угодно ещё (карта, список, шапка) закрывает всё открытое —
  // клики ВНУТРИ панелей сюда не доходят благодаря stopPropagation выше.
  document.addEventListener("click", closeAllFilterUI);
}

/* Единственные поля, которые физически существуют в двух местах разметки
 * (поповер пилюли ⇄ секция полной панели): переносим DOM-узел, а не
 * пересоздаём — второй копии тех же #f-district чекбоксов не заводим,
 * иначе состояние (какая галочка отмечена) разъехалось бы между копиями. */
function moveDistrictHome(container) {
  const node = $("#qf-district");
  if (node && node.parentElement !== container) container.appendChild(node);
}

/* Цена и Комнаты — поля есть ТОЛЬКО в поповерах пилюль на широком экране;
 * на телефоне поповеров нет вовсе, и те же узлы возвращаются в секцию
 * «Быстрые» полной панели (она на телефоне всегда развёрнута, см. app.css). */
function moveQuickFields() {
  const narrow = window.innerWidth <= 700;
  const priceHome = narrow ? $("#fgrp-quick") : $("#pop-price-box");
  const roomsHome = narrow ? $("#fgrp-quick") : $("#pop-rooms-box");
  const qp = $("#qf-price"), qr = $("#qf-rooms");
  if (qp && qp.parentElement !== priceHome) priceHome.appendChild(qp);
  if (qr && qr.parentElement !== roomsHome) roomsHome.appendChild(qr);
  const workHome = narrow ? $("#fgrp-loc") : $("#pop-work-box");
  const qc = $("#qf-commute");
  if (qc && qc.parentElement !== workHome) workHome.appendChild(qc);
  // Район на телефоне переносится не по клику (поповеров нет), а сразу домой
  if (narrow) moveDistrictHome($("#fgrp-loc"));
}

function layoutFilters() {
  moveQuickFields();
}

/* ── Значения на пилюлях компактной строки ───────────────────────────────── */
const roomLabel = (v) => (v === "5" ? "5+" : v);

/* Комнаты на пилюле коротко: 4 и 5+ → «4+», 2 и 3 → «2–3», вразнобой — через запятую */
function roomsShort(sel) {
  const v = [...new Set(sel.map(Number))].sort((a, b) => a - b);
  if (!v.length) return "";
  const run = v.every((x, i) => !i || x === v[i - 1] + 1);
  if (v.length > 1 && run && v[v.length - 1] === 5) return `${v[0]}+`;
  if (v.length > 2 && run) return `${v[0]}–${v[v.length - 1]}`;
  if (v.length === 2 && run) return `${v[0]}–${roomLabel(String(v[1]))}`;
  return v.map((x) => roomLabel(String(x))).join(", ");
}

function refreshPillLabels() {
  const pmin = $("#f-pmin").value, pmax = $("#f-pmax").value;
  const priceVal = pmin && pmax ? `${pmin}–${pmax} ${tr("k_u")}`
    : pmin ? `≥ ${pmin} ${tr("k_u")}` : pmax ? `≤ ${pmax} ${tr("k_u")}` : "";
  $("#pill-price-val").textContent = priceVal;
  $("#pill-price").setAttribute("aria-pressed", String(!!priceVal));

  const roomsVal = roomsShort([...state.rooms]);
  $("#pill-rooms-val").textContent = roomsVal;
  $("#pill-rooms").setAttribute("aria-pressed", String(!!roomsVal));

  const districts = placeLabels();
  // один район — название, несколько — только число
  const distVal = districts.length ? (districts.length === 1 ? districts[0] : String(districts.length)) : "";
  $("#pill-district-val").textContent = distVal;
  $("#pill-district").setAttribute("aria-pressed", String(!!distVal));
  // телефон: та же подпись на свёрнутом списке — до двух районов названиями, дальше числом
  $("#dist-fold-val").textContent = !districts.length ? tr("f_dist_all")
    : districts.length <= 2 ? districts.map(distName).join(", ") : tr("ntf_districts")(districts.length);

  const pillName = $("#pill-work > span");
  if (pillName) pillName.textContent = state.places[0]?.name || tr("f_work");
  const tmax = val("#f-tmax");
  const workOn = tmax != null && hasCommute();
  $("#pill-work-val").textContent = workOn ? `≤ ${tmax} ${tr("min")}` : "";
  $("#pill-work").setAttribute("aria-pressed", String(workOn));
  syncAxisSliders();
}

/* ── Активные фильтры — чипами под компактной строкой ────────────────────────
 * Цена/Комнаты/Район сюда НЕ попадают — они и так видны значением на своих
 * пилюлях (refreshPillLabels выше). Здесь — всё остальное: и то, что считает
 * бейдж «Ещё фильтры N» (extraCount), и «рядом с остановкой» — тот не входит
 * в полную панель, но тоже сужает выдачу, поэтому тоже чип, просто без счёта в N. */
/* «Площадь 55–90 м²» / «Площадь ≥ 55 м²» / «≤ 90 м²»; ничего не задано — null.
 * Общая для чипов над списком и сводки поиска в окне «Уведомлять». */
function rangeText(label, min, max, unit) {
  if (min == null && max == null) return null;
  const u = unit ? ` ${unit}` : "";
  return min != null && max != null ? `${label} ${min}–${max}${u}`
    : min != null ? `${label} ≥ ${min}${u}` : `${label} ≤ ${max}${u}`;
}

function buildActiveChips() {
  const host = $("#flt-chips");
  const items = [];

  const addRange = (idMin, idMax, label, unit) => {
    const text = rangeText(label, val(idMin), val(idMax), unit);
    if (text) items.push({ text, remove: () => { $(idMin).value = ""; $(idMax).value = ""; apply(); } });
  };
  addRange("#f-amin", "#f-amax", tr("f_area2"), tr("m2"));
  addRange("#f-ymin", "#f-ymax", tr("f_year2"), "");
  addRange("#f-smin", "#f-smax", tr("f_score"), "");

  axIds().forEach((id, i) => {
    const v = val(id);
    if (v == null) return;
    items.push({ text: `${axisName(i)} ≥ ${v}`, remove: () => { $(id).value = ""; apply(); } });
  });

  // «до работы ≤ N мин» — не чип: значение видно на своей кнопке «Работа»

  [["market", LABEL.mt], ["seller", LABEL.ut], ["cond", LABEL.cs]].forEach(([name, labels]) => {
    [...state[name]].forEach((v) => {
      items.push({
        text: labels[v] || v,
        remove: () => {
          state[name].delete(v);
          chipBtns[name]?.[v]?.setAttribute("aria-pressed", "false");
          apply();
        },
      });
    });
  });

  const extraCount = items.length;

  if (state.near) {
    items.push({
      text: `📍 ${state.near.name} · ${state.near.r} ${tr("m_u")}`,
      remove: () => linesClearAll(),
    });
  }

  host.innerHTML = "";
  host.hidden = items.length === 0;
  items.forEach((it) => {
    const chip = document.createElement("span");
    chip.className = "achip";
    const label = document.createElement("span");
    label.textContent = it.text;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.setAttribute("aria-label", tr("chip_remove")(it.text));
    btn.textContent = "✕";
    btn.onclick = it.remove;
    chip.appendChild(label);
    chip.appendChild(btn);
    host.appendChild(chip);
  });

  const badge = $("#more-badge");
  badge.hidden = extraCount === 0;
  badge.textContent = String(extraCount);
  $("#btn-more").setAttribute("aria-pressed", String(extraCount > 0));
}

/* ── Переключение языка ──────────────────────────────────────────────────────
 * Перерисовываем всё, что уже отрендерено: статическую разметку по data-i18n,
 * чипы, контрол слоёв и список. Старая карта переводила готовый HTML регулярками
 * (plTx) — отсюда росли баги с чекбоксами Leaflet, которые ловились неделю.
 * Здесь текста в разметке нет вообще: есть ключ, есть словарь. */
function setLang(l) {
  LANG = l;
  try { localStorage.setItem("wf_lang", l); } catch {}
  // lang= в адресе: ссылка должна открыться на том же языке
  const q = new URLSearchParams(location.search);
  q.set("lang", l);
  history.replaceState(null, "", `?${q}`);
  applyLang();
  apply();                 // список, счётчик и маркеры — с новыми подписями
  redrawSheet();
}

/* Открытая карточка или сравнение — на новом языке (B-1674): прокрутка и набранная заметка остаются */
let redrawing = false;       // раскрытая «Моя заметка» ставит курсор и прокручивает к себе — при перерисовке не надо
function redrawSheet() {
  const sheet = $("#sheet"), a = state.activeId && findApt(state.activeId);
  const pair = $("#cmp-close") ? cmpPair : null;
  if (!sheet || sheet.hidden || !(a || pair)) return;
  const y = sheet.scrollTop, note = $("#note-input")?.value, open = [...sheet.querySelectorAll("details")].map((d) => d.open);
  redrawing = true;
  if (pair) openCompare(...pair); else openSheet(a);
  const now = [...sheet.querySelectorAll("details")];
  if (now.length === open.length) now.forEach((d, i) => { if (d.open !== open[i]) d.open = open[i]; });
  if (note != null && $("#note-input")) $("#note-input").value = note;
  $("#lang").focus();
  sheet.scrollTop = y;
  setTimeout(() => { redrawing = false; }, 300);
}

/* Подписи разметки — из словаря; данных не требует: зовётся и до их загрузки, иначе польская страница секунды стоит
 * на русском, а при сбое остаётся такой (B-1677) */
function applyStatic() {
  document.documentElement.lang = LANG;
  $("#lang").textContent = LANG === "ru" ? "PL" : "RU";
  if (!state.all.length && $("#count")) $("#count").textContent = tr("loading");
  if (!state.all.length) setTimeout(fitSort, 0);        // «Цена ↑» — подпись выбранной сортировки, а не разметка
  if ($("#collapse")) $("#collapse").title = tr("collapse_t");
  document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = tr(el.dataset.i18n); });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => { el.title = tr(el.dataset.i18nTitle); });
  document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = tr(el.dataset.i18nPh); });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => { el.setAttribute("aria-label", tr(el.dataset.i18nAria)); });
}

function applyLang() {
  buildWant();   // подписи чипов «Важно для меня» — из словаря
  refreshWorkUI(); renderPlaces();
  applyStatic();

  refreshCollapseBtn();
  refreshFilterBtn();
  refreshThemeBtn();
  setTimeout(measureChrome, 0);   // подписи сменились — полоса могла перенестись
  if (state.meta) {
    const keep = axIds().map((id) => $(id)?.value ?? "");
    buildAxisFilters();
    axIds().forEach((id, i) => { if ($(id)) $(id).value = keep[i]; });
    // ПОСЛЕ общего цикла [data-i18n-ph] выше — иначе он стирает число обратно на голое «от»
    labelRangePlaceholders();
    labelPairedInputs();
  }
  rowMeasuredNormal = 0; rowMeasuredGap = 0;    // подписи другого языка могут менять переносы и высоту
  rebuildChips();
  hiddenTagRefresh();
  favTagRefresh();
  fitSort();                                    // подпись выбранной сортировки на другом языке другой длины
  if (map) rebuildLayerControl();
  // «Что рядом на карте»: подписи точек, легенда, прицел и «‹ К квартире» — на новом языке
  const home = document.querySelector(".near-home button");
  if (home) { home.title = tr("near_home"); home.setAttribute("aria-label", tr("near_home")); }
  const back = $("#near-back"); if (back) back.textContent = tr("near_back");
  nearObjsPaint(false);
}

/* Чипы пересобираем целиком: подписи меняются, а выбранные значения должны
 * пережить смену языка — они лежат в state, не в кнопках. */
function rebuildChips() {
  [["#f-rooms", "rooms"], ["#f-market", "market"],
   ["#f-seller", "seller"], ["#f-cond", "cond"]].forEach(([host, name]) => {
    $(host).innerHTML = "";
    delete chipBtns[name];
  });
  ROOM_CHIPS.forEach((r) => chip($("#f-rooms"), r, r === "5+" ? "5" : r, state.rooms, "rooms"));
  Object.entries(LABEL.mt).forEach(([k, v]) => chip($("#f-market"), v, k, state.market, "market"));
  Object.entries(LABEL.ut).forEach(([k, v]) => chip($("#f-seller"), v, k, state.seller, "seller"));
  Object.entries(LABEL.cs).forEach(([k, v]) => chip($("#f-cond"), v, k, state.cond, "cond"));
  // вернуть нажатое состояние из state
  Object.entries(chipBtns).forEach(([name, btns]) =>
    Object.entries(btns).forEach(([v, b]) =>
      b.setAttribute("aria-pressed", String(state[name].has(v)))));
}

/* Сортировка: «таблетка» с подписью выбранного и список в окне; <select id="sort"> скрыт и
 * хранит значение — остальной код читает его. */
function fitSort() {
  const sel = $("#sort"), lbl = $("#sort-lbl");
  if (!sel || !lbl) return;
  const opt = sel.options[sel.selectedIndex];
  if (!opt) return;
  const t = opt.textContent.trim();
  lbl.textContent = t.charAt(0).toUpperCase() + t.slice(1);
  $("#sort-btn")?.setAttribute("aria-label", `${tr("sort")}: ${t}`);
}
function setSortOpen(on) {
  const box = $("#sort-box"), btn = $("#sort-btn");
  if (!box || !btn) return;
  if (on) {
    const sel = $("#sort");
    box.innerHTML = [...sel.options].filter((o) => !o.hidden).map((o) => `<button type="button" role="option" class="sort-opt" data-v="${esc(o.value)}"
      aria-selected="${o.value === sel.value}">${esc(o.textContent.trim())}</button>`).join("");
  }
  box.hidden = !on;
  btn.setAttribute("aria-expanded", String(on));
  if (on) box.querySelector('[aria-selected="true"]')?.focus();
}
function initSortMenu() {
  const btn = $("#sort-btn"), box = $("#sort-box");
  if (!btn || !box) return;
  btn.onclick = (e) => { e.stopPropagation(); const willOpen = box.hidden; closeAllFilterUI(); setSortOpen(willOpen); };
  box.addEventListener("click", (e) => {
    const o = e.target.closest(".sort-opt");
    if (!o) return;
    e.stopPropagation();
    const sel = $("#sort");
    sel.value = o.dataset.v;
    sel.dispatchEvent(new Event("change"));
    setSortOpen(false);
    btn.focus();
  });
  document.addEventListener("click", (e) => { if (!box.hidden && !e.target.closest(".sort-pop")) setSortOpen(false); });
}

/* Подписи слоёв запечены в панели, поэтому на смену языка её собираем заново.
 * Включённые слои помнятся по ключу в layerOn — см. панель слоёв. */
function rebuildLayerControl() {
  buildLayerControl();
}

/* Свернуть список — карта на всю ширину. Карта считает размер контейнера при инициализации:
 * без resize() половина карты осталась бы серой. Ждём конца перехода, иначе замер попадёт на
 * середину анимации. */
let aroundOn = false;      // список убран кнопкой «На карте» (aroundOnMap)
function setCollapsed(on, keep = true) {     // keep — запомнить выбор до следующего захода
  state.collapsed = on;
  if (!on) { aroundOn = false; $("#around-btn")?.setAttribute("aria-pressed", "false"); }
  document.body.classList.add("animating");
  document.body.classList.toggle("collapsed", on);
  setTimeout(() => document.body.classList.remove("animating"), 260);
  refreshCollapseBtn();
  if (keep) try { localStorage.setItem("wf_collapsed", on ? "1" : "0"); } catch {}
  setTimeout(() => {
    map?.resize();
    if (!on) { rowMeasuredNormal = 0; rowMeasuredGap = 0; paintWindow(); }   // ширина другая → перенос строк другой
  }, 210);
}

/* Подпись кнопки зависит и от состояния, и от языка, поэтому её нельзя
 * помечать статическим data-i18n-title: applyLang перетирала бы «развернуть»
 * на «свернуть» при каждой смене языка. Обновляем из одного места. */
/* На телефоне полоса фильтров переносилась в 5-6 рядов и съедала весь экран.
 * Прячем её за кнопкой; на широком экране кнопка не показывается вовсе (CSS). */
function refreshFilterBtn() {
  const b = $("#flt-toggle");
  if (!b) return;
  // Только слово. Ни счётчика, ни подсветки: «Фильтры · 15» распирало шапку,
  // а заливка спорила с вкладками, где она означает «раздел открыт».
  b.textContent = tr("flt");
  b.setAttribute("aria-expanded", String(document.body.classList.contains("flt-open")));
}

function refreshCollapseBtn() {
  const b = $("#collapse");
  if (!b) return;
  b.setAttribute("aria-pressed", String(state.collapsed));
  b.textContent = state.collapsed ? "▣" : "◧";
  b.title = tr(state.collapsed ? "expand_t" : "collapse_t");
  b.setAttribute("aria-label", b.title);
}

/* Тема, которая реально видна на экране: явный выбор (атрибут) важнее системного.
 * Без этого первый клик по кнопке при тёмной ОС не давал эффекта — код считал
 * «сейчас светлая» (атрибута нет), хотя страница уже была тёмной через
 * prefers-color-scheme, и ставил data-theme="dark" поверх уже тёмной темы. */
function currentTheme() {
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark" || attr === "light") return attr;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function refreshThemeBtn() {
  const b = $("#theme");
  if (!b) return;
  b.setAttribute("aria-pressed", String(currentTheme() === "dark"));
}

/* Пять порогов по осям рейтинга. Поля строим в JS, а не в разметке: подписи
 * приходят из meta.i18n (общий словарь с ботом) и меняются вместе с языком. */
function buildAxisFilters() {
  const box = $("#f-axes").querySelector(".axf-box");
  box.innerHTML = "";

  // Ползунок — видимый, а читает фильтрация прежнее скрытое поле #f-axN:
  // 0 на ползунке = пустое поле = ось не ограничена (иначе «≥ 0» висел бы
  // чипом и в ссылке). Обратно (сброс, ?ax= из ссылки) — syncAxisSliders().
  (state.meta.axes || []).forEach((_, i) => {
    const row = document.createElement("label");
    row.className = "ds-range-row";

    const name = document.createElement("span");
    name.textContent = axisName(i);

    const range = document.createElement("input");
    range.type = "range";
    range.className = "ds-range";
    range.id = `f-axr${i}`;
    range.min = "0"; range.max = "100"; range.step = "5"; range.value = "0";
    range.setAttribute("aria-label", axisName(i));

    const shown = document.createElement("span");
    shown.id = `f-axv${i}`;

    const inp = document.createElement("input");
    inp.type = "number";
    inp.id = `f-ax${i}`;
    inp.hidden = true;

    range.oninput = () => {
      inp.value = range.value === "0" ? "" : range.value;
      shown.textContent = axisShown(range.value);
      debouncedApply();
    };
    row.append(name, range, shown, inp);
    box.appendChild(row);
  });
  syncAxisSliders();
}

const axisShown = (v) => (String(v) === "0" || v === "" ? "—" : `${tr("from")} ${v}`);

/* Скрытые поля → ползунки: после сброса, чтения ссылки, смены языка */
function syncAxisSliders() {
  (state.meta?.axes || []).forEach((_, i) => {
    const inp = $(`#f-ax${i}`), range = $(`#f-axr${i}`), shown = $(`#f-axv${i}`);
    if (!inp || !range) return;
    range.value = inp.value === "" ? "0" : inp.value;
    shown.textContent = axisShown(inp.value);
  });
  const t = $("#f-tmax"), wr = $("#work-range");
  if (t && wr) {
    if (t.value !== "") wr.value = t.value;
    $("#work-range-val").textContent = `${wr.value} ${tr("min")}`;
  }
}

const axIds = () => (state.meta.axes || []).map((_, i) => `#f-ax${i}`);

/* Район: чекбоксы вместо <select multiple> (множественный выбор в нативном select без
 * Ctrl/Cmd почти никто не понимает). Названия районов не переводятся (топонимы) — список
 * строится один раз. */
function buildDistrictFilters() {
  initAreasToggle();
  const box = $("#f-district");
  box.innerHTML = "";
  const fold = $("#dist-fold");
  fold.onclick = () => fold.setAttribute("aria-expanded", String(fold.getAttribute("aria-expanded") !== "true"));
  const subsOf = state.meta.subdistricts || {};
  (state.meta.districts || []).forEach((d) => {
    const subs = subsOf[d] || [];
    const row = document.createElement("div");
    row.className = "dist-row";
    const label = document.createElement("label");
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.value = d;
    const span = document.createElement("span");
    span.textContent = d;
    label.append(cb, span);
    row.appendChild(label);
    const kids = document.createElement("div");
    kids.className = "dist-subs";
    const subCbs = [];
    // Микрорайоны: галочка района = весь район; галочки микрорайонов сужают выбор, район тогда
    // «частично». Все микрорайоны = снова весь район.
    const sync = () => {
      const part = subs.some(([sd]) => state.subs.has(`${d}:${sd}`));
      cb.checked = state.districts.has(d);
      cb.indeterminate = !cb.checked && part;
      subCbs.forEach((s) => { s.checked = cb.checked || state.subs.has(`${d}:${s.value}`); });
      if (part && tog) { row.classList.add("open"); tog.innerHTML = CHEV(false); }
    };
    let tog = null;
    cb.onchange = () => {
      subs.forEach(([sd]) => state.subs.delete(`${d}:${sd}`));
      cb.checked ? state.districts.add(d) : state.districts.delete(d);
      sync(); apply();
    };
    if (subs.length) {
      tog = document.createElement("button");
      tog.type = "button";
      tog.className = "dist-tog";
      tog.setAttribute("aria-label", tr("f_subdistricts"));
      tog.innerHTML = CHEV(true);
      tog.onclick = (e) => {
        e.preventDefault();
        row.classList.toggle("open");
        tog.innerHTML = CHEV(!row.classList.contains("open"));
      };
      row.appendChild(tog);
      subs.forEach(([sd, n]) => {
        const l2 = document.createElement("label");
        if (!n) l2.className = "dist-few";   // сейчас квартир нет
        const c2 = document.createElement("input");
        c2.type = "checkbox";
        c2.value = sd;
        c2.onchange = () => {
          const key = `${d}:${sd}`;
          if (state.districts.has(d)) {        // весь район → все, кроме этого
            state.districts.delete(d);
            subs.forEach(([o]) => { if (o !== sd) state.subs.add(`${d}:${o}`); });
          } else if (c2.checked) state.subs.add(key);
          else state.subs.delete(key);
          if (subs.every(([o]) => state.subs.has(`${d}:${o}`))) {
            subs.forEach(([o]) => state.subs.delete(`${d}:${o}`));
            state.districts.add(d);
          }
          sync(); apply();
        };
        const s2 = document.createElement("span");
        s2.textContent = sd;
        const k = document.createElement("small");
        k.textContent = n;
        l2.append(c2, s2, k);
        kids.appendChild(l2);
        subCbs.push(c2);
      });
      row.appendChild(kids);
    }
    row._sync = sync;
    sync();
    box.appendChild(row);
  });
}

/* Выбор района из ссылки/сброса → перерисовать галочки дерева */
function syncDistrictBoxes() {
  $("#f-district").querySelectorAll(".dist-row").forEach((r) => r._sync && r._sync());
}

/* Подписи выбранного: районы целиком и микрорайоны */
function placeLabels() {
  return [...state.districts, ...[...state.subs].map((k) => k.split(":")[1])];
}

const val = (id) => { const v = $(id).value; return v === "" ? null : +v; };

/* Есть ли вообще данные о времени в пути. В публичной сборке их нет (адрес не
 * выгружается), и фильтр по ним обнулил бы выдачу — в том числе по ссылке с
 * ?commute=30, где поле спрятано и человек не понял бы, почему пусто. */
const hasCommute = () =>
  !!state.layers?.tt && Object.keys(state.layers.tt).length > 0;

/* ── Синхронизация фильтров с URL ────────────────────────────────────────────
 * Имена параметров — контракт со старой картой и ботом (_filter_to_query
 * в 4.bot/notifier.py). Менять их нельзя: по этим ссылкам ходят подписчики.
 * Осторожно с асимметрией — она историческая, но живая:
 *   price     = МАКСИМУМ цены, в ТЫСЯЧАХ;  price_min — минимум, тоже в тысячах
 *   area      = МИНИМУМ площади;           area_max  — максимум
 *   score/year = МИНИМУМ;                  score_max/year_max — максимум
 * commute — наш новый параметр, в старой карте его нет. */
const URL_NUM_BASE = [
  ["price_min", "#f-pmin"], ["price",     "#f-pmax"],
  ["area",      "#f-amin"], ["area_max",  "#f-amax"],
  ["score",     "#f-smin"], ["score_max", "#f-smax"],
  ["year",      "#f-ymin"], ["year_max",  "#f-ymax"],
  ["commute",   "#f-tmax"],
];
/* ax0..axN — позиционные, как ax_0..ax_N в БД и порядок SCORE_AXES. Строим по
 * реальному числу осей из meta (axIds()), а не хардкодим 0..4: добавят ось —
 * ссылки бота и адресная строка сами подхватят новый параметр. */
const urlNumAll = () => [...URL_NUM_BASE, ...axIds().map((id, i) => [`ax${i}`, id])];
const URL_SET = [["rooms", "rooms"], ["mt", "market"], ["ut", "seller"], ["cs", "cond"]];

/* Последний поиск: app.html без фильтров в адресе (логотип, главная, закладка, перезагрузка
 * вкладки) подставляет фильтры, запомненные в этом браузере (syncUrl). «Сбросить всё» тоже
 * запоминается — пустой поиск остаётся пустым. */
const LAST_Q = "wf_last_q";
function hasFilterParams(q) {
  return [...urlNumAll().map(([k]) => k), ...URL_SET.map(([k]) => k), "district", "sub", "view"].some((k) => q.has(k));
}

function readUrl() {
  const q = new URLSearchParams(location.search);
  /* Источник правды — только адрес. Браузер при «Назад» и перезагрузке сам возвращает
   * значения в поля, и не туда (поля без имён, часть переезжает между попапами и панелью) —
   * сначала чистим, потом читаем. */
  urlNumAll().forEach(([, id]) => { const el = $(id); if (el) el.value = ""; });
  $("#f-district")?.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = false; });
  // запомненный поиск — и при ссылке на квартиру (?card=): иначе он затирался пустым при первом
  // же syncUrl и фильтры «слетали» (20.12); карточка открывается по state.all, не по выдаче
  if (!hasFilterParams(q)) {
    try {
      new URLSearchParams(localStorage.getItem(LAST_Q) || "").forEach((v, k) => { if (!q.has(k)) q.set(k, v); });
    } catch {}
  }
  urlNumAll().forEach(([k, id]) => { if (q.get(k)) $(id).value = q.get(k); });

  URL_SET.forEach(([k, name]) => {
    (q.get(k) || "").split(",").filter(Boolean).forEach((v) => {
      state[name].add(v);
      // кнопка есть не всегда: район из ссылки может отсутствовать в выдаче дня
      chipBtns[name]?.[v]?.setAttribute("aria-pressed", "true");
    });
  });

  // ?hide=… — чёрный список из бота: вливаем в локальный и сохраняем (параметр из адреса
  // пропадёт при первой же перезаписи строки запроса)
  const fromBot = (q.get("hide") || "").split(",").filter(Boolean);
  if (fromBot.length) { fromBot.forEach((k) => state.hidden.add(k)); saveHidden(); }

  // ?fav=… — избранное из бота: та же схема, что и ?hide= выше
  const favFromBot = (q.get("fav") || "").split(",").filter(Boolean);
  if (favFromBot.length) { favFromBot.forEach((k) => state.favorites.add(k)); saveFavorites(); }

  // ?sort=… в самой ссылке главнее localStorage этого браузера — как и остальные фильтры
  const wantQ = (q.get("want") || "").split(",").filter((c) => c in WANT_CODES);
  // Только на этот просмотр, без записи в браузер и профиль: старая закладка или чужая ссылка
  // не перезаписывает «Важно для меня»
  if (wantQ.length) { state.want = wantQ; state.wantFromUrl = true; }

  const sortQ = q.get("sort");
  if (sortQ && _SORT_VALUES.has(sortQ)) { state.sort = sortQ; $("#sort").value = sortQ; fitSort(); }

  // ?view=fav|hidden — глубокая ссылка из меню профиля новых страниц
  // (homepage/market/valuate/list-apartment, см. site-ui.js::initProfile):
  // там своего списка квартир нет, пункты меню просто ведут сюда с этим
  // параметром, чтобы открыть нужный фильтр сразу, а не на пустом app.html.
  const view = q.get("view");
  if (view === "fav") state.onlyFav = true;
  else if (view === "hidden") state.showHidden = true;

  (q.get("district") || "").split(",").filter(Boolean).forEach((d) => state.districts.add(d));
  (q.get("sub") || "").split(",").filter((k) => k.includes(":")).forEach((k) => state.subs.add(k));
  // чекбокса может не быть: район из ссылки может отсутствовать в выдаче дня
  syncDistrictBoxes();
}

/* Только фильтры поиска (без сортировки, «Важно для меня», языка): их же
 * кнопка «Уведомлять» отдаёт боту (bot_filters.py на сервере). */
function filterParams() {
  const p = new URLSearchParams();
  urlNumAll().forEach(([k, id]) => { if ($(id).value !== "") p.set(k, $(id).value); });
  URL_SET.forEach(([k, name]) => { if (state[name].size) p.set(k, [...state[name]].join(",")); });
  if (state.districts.size) p.set("district", [...state.districts].join(","));
  if (state.subs.size) p.set("sub", [...state.subs].join(","));
  return p;
}

function syncUrl() {
  const p = filterParams();
  if (state.sort !== "p") p.set("sort", state.sort);   // "p" — дефолт, не засоряем ссылку
  if (state.want.length) p.set("want", state.want.join(","));

  // Токен изохрон и язык переживают перезапись: они не фильтры, но теряются,
  // если просто затереть строку запроса. "v" — одноразовый анти-кеш из кнопки
  // «Обновить» (location.replace) — он своё дело уже сделал при переходе и не
  // должен навсегда оседать в адресе, поэтому его НЕ переносим дальше.
  // пока открыта карточка, в адресе только она — служебные параметры берём из запомненных
  const cur = sheetUrlKeep && new URLSearchParams(location.search).has("card") ? sheetUrlKeep
    : new URLSearchParams(location.search);
  sheetUrlKeep = cur;
  // t — токен профиля: в адресе он живёт только во встроенном браузере Telegram
  // (site-ui.js::profileToken), чтобы «Открыть в браузере» перенесло вход
  ["iso", "lang", "t", "report"].forEach((k) => { if (cur.get(k)) p.set(k, cur.get(k)); });

  // «Избранное»/«Скрытые» (?view=) — не поиск: запомненный поиск не затираем
  if (!state.onlyFav && !state.showHidden) {
    try { localStorage.setItem(LAST_Q, filterParams().toString()); } catch {}
  }

  let qs = p.toString();
  if (shortOpen) {
    if (canonQ(p) === shortOpen.q) {
      const rest = [...p].filter(([k]) => !SHORT_KEYS_RE.test(k));
      qs = new URLSearchParams([["s", shortOpen.code], ...rest]).toString();
    } else shortOpen = null;   // поиск изменили — дальше полный адрес
  }
  // открытая карточка — короткий адрес только с ней: его копируют и шлют знакомым (язык у них —
  // последний выбранный на сайте, иначе русский); фильтры и язык живут в состоянии и вернутся в адрес, как только
  // карточку закроют. Токены (iso — свой адрес, t — вход из Telegram) в такую ссылку не попадают
  if (sheetCardId) qs = new URLSearchParams([["card", sheetCardId]]).toString();
  // replaceState, а не push: фильтры не должны засорять историю «Назад»
  history.replaceState(null, "", qs ? `?${qs}` : location.pathname);
}

/* Сброс всех фильтров — общий для «Сбросить всё» в компактной строке и
 * «Сброс» в подвале полной панели (см. buildFilters): та же логика, два
 * пути к ней, а не два разных обработчика с расходящимся поведением. */
function resetAll() {
  document.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
  state.rooms.clear(); state.market.clear(); state.districts.clear(); state.subs.clear();
  state.seller.clear(); state.cond.clear();
  syncDistrictBoxes();
  ["#f-pmin", "#f-pmax", "#f-amin", "#f-amax", "#f-smin", "#f-tmax",
   "#f-ymin", "#f-ymax", "#f-smax", ...axIds()].forEach((id) => ($(id).value = ""));
  if (state.near) linesClearAll();
  state.showHidden = false;
  state.onlyFav = false;
  apply();
}

/** Единственное место, где решается «что показывать». Фильтр по полю с
 *  отсутствующим значением исключает квартиру — как в боте: активный
 *  фильтр не должен пропускать то, про что мы ничего не знаем. */
// На телефоне «1 957 из 1 957» съедало бы шапку — там одно число; формат пересчитывается и
// при смене ширины окна, не только фильтров.
const COUNT_WAIT_MS = 5000;
let countWaits = false;    // первый подсчёт ждёт минуты до «Моих мест»
/** В поиске есть «≤ N мин», и место, от которого считать, известно (здесь или в профиле). */
function commuteAsked() {
  return searchFromParams(filterParams()).commute_max != null && (storedPlaces().length > 0 || !!profileToken());
}

function refreshCount() {
  if (countWaits) return;
  // Только итог — сколько подходит; на телефоне — одно число, без слова
  const n = state.shown.length;
  $("#count").textContent = window.innerWidth <= 700 ? nf.format(n) : tr("shown_n")(n, nf.format(n));
  fitCountHidden();
}

/* ── Границы районов на карте (data/areas.json, export.write_areas) ─────────
 * Показываются только районы, где что-то выбрано: район целиком — залит, его
 * микрорайоны пунктиром с подписями (видно, какой из них снять); выбранные
 * микрорайоны частичного района — залиты. Клик по микрорайону = его галочка. */
let areasData = null, areasLoading = null;
// Галочка «Границы на карте» в фильтре «Район» — удобство одного браузера, localStorage
let areasOn = (() => { try { return localStorage.getItem("wf_areas") !== "0"; } catch { return true; } })();
function initAreasToggle() {
  const cb = $("#f-areas");
  if (!cb) return;
  cb.checked = areasOn;
  cb.onchange = () => {
    areasOn = cb.checked;
    try { localStorage.setItem("wf_areas", areasOn ? "1" : "0"); } catch {}
    areasDraw();
  };
}
const loadAreas = () => (areasLoading ||= getJSON(`data/areas.json?v=${BUILD}`)
  .then((d) => (areasData = d)).catch(() => { areasLoading = null; return null; }));

/* Карта переходит к выбранным районам один раз на каждый новый выбор: сдвинутая рукой, она
 * остаётся на месте, пока выбор не сменится. null — после загрузки ещё не переходили. */
let placeKey = null, placeHold = false;
const placeSig = () => [...state.districts, ...state.subs].sort().join("|");
function placeFit() {
  if (!mapReady) return;                          // вызовет addOwnLayers
  const key = placeSig(), first = placeKey == null;
  if (key === placeKey) return;
  // выбор снят — карта остаётся; открыта квартира по ссылке — карта стоит на ней
  if (!key || placeHold || (first && linkCardId)) { placeKey = key; return; }
  if (!$("#map").offsetWidth) return;             // телефон, открыт «Список»: перейдём при показе карты (showTab)
  if (!areasData) { loadAreas().then((d) => { if (d) placeFit(); }); return; }
  placeKey = key;
  const b = new ml.LngLatBounds();
  const grow = (c) => { if (typeof c[0] === "number") b.extend(c); else c.forEach(grow); };
  areasData.features.forEach(({ properties: p, geometry: g }) => {
    if (p.k === "d" ? state.districts.has(p.d) : state.subs.has(`${p.d}:${p.n}`)) grow(g.coordinates);
  });
  if (!b.isEmpty()) map.fitBounds(b, { padding: mapPad(30), maxZoom: 15, duration: first ? 0 : 500 });
}
// справа карту закрывает шторка карточки: её ширина (на телефоне карточка и карта — разные экраны)
const isPhone = () => matchMedia("(max-width: 700px)").matches;
const sheetOver = () => isPhone() ? 0 : ($("#sheet")?.offsetWidth || 0);
const mapPad = (n) => ({ top: n, bottom: n, left: n, right: n + sheetOver() });
/* Карта к точке — в середину видимой части. offset, а не padding: padding карта запоминает и сдвигает
 * по нему все следующие переходы. */
function mapTo(lat, lon, zoom, duration) {
  map.easeTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), zoom), duration, offset: [-sheetOver() / 2, 0] });
}
// точка под карточкой или вплотную к ней
const underSheet = (a) => sheetOver() > 0 && map.project([a.lon, a.lat]).x > map.getContainer().clientWidth - sheetOver() - 40;

function areasDraw() {
  if (!mapReady) return;
  const src = map.getSource("areas");
  if (!src) return;
  if (!areasOn) { src.setData(fc([])); return; }
  const on = new Set([...state.districts, ...[...state.subs].map((k) => k.split(":")[0])]);
  if (!on.size) { src.setData(fc([])); return; }
  if (!areasData) { loadAreas().then((d) => { if (d) areasDraw(); }); return; }
  src.setData(fc(areasData.features.filter((f) => on.has(f.properties.d)).map((f) => {
    const p = f.properties;
    const sel = state.districts.has(p.d) ? (p.k === "d") : (p.k === "s" && state.subs.has(`${p.d}:${p.n}`));
    return { ...f, properties: { ...p, sel: sel ? 1 : 0 } };
  })));
}

/* Нажатие на карту. Точка квартиры мельче пальца (радиус 4–7 px): промах до TAP_PAD открывает
 * ближайшую квартиру, а не снимает микрорайон под ней из фильтра. Нажатие на другой объект
 * (линия, остановка, снятая, «Что рядом») или вплотную к нему — его, фильтр тоже не трогаем. */
const TAP_PAD = matchMedia("(pointer: coarse)").matches ? 14 : 8;
const TAP_OTHER = ["removed", "stops", "lines", "lines-constr", "nobj", "nobj-icon", "gios-pt", "airly-pt"];

function featsAt(point, layers, pad = 0) {
  const on = layers.filter((l) => map.getLayer(l));
  const { x, y } = point;
  return on.length ? map.queryRenderedFeatures(pad ? [[x - pad, y - pad], [x + pad, y + pad]] : point, { layers: on }) : [];
}

function aptAt(point) {
  const exact = featsAt(point, ["apts"])[0];
  if (exact) return exact;
  if (featsAt(point, TAP_OTHER).length) return null;
  const label = featsAt(point, ["apts-price"])[0];
  if (label) return label;
  const dist = (f) => { const q = map.project(f.geometry.coordinates); return Math.hypot(q.x - point.x, q.y - point.y); };
  return featsAt(point, ["apts"], TAP_PAD).sort((a, b) => dist(a) - dist(b))[0] || null;
}

function mapClick(e) {
  const id = aptAt(e.point)?.properties?.id;
  if (id) {
    if ($("#sheet").hidden) sheetOpenerId = null;
    select(id, false);
    return;
  }
  if (featsAt(e.point, TAP_OTHER, TAP_PAD).length) return;
  areaClick(e);
}

/* Нажатие по микрорайону на карте = галочка в фильтре */
function areaClick(e) {
  if (!map.getLayer("areas-sub-hit")) return;
  const p = map.queryRenderedFeatures(e.point, { layers: ["areas-sub-hit"] })[0]?.properties;
  if (!p) return;
  const row = [...$("#f-district").querySelectorAll(".dist-row")]
    .find((r) => r.querySelector(":scope > label input")?.value === p.d);
  const cb = row && [...row.querySelectorAll(".dist-subs input")].find((c) => c.value === p.n);
  if (!cb) return;
  placeHold = true;      // выбирают на самой карте — она не сдвигается под пальцем
  cb.click();
  placeHold = false;
}

function apply(resetScroll = true) {
  countWaits = false;
  // Поиск — тот же, что проверяет бот для уведомлений (lib/search.js, сверка с ботом в тестах)
  const f = searchFromParams(filterParams());
  // дорога до дома: те же минуты, по которым строятся зоны 15/30/45 на карте
  const commuteOf = hasCommute() ? (a) => commute(a.id) : null;

  state.base = state.all.filter((a) => {
    // Чёрный список: показываем либо только не скрытые, либо (режим «Скрытые») только скрытые
    if (state.showHidden !== state.hidden.has(hideKey(a))) return false;
    // Избранное — независимый ДОПОЛНИТЕЛЬНЫЙ фильтр, а не режим просмотра: ничего
    // не исключает само по себе, кроме случая, когда явно включена галочка «только избранное»
    if (state.onlyFav && !state.favorites.has(favKey(a))) return false;
    // «Избранное» и «Скрытые» показывают всё своё, без фильтров поиска
    if (state.onlyFav || state.showHidden) return true;
    return matchesSearch(a, f, commuteOf);
  });
  // «Рядом с остановкой» — отдельно от базы: число квартир в попапе остановки считается по base,
  // иначе фильтр обнулял бы собственный счётчик; в «Избранном» и «Скрытых» он не режет
  const nearOn = state.near && !state.onlyFav && !state.showHidden;
  state.shown = nearOn ? state.base.filter((a) => nearOk(a, state.near)) : state.base;
  hiddenTagRefresh();
  favTagRefresh();

  // «недавно скрытые» — только в «Скрытых»: порядок state.hidden = порядок скрытия (вернул и
  // снова скрыл — в конец); вне «Скрытых» такая сортировка сбрасывается на цену
  const hidOpt = $("#sort")?.querySelector('[value="-hid"]');
  if (hidOpt) hidOpt.hidden = !state.showHidden;
  if (!state.showHidden && state.sort === "-hid") { state.sort = "p"; $("#sort").value = "p"; fitSort(); saveSort(); }
  const hidRank = state.sort === "-hid" ? new Map([...state.hidden].map((k, i) => [k, i])) : null;
  const sortVal = (a) => hidRank ? hidRank.get(hideKey(a)) : a[key];
  const key = state.sort.replace("-", ""), desc = state.sort.startsWith("-");
  // «Важно для меня»: сначала те, где есть отмеченное (первое — важнее всех
  // следующих вместе: веса 2^n), внутри — выбранная сортировка
  const wantW = (a) => {
    if (!state.want.length) return 0;
    const n = state.want.length;
    // неизвестно (нет списка удобств / этажа) — половина веса, между «есть» и «нет»;
    // основание 3: первое отмеченное важнее всех следующих вместе
    return state.want.reduce((w, c, i) => { const h = wantHas(a, c); return w + (h ? 2 : h == null ? 1 : 0) * 3 ** (n - i); }, 0);
  };
  state.shown.sort((x, y) => {
    const dw = wantW(y) - wantW(x);
    if (dw) return dw;
    const a = sortVal(x), b = sortVal(y);
    if (a == null && b == null) return 0;
    if (a == null) return 1;            // нет данных — всегда в конец
    if (b == null) return -1;
    if (a === b) return 0;
    return desc ? (a < b ? 1 : -1) : (a > b ? 1 : -1);
  });

  // Доля gap-note карточек могла смениться вместе с самим фильтром (см.
  // computeRowH) — пересчитываем ДО renderList(), иначе первый кадр после
  // смены фильтра рисуется по устаревшему весу.
  computeRowH();
  refreshCount();
  /* Отложенная для сравнения квартира могла выпасть из выдачи новым фильтром — гасим её до
   * renderList(), чтобы кнопки «Сравнить» в перерисованных карточках это учли. */
  if (state.cmpId && !state.shown.some((a) => a.id === state.cmpId)) {
    state.cmpId = null;
  }
  renderList(resetScroll);
  /* Выбранная квартира могла выпасть из выдачи новым фильтром. Её карточка
   * висела бы поверх списка, в котором её уже нет, и маркера на карте тоже —
   * а activeId продолжал бы жить и подсвечивать её при возврате фильтра.
   * Состояние не должно переживать то, что его породило. */
  // карточка по ссылке (?card=) держится, пока её не закроют: под запомненный поиск она может не подходить
  if (state.activeId && !state.activeArch && state.activeId !== linkCardId
      && !state.shown.some((a) => a.id === state.activeId)) {
    state.activeId = null;
    hideSheetOnly();   // не closeSheet(): это автоматическое закрытие фильтром,
                        // а не действие человека — фокус трогать не нужно (он
                        // может в этот момент печатать в поле фильтра)
  }

  renderMarkers();
  areasDraw();
  placeFit();
  refreshFilterBtn();
  refreshPillLabels();
  buildActiveChips();
  $("#panel-apply").textContent = tr("flt_show")(state.shown.length);
  syncUrl();
  refreshNotify();
}

// ── Список ──────────────────────────────────────────────────────────────────
/* Шкалы рейтинга. withScore=true добавляет ПЕРВОЙ строкой общий рейтинг —
 * в списке иначе видно только оси, а итогового числа нет. В карточке объекта
 * он не нужен: там рейтинг и так написан цифрой над шкалами.
 *
 * Общая шкала — та же величина (0-100) и тот же цвет, отличается подписью и
 * разделителем: это сумма осей, а не шестая ось. */
/* Выводы (плюс, минус, ни то ни другое) приходят готовыми — 0.common/verdicts.py: у места — поле 5
 * строки dist.json, у «Квартиры» — a.qa, у отчёта — pt в report.json. Здесь только слова: своих
 * порогов у сайта нет, иначе экраны снова спорили бы друг с другом (K-17, test_one_rule). */
const KIND = { 1: "good", 0: "mid", [-1]: "bad" };

/* Рейтинг словами: что поднимает и опускает ось i — одним списком для строки оси, её раскрытия и
 * отчёта. → [["bad" | "good" | "mid", текст, коротко]]: минусы, плюсы, ни то ни другое; первым —
 * главное. null — данные о местах ещё грузятся или их нет (снятая с продажи). */
function axisItems(a, i) {
  if (a.off) return null;
  const bad = [], good = [], mid = [];
  const out = () => [...bad.map((x) => ["bad", ...x]), ...good.map((x) => ["good", ...x]), ...mid.map((x) => ["mid", ...x])];
  if (i === state.meta.axes.length - 1) {   // Квартира: все признаки, с фактом
    if (!a.qa) return null;      // старый отчёт вне базы: выводов в нём нет — балл без слов
    const W = tr("why_q"), N = tr("why_qn"), wa = tr("wa");
    const have = (a.ex || []).filter((c) => ["l", "g", "u", "b", "t", "ac"].includes(c)).map((c) => wa[c].toLowerCase());
    const fact = { pm: a.tr?.g != null && `${signed(a.tr.g, String)}%`, by: a.by ? `${a.by} ${N.yr}` : N.noyr,
      am: have.join(", "), fl: a.fl != null && `${a.fl === 0 ? tr("ground_floor") : `${N.fl} ${floorNo(a)}`}${a.tf ? ` ${N.of} ${a.tf}` : ""}` };
    a.qa.forEach(([k, kind]) => {
      const name = kind === -1 && k === "by" && !a.by ? N.noyr : W[k][kind === 1 ? 0 : kind === -1 ? 1 : 2];
      const f = fact[k] && fact[k].startsWith(name) ? fact[k].slice(name.length) : fact[k] ? ` · ${fact[k]}` : "";
      ({ good, bad, mid })[KIND[kind]].push([name + f, name]);
    });
    return out();
  }
  if (!distData) return null;
  const L = distData.layers || [], NEIGH = 3;   // Соседство: только помехи, ближняя — первой
  const near = (d) => metroMinOf(d) != null && (metroMinOf(d) <= 30 || d[0] === RL.metro) ?      // метро — всегда минутами (юзер 17.12, B-1670)
     (metroMinOf(d) < 1 ? tr("why_here") : `${metroMinOf(d)} ${tr("min")}`) : fmtM(d[1]);
  (distData.apts?.[a.id] || []).filter((d) => L[d[0]]?.[3] === i && (L[d[0]]?.[2] ?? 1) > 0)
    .sort((x, y) => (i === NEIGH ? 0 : L[y[0]][2] - L[x[0]][2]) || x[1] - y[1])
    .forEach((d) => {
      const m = L[d[0]], x = `${distName(m[0])} ${i === NEIGH ? fmtM(d[1]) : near(d)}`;
      // точка приблизительная — место в рейтинге средним баллом: расстояния — справка, не плюсы и минусы
      const to = a.ap ? mid : { good, bad, mid }[KIND[d[5]]];
      to.push([x, x]);
    });
  if (i === 0 && a.hb) {      // [минуты до центров, вывод] — verdicts.hubs
    const x = `${tr("hubs")} ${a.hb[0]} ${tr("min")}`;
    (a.ap ? mid : { good, bad, mid }[KIND[a.hb[1]]]).push([x, x]);
  }
  if (i === 2 && a.nl != null && !a.ap) {
    const x = a.nl === 0 ? `${tr("quiet_w")} · ${tr("noise_lt")}` : `${a.nl >= QUIET_DB ? tr("noisy_w") : tr("quiet_w")} · ${noiseBand(a.nl)} ${tr("db")}`;
    (a.nl >= QUIET_DB ? bad : good).push([x, x]);
  }
  return out();
}

/* Подпись оси без минусов: место по неточному адресу — средний балл; низкий балл набрался из
 * мелочей — самое слабое место; иначе — «без минусов» */
function noMinus(a, i, v, items) {
  if (a.ap && i < state.meta.axes.length - 1) return tr("why_approx");
  const weak = v < state.meta.verdict.weak && i !== 3 ? items.find(([k]) => k === "mid") : null;   // Соседство: «ни то ни другое» — далёкие помехи
  return weak ? tr("why_weak")(weak[2]) : tr("why_nominus");
}

function axesHtml(a, withScore = false, inCard = false, why = false) {
  if (!a.ax || a.ax.every((v) => v == null)) return "";

  // название оси — кнопкой-подсказкой (site-ui.js: data-rh-axis → окно «Как считается»)
  const bar = (name, v, cls = "", i = null) =>
    `<span class="ax-name ${cls}"${i != null ? ` data-rh-axis="${i}"${inCard ? "" : ` role="button" tabindex="0"`}` : ""}>${name}</span>
     <span class="ax-track ${cls}"><span class="ax-fill" style="width:${v}%"></span></span>
     <span class="ax-val ${cls}">${v}</span>`;

  const head = (withScore && a.sc != null
    ? bar(esc(tr("f_score")), Math.round(a.sc), "ax-total") : "");

  // карточка: строка оси — число и кольцо на одной вертикали, главный минус; по нажатию — все критерии оси
  if (why) {
    const ax = state.meta.axes.map((_, i) => [i, a.ax[i], axisItems(a, i)]).filter(([, v]) => v != null);
    return `<div class="rvc">${ax.map(([i, v, w]) => {
      const b = (w || []).filter(([k]) => k === "bad");
      const head = `<span class="rvc-n">${esc(axisName(i))}</span><b class="rvc-v">${v}</b><svg class="rvc-d" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15" pathLength="100" class="rvc-dt"/><circle cx="18" cy="18" r="15" pathLength="100" class="rvc-df" stroke-dasharray="${v} 100"/></svg>`;
      if (a.off) return `<div class="rvc-row rvc-row--flat"><div class="rvc-h">${head}</div></div>`;   // у снятой хранятся только баллы
      return `<details class="rvc-row"><summary>
        ${head}
        <span class="rvc-m">${!w ? `<span class="rv-dim">${tr(distFailed ? "load_fail" : "why_wait")}</span>` : b.length ? `<span class="why-b">↓ ${esc(b[0][2])}</span>${b.length > 1 ? ` <span class="rv-dim">+${b.length - 1}</span>` : ""}` : `<span class="rv-dim">${esc(noMinus(a, i, v, w))}</span>`}</span></summary>
        <ul class="rvc-list">${(w || []).map(([k, x]) => `<li class="${k}"><span>${k === "bad" ? "↓" : k === "good" ? "↑" : "·"}</span>${esc(x)}</li>`).join("")}</ul></details>`; }).join("")}</div>`;
  }
  const rows = state.meta.axes.map((_, i) => {
    const v = a.ax[i];
    return v == null ? "" : bar(esc(axisName(i)), v, "", i);
  }).join("");

  return `<div class="axes">${head}${rows}</div>`;
}

/* Лучшая и худшая ось [балл, номер] и две самые слабые — одни и те же в карточке и отчёте */
function axisEnds(a) {
  const xs = (a.ax || []).map((v, i) => [v, i]).filter(([v]) => v != null);
  return { all: xs, best: xs.reduce((m, x) => (m && m[0] >= x[0] ? m : x), null),
    worst: xs.reduce((m, x) => (m && m[0] <= x[0] ? m : x), null), weak: [...xs].sort((x, y) => x[0] - y[0]).slice(0, 2) };
}

// «Оценки по осям» — строка сводки: лучшая и худшая ось в свёрнутом виде,
// шкалы и оговорки (размытый пин, пробелы данных) — по раскрытию
function axesBoxHtml(a) {
  const ax = axesHtml(a, true);       // первой строкой — общий рейтинг, как в списке
  if (!ax) return "";
  const { best, worst } = axisEnds(a);
  return `<details class="srow fold axes-row" data-fold="ax" id="ax-fold"${foldOpen("ax") ? " open" : ""}>
    <summary><span class="ds-section-label">${tr("ax_box")} ${rateHelpBtn()}</span>
      <span class="fold-sum">${a.sc != null ? `<b>${Math.round(a.sc)}/100</b> · ` : ""}${tr("ax_sum")(esc(axisName(best[1])), best[0], esc(axisName(worst[1])), worst[0])}</span></summary>
    <div class="fold-body">${axesHtml(a, false, false, true)}
      ${a.blur >= 100 ? `<div class="gap-note">${tr("blur")(a.blur)}</div>` : ""}
      ${a.gap ? `<div class="gap-note">${tr("gaps")(a.gap)}</div>` : ""}</div></details>`;
}

/* Граница «тихо/шумно» по Lden и «низкий этаж» — из meta.json (config_scoring.QUIET_DB,
 * textflags.LOW_FLOOR): одна граница на сайт, бота и рейтинг. Значения до загрузки meta — те же. */
let QUIET_DB = 55, LOW_FLOOR = [0, 3], SCORE_COLORS = [75, 65];

/* Geoportal (GUGiK) на месте квартиры, масштаб квартала: участки, план MPZP («Raport o działce») */
const geoportalUrl = (a) => `https://mapy.geoportal.gov.pl/imapnext/imap/?mapview=${(+a.lat).toFixed(6)},${(+a.lon).toFixed(6)},5000s`;

/* Карта операторов интернета (internet.gov.pl, SIDUSIS) на здании квартиры */
const netUrl = (a) => `https://internet.gov.pl/map/?lat=${(+a.lat).toFixed(6)}&lon=${(+a.lon).toFixed(6)}&zoom=19`;

/* Сделки того же реестра на стороннем сайте: страница дома, а если номер дома неизвестен — карта вокруг метки */
const dealsUrl = (a) => "https://deweloperuch.pl/ceny-transakcyjne/warszawa/" + (a.dw ? `adresy/${a.dw}`
  : `mapa#mapLat=${(+a.lat).toFixed(4)}&mapLng=${(+a.lon).toFixed(4)}&mapZoom=16.5`);

/* ── «Важно для меня» ─────────────────────────────────────────────────────────
 * Коды — как в export.py::_AMEN_CODE (удобства из Otodom target.Extras_types). */
const WANT_CODES = { g: 1, l: 1, u: 1, b: 1, t: 1, ac: 1, gr: 1, n2: 1, na: 1, lf: 1, vi: 1, nt: 1 };
/* «Посещённая» / «Есть заметка» — отметки самого юзера, не объявления: всегда известны, тег —
 * только ✓ (✗ стоял бы почти у всех) */
const WANT_SELF = { vi: 1, nt: 1 };
/* «Без двух уровней» / «Без мансарды» — по признакам из текста объявления (a.tx,
 * textflags.py), а не по списку удобств a.ex */
const WANT_TX = { n2: "2l", na: "at" };

/* Есть ли у квартиры отмеченное: true / false / null — неизвестно (в
 * объявлении нет списка удобств): «неизвестно» не значит «нет» */
function wantHas(a, c) {
  if (c === "vi") return isVisited(a);
  if (c === "nt") return !!noteOf(a);
  if (c in WANT_TX) return a.tx ? !a.tx.includes(WANT_TX[c]) : null;
  // «Низкий этаж»: партер–3 этаж; этаж не указан — неизвестно
  if (c === "lf") return a.fl == null ? null : a.fl >= LOW_FLOOR[0] && a.fl <= LOW_FLOOR[1];
  return a.ex ? a.ex.includes(c) : null;
}

function loadWant() {
  try {
    const v = JSON.parse(localStorage.getItem("wf_want") || "[]");
    if (Array.isArray(v)) state.want = v.filter((c) => c in WANT_CODES);
  } catch {}
}
function saveWant() {
  state.wantFromUrl = false;   // юзер сам поменял чипы — теперь это его список
  try {
    localStorage.setItem("wf_want", JSON.stringify(state.want));
    localStorage.setItem("wf_want_at", String(Date.now()));
  } catch {}
  saveWantRemote();
}

/* «Важно для меня» при входе живёт и в профиле (prefs.want) — бот ставит теги
 * ✓/✗ под квартирами в уведомлениях. Слияние браузера и профиля — по времени
 * правки (wf_want_at / prefs.want_at): берётся более свежий выбор. */
function wantAt() { try { return +localStorage.getItem("wf_want_at") || 0; } catch { return 0; } }

async function saveWantRemote() {
  const tok = profileToken();
  if (!tok || !state.profilePrefs) return;
  try { await putPrefs(tok, { want: state.want, want_at: wantAt() || Date.now() }); } catch {}
}

/* PUT /profile: сохранённый профиль + patch; поле work не шлём (адрес работы — первое место).
 * Ответ сервера — новый state.profilePrefs; не 200 — null. */
async function putPrefs(tok, patch) {
  const prefs = { ...state.profilePrefs, ...patch };
  delete prefs.work;
  const r = await fetch(`${API_BASE}/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json", "X-Profile-Token": tok },
    body: JSON.stringify({ prefs }),
  });
  if (!r.ok) return null;
  return (state.profilePrefs = (await r.json()).prefs);
}

function mergeWant(prefs) {
  const remoteAt = prefs?.want_at || 0, localAt = wantAt();
  // «Важно» из ссылки (?want=) — только на этот просмотр: ни в браузер, ни в профиль
  if (Array.isArray(prefs?.want) && remoteAt > localAt) {
    const fromProfile = prefs.want.filter((c) => c in WANT_CODES);
    try {
      localStorage.setItem("wf_want", JSON.stringify(fromProfile));
      localStorage.setItem("wf_want_at", String(remoteAt));
    } catch {}
    if (!state.wantFromUrl) { state.want = fromProfile; buildWant(); apply(false); }
  } else if (localAt > remoteAt && !state.wantFromUrl) {
    saveWantRemote();
  }
}

function buildWant() {
  const host = $("#want-chips");
  if (!host) return;
  host.textContent = "";
  Object.keys(WANT_CODES).forEach((c) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "ds-chip";   // не .chip: «Сбросить всё» сбрасывает фильтры, а это не фильтр
    const i = state.want.indexOf(c);
    b.textContent = i >= 0 ? `${i + 1}. ${tr("wa")[c]}` : tr("wa")[c];
    b.setAttribute("aria-pressed", String(i >= 0));
    b.onclick = () => {
      const k = state.want.indexOf(c);
      if (k >= 0) state.want.splice(k, 1); else state.want.push(c);
      saveWant();
      buildWant();
      // на карточках появилась/исчезла строка тегов — высоту строк меряем заново
      rowMeasuredNormal = 0; rowMeasuredGap = 0;
      apply();
    };
    host.appendChild(b);
  });
  $("#want-note").textContent = tr(state.want.length ? "want_on" : "want_off");
  $("#want-sum").textContent = state.want.length
    ? state.want.map((c) => tr("wa")[c].toLowerCase()).join(", ") : tr("want_none");
  const t = $("#want-toggle");
  if (t && !t.onclick) {
    t.onclick = () => {
      const open = t.getAttribute("aria-expanded") !== "true";
      t.setAttribute("aria-expanded", String(open));
      $("#want-body").hidden = !open;
    };
  }
}

/* Теги совпадений: ✓ есть / ✗ нет — по отмеченному в «Важно для меня».
 * Нет списка удобств в объявлении — ничего: «неизвестно» не значит «нет». */
function wantTagsHtml(a, skip = []) {
  const tags = state.want.map((c) => {
    if (skip.includes(c)) return "";
    const yes = wantHas(a, c);
    // «без …»: ✓ «Без мансарды» стояло бы у 95% квартир — показываем только ✗
    if (yes == null || (yes && c in WANT_TX) || (!yes && c in WANT_SELF)) return "";
    const label = yes ? tr("wa")[c] : (tr("wa_no")[c] ?? tr("wa")[c]);   // ✗ у «без …» — «✗ Мансарда»
    return `<span class="ds-tag ${yes ? "ds-tag--yes" : "ds-tag--no"}">${yes ? "✓" : "✗"} ${esc(label)}</span>`;
  }).join("");
  return tags ? `<div class="card-tags">${tags}</div>` : "";
}

/* Карточка списка: фото, крупная цена, рейтинг одной цветной плашкой, адрес, параметры и 2–3
 * главных факта плашками. Оси — только в карточке квартиры (шторка). Узкий список (<470 px) —
 * фото сверху (container query в app.css). */
/* Один рисунок стрелки на весь сайт, в CSS — --chev (символ «▾» разного размера в разных шрифтах). Свёрнутое — тот же
 * шеврон, повёрнутый (класс chev--closed). */
const CHEV = (closed) => `<svg class="chev${closed ? " chev--closed" : ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`;
/* Счётчики избранного и скрытых над списком — контурные значки вместо эмодзи ⭐/🚫 */
const EYE_OFF = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a16 16 0 0 1-2.6 3.2"/><path d="M6.6 6.6C4.3 8.1 3 12 3 12s4 6 9 6a8.6 8.6 0 0 0 4.4-1.2"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';
/* «Вернуть в поиск» у скрытой — стрелка возврата тем же контуром, что «Скрыть» */
const UNHIDE = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
const HIDE_ICON = (hidden, big) => { const s = hidden ? UNHIDE : EYE_OFF; return big ? s.replace('width="14" height="14"', 'width="18" height="18"') : s; };
const HEART = (on) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="${on ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.3A4.2 4.2 0 0 1 12 7.6a4.2 4.2 0 0 1 7.5 2.6c0 5.7-7.5 10.3-7.5 10.3Z"/></svg>`;
/* «Зарезервирована» — продавец написал это в заголовке или первой фразе (rz, ad_facts.reserved) */
const resTag = (a) => (a.rz ? `<span class="ds-tag ds-tag--no">${esc(tr("reserved"))}</span> ` : "");
/* «не указано: состояние, лифт» — чего продавец не заполнил (поле un, 0.common/ad_facts.py) */
const unkText = (a) => (a.un?.length ? tr("unk_tag")(a.un.map((c) => tr("unk_w")[c]).join(", ")) : "");

// Цвет рейтинга — границы из config_scoring.SCORE_COLORS (meta.json): зелёный, жёлтый, ниже серый. До
// 26.12.2026 рейтинг считался иначе и был ниже примерно на 10 — у снятых раньше границы прежние.
const SCORE_NEW = "2026-12-26", SCORE_COLORS_OLD = [65, 55];
const scoreCls = (s, off = null) => {
  const [hi, mid] = off && off < SCORE_NEW ? SCORE_COLORS_OLD : SCORE_COLORS;
  s = s == null ? null : Math.round(s);          // цвет — у показанного числа (B-1704)
  return s == null ? "lo" : s >= hi ? "hi" : s >= mid ? "mid" : "lo";
};
/* Общий рейтинг квартиры — одна разметка для карточки, шторки и отчёта */
const scoreHtml = (a) => (a.sc == null ? "" : `<span class="c2-score c2-score--${scoreCls(a.sc, a.off)}" title="${
  esc(tr(a.off && a.off < SCORE_NEW ? "c2_score_old" : "c2_score_t"))}">${Math.round(a.sc)}<small>${tr("c2_of100")}</small></span>`);

/* Цена против сделок в списке: «▲ на 21% дороже проданных в похожих домах» — та же фраза, что в карточке */
function dealBadge(a) {
  const g = a.tr?.g;
  if (g == null) return "";
  const cls = !g ? "" : ` ds-badge--${g < 0 ? "good" : "bad"}${Math.abs(g) < 5 ? " ds-badge--soft" : ""}`;
  return `<span class="ds-badge ds-badge--deal${cls}"${a.dln ? ` title="${esc(tr("deals_n")(a.dln))}"` : ""}>${g ? (g < 0 ? "▼ " : "▲ ") : ""}${gapText(a, true)}</span>`;
}

// обложка: у снятых в старых снимках нет img — берём первое фото галереи
const cardImg = (a) => a.img || (Array.isArray(a.ph?.[0]) ? a.ph[0][0] : null);

function cardHtml(a) {
  const arch = !!a.off;   // снятая — только в строке внизу «Избранного» (favArchHtml)
  const fav = state.favorites.has(favKey(a));
  const addr = [a.d, [a.sd, a.st].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "—";
  const facts = [
    a.a ? num(a.a, " " + tr("m2")) : null,
    a.r != null ? `${a.r} ${tr("rooms_s")}` : null,
    a.fl != null ? `${tr("c2_floor")} ${floorNo(a)}${a.tf ? "/" + a.tf : ""}` : null,
    a.by ? String(a.by) : null,
  ].filter(Boolean).join(" · ");
  const bad = (a.tc || []).filter((t) => t[2] === 0).length;
  const tags = [
    dealBadge(a),
    a.wm != null ? `<span class="ds-badge">${tr("metro_s")} ${esc(a.mn || "")} · ${a.wm} ${tr("min")}</span>` : "",
    ...state.places.map((pl, i) => {
      const m = state.placeTimes[i]?.[a.id];
      const ic = modeIcons(placeModes(i, a.id));
      return m != null ? `<span class="ds-badge" title="${esc(modeWords(placeModes(i, a.id)))}">${esc(pl.name)} ${m} ${tr("min")}${ic ? ` <span class="mode-ic">${ic}</span>` : ""}</span>` : "";
    }),
    bad || a.tc?.some((t) => t[2] === 1) ? `<span class="ds-badge ds-badge--${bad ? "bad" : "good"}">${esc(bad ? tr("tru_bad")(bad) : tr("c2_tru_ok"))}</span>` : "",
  ].filter(Boolean).join("");

  return `<article class="card c2" data-id="${esc(a.id)}" tabindex="0"
      ${a.id === state.activeId ? 'data-active="1"' : ""}>
    <div class="c2-ph">${cardImg(a) ? `<img src="${esc(cardImg(a))}" alt="" loading="lazy" decoding="async">`
      : arch && !a.needSnap ? `<span class="c2-noph">${esc(tr("no_photo"))}</span>` : ""}
      <button class="fav-btn card-fav c2-fav${fav ? " on" : ""}" data-fav="${esc(a.id)}" title="${esc(tr(fav ? "unfav_t" : "fav_t"))}"
              aria-label="${esc(tr(fav ? "unfav" : "fav"))}">${HEART(fav)}</button>
      <button class="hide-btn card-hide c2-hide${state.showHidden ? " c2-hide--back" : ""}" data-hide="${esc(a.id)}" title="${esc(tr(state.showHidden ? "unhide_t" : "hide_t"))}"
              aria-label="${esc(tr(state.showHidden ? "unhide" : "hide"))}">${HIDE_ICON(state.showHidden)}</button>
    </div>
    <div class="c2-body">
      <div class="c2-top">
        <div><span class="price${arch ? " price--arch" : ""}">${money(a.p)}</span>
          ${a.ppm ? `<span class="c2-ppm">${nf.format(Math.round(a.ppm))} ${tr("ppm_u")}</span>` : ""}</div>
        ${arch ? "" : `<button class="ds-chip card-cmp" data-cmp="${esc(a.id)}" aria-pressed="${state.cmpId === a.id}"
            title="${esc(tr(state.cmpId === a.id ? "cmp_drop_t" : state.cmpId ? "cmp_with_t" : "cmp_pick"))}">${
          esc(tr(state.cmpId === a.id ? "cmp_drop" : state.cmpId ? "cmp_with" : "cmp_pick"))}</button>`}
        ${scoreHtml(a)}
      </div>
      <div class="c2-addr loc"><span class="loc-t">${esc(addr)}</span>${a.ap ? ` <span class="ds-tag ds-tag--no" title="${esc(tr("approx_t")(a.ap))}">≈\u00a0${esc(tr("approx_s"))}</span>` : ""}</div>
      <div class="c2-facts">${arch ? archTagHtml(tr("arch_tag_s")(fmtDate(a.off).slice(0, 5))) : resTag(a)}${isOlx(a.u) ? `<span class="ds-tag">${esc(tr("olx_s"))}</span>` : ""}${esc(facts)}${unkText(a) ? ` <span class="ds-tag ds-tag--no">${esc(unkText(a))}</span>` : ""}</div>
      ${tags ? `<div class="c2-tags">${tags}</div>` : ""}
      ${dupNote(a)}
      ${wantTagsHtml(a)}
      ${!arch && a.gap ? `<div class="c2-foot"><span class="gap-note">${tr("gap_card")(a.gap)}</span></div>` : ""}
    </div>
  </article>`;
}

/* Виртуализация: в DOM живут только карточки видимого окна плюс запас.
 * 2000 карточек × ~20 узлов = 40 000 элементов — браузер начинает заикаться на
 * прокрутке и фильтрации. Держим ~40 и подменяем их при скролле; общая высота
 * задаётся распорками сверху и снизу, поэтому полоса прокрутки честная. */
/* Высоту строки не хардкодим: она зависит от шрифта, масштаба и от примечания о неполных
 * данных (у 18% карточек, ~186px против ~132px). Меряем обе высоты по факту и взвешиваем по
 * доле карточек с примечанием во всей выдаче (computeRowH из apply()), а не в окне видимости —
 * иначе скроллбар подрагивал бы. */
let rowHNormal = 132, rowHGap = 186;
let rowMeasuredNormal = 0, rowMeasuredGap = 0;   // сколько раз уточняли каждую — страховка от зацикливания
let rowH = rowHNormal;      // производная: пересчитывается computeRowH(), см. там
const OVERSCAN = 6;         // запас сверху/снизу, чтобы не мигало при быстрой прокрутке

/* rowH = средневзвешенное rowHNormal/rowHGap по ФАКТИЧЕСКОЙ доле gap-note
 * карточек в текущей выдаче (state.shown) — не в произвольном окне видимости. */
function computeRowH() {
  const total = state.shown.length;
  if (!total) return;
  let nGap = 0;
  for (const a of state.shown) if (a.gap) nGap++;
  rowH = (((total - nGap) * rowHNormal) + (nGap * rowHGap)) / total;
}

/* Уточняет rowHNormal/rowHGap по факту отрисованных карточек. Шаг между
 * соседними offsetTop относим к ТОЙ карточке, что выше (её содержимое и
 * margin-bottom формируют этот шаг), а не усредняем всё окно одним числом —
 * так обычные и gap-note карточки не портят оценку друг друга. */
function measureRow(host) {
  if (rowMeasuredNormal > 3 && rowMeasuredGap > 3) return false;
  const cards = host.querySelectorAll(":scope > .card");
  if (cards.length < 2) return false;
  let changed = false;
  for (let i = 0; i < cards.length - 1; i++) {
    const step = cards[i + 1].offsetTop - cards[i].offsetTop;
    if (!(step > 20)) continue;
    const isGap = !!cards[i].querySelector(".gap-note");
    if (isGap && rowMeasuredGap <= 3 && Math.abs(step - rowHGap) > 2) {
      rowHGap = step; rowMeasuredGap++; changed = true;
    } else if (!isGap && rowMeasuredNormal <= 3 && Math.abs(step - rowHNormal) > 2) {
      rowHNormal = step; rowMeasuredNormal++; changed = true;
    }
  }
  if (changed) computeRowH();
  return changed;
}

function renderList(resetScroll = true) {
  const host = $("#list");
  // «Сохранить поиск» — про поиск, не про избранное/скрытые
  const own = state.onlyFav || state.showHidden;
  const nb = $("#notify-btn"); if (nb) nb.hidden = own;
  // «Поделиться» отправляет поиск, а не этот список; фильтры его не режут — и не выглядят включёнными (B-1672)
  const sb = $("#share-btn"); if (sb) sb.hidden = own;
  $("#filters")?.classList.toggle("flt-idle", own);
  if (!state.shown.length) {
    // по фильтрам пусто — сразу кнопка «Сбросить всё»
    const canReset = !state.onlyFav && !state.showHidden;
    host.innerHTML = `<div class="empty"><p>${tr(state.onlyFav ? "fav_empty_toast" : state.showHidden ? "hid_empty_toast" : "empty_h")}</p>${canReset
      ? `<button type="button" class="ds-btn" id="empty-reset">${esc(tr("reset_all"))}</button>` : ""}</div>` + favArchHtml();
    $("#empty-reset")?.addEventListener("click", resetAll);
    bindFavArch(host);
    return;
  }
  if (!host.dataset.virt) {
    host.dataset.virt = "1";
    host.addEventListener("scroll", () => paintWindow(), { passive: true });
  }
  if (resetScroll) {
    host.scrollTop = 0;
  } else {
    // Переключатель «Избранное»/«Скрытые» не подбрасывает список наверх; но список мог стать
    // короче — scrollTop клампим к последней валидной позиции, иначе окно виртуализации
    // показало бы пустоту.
    const maxScroll = Math.max(0, state.shown.length * rowH - host.clientHeight);
    if (host.scrollTop > maxScroll) host.scrollTop = maxScroll;
  }
  paintWindow();
}

/* «Избранное»: в списке только то, что продаётся; снятые из избранного — свёрнутой строкой в
 * самом низу (ничего не пропадает молча). Раскрыта ли — state.favArchOpen: окно виртуализации
 * пересобирает #list на каждый скролл. */
function favArchList() {
  if (!state.onlyFav || state.showHidden) return [];
  if (!remData) { loadRemoved().then(() => renderList(false)); return []; }
  return [...archIndex().values()]
    .filter((a) => state.favorites.has(favKey(a)))
    .sort((x, y) => (y.off || "").localeCompare(x.off || ""));
}

const favArchTried = new Set();
function favArchHtml() {
  const list = favArchList();
  if (!list.length) return "";
  // фото снятых — в снимках (rsnap/): грузим, когда раздел раскрыт, и один раз перерисовываем;
  // каждую — один раз за загрузку, без бесконечных перерисовок
  const need = state.favArchOpen ? list.filter((a) => a.needSnap && !favArchTried.has(a.id)) : [];
  need.forEach((a) => favArchTried.add(a.id));
  if (need.length) Promise.allSettled(need.map(loadSnap)).then(() => renderList(false));
  return `<details class="fav-arch"${state.favArchOpen ? " open" : ""}>
    <summary class="fav-arch__sum"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 5h18v4H3zM5 9v10h14V9M10 13h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg><span>${esc(tr("arch_fav_t"))}</span><span class="fav-arch__n">${list.length}</span></summary>
    ${state.favArchOpen ? list.map(cardHtml).join("") : ""}
  </details>`;
}

/* Строка снятых внизу «Избранного»: раскрытие и клики по их карточкам
 * (открыть карточку, убрать из избранного, скрыть) */
function bindFavArch(host) {
  const fa = host.querySelector(".fav-arch");
  if (!fa || fa._bound) return;   // переиспользованная строка уже с обработчиками
  fa._bound = true;
  fa.ontoggle = () => { if (fa.open !== state.favArchOpen) { state.favArchOpen = fa.open; renderList(false); } };
  fa.querySelectorAll(".card").forEach((el) => {
    const open = () => { sheetOpenerId = null; openArch(el.dataset.id); };
    el.onclick = (e) => {
      const h = e.target.closest?.(".card-hide");
      if (h) { e.stopPropagation(); return toggleHide(h.dataset.hide); }
      const fv = e.target.closest?.(".card-fav");
      if (fv) { e.stopPropagation(); return toggleFavorite(fv.dataset.fav); }
      open();
    };
    el.onkeydown = (e) => {
      if (e.target === el && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(); }
    };
  });
}

function paintWindow() {
  const host = $("#list");
  const total = state.shown.length;
  // renderList() уже показал сообщение «Ничего не найдено» — не затираем его
  // распорками пустого окна на каждый скролл/вкладку/сворачивание списка
  if (total === 0) return;
  const first = Math.max(0, Math.floor(host.scrollTop / rowH) - OVERSCAN);
  const fit = Math.ceil(host.clientHeight / rowH) + OVERSCAN * 2;
  const last = Math.min(total, first + fit);

  const padTop = first * rowH;
  const padBottom = Math.max(0, (total - last) * rowH);
  // innerHTML на скроллящемся контейнере на миг опустошает его, и браузер клампит scrollTop к
  // 0 — ниже возвращаем как было, чтобы перерисовка не листала список.
  const keepScroll = host.scrollTop;
  // Карточки с неизменной разметкой переиспользуем как есть: иначе <img> создавались бы заново
  // на каждый скролл, и на телефоне фото моргали бы
  const prev = new Map();
  host.querySelectorAll(":scope > .card").forEach((el) => prev.set(el.dataset.id, el));
  const tpl = document.createElement("template");
  const nodes = state.shown.slice(first, last).map((a) => {
    const html = cardHtml(a), el = prev.get(a.id);
    if (el && el._html === html) return el;
    tpl.innerHTML = html;
    const fresh = tpl.content.firstElementChild;
    fresh._html = html;
    return fresh;
  });
  tpl.innerHTML = `<div style="height:${padTop}px;flex:none"></div>`;
  const top = tpl.content.firstElementChild;
  tpl.innerHTML = `<div style="height:${padBottom}px;flex:none"></div>`;
  const bottom = tpl.content.firstElementChild;
  // Строка снятых из «Избранного» — тоже переиспользуем, иначе её фото моргали бы
  const archHtml = favArchHtml();
  const prevArch = host.querySelector(":scope > .fav-arch");
  let arch = null;
  if (archHtml) {
    if (prevArch && prevArch._html === archHtml) arch = prevArch;
    else { tpl.innerHTML = archHtml; arch = tpl.content.firstElementChild; arch._html = archHtml; }
  }
  host.replaceChildren(top, ...nodes, bottom, ...(arch ? [arch] : []));
  host.scrollTop = keepScroll;
  bindFavArch(host);

  // Опекуна фокуса (куда вернуть фокус при закрытии шторки) ставим ЗДЕСЬ —
  // ДО любого вызова select()/pickCompare(), которые сами дёргают paintWindow()
  // и этим рвут фокус на исходном элементе (innerHTML пересобирает DOM). Если
  // сохранить document.activeElement уже ПОСЛЕ этой перерисовки — там будет body.
  const captureOpener = (el) => { if ($("#sheet").hidden) sheetOpenerId = el.dataset.id; };

  host.querySelectorAll(":scope > .card").forEach((el) => {
    el.onclick = (e) => {
      // Кнопка сравнения внутри карточки: не даём клику всплыть и открыть шторку
      const c = e.target.closest?.(".card-cmp");
      if (c) { e.stopPropagation(); captureOpener(el); return pickCompare(c.dataset.cmp); }
      const h = e.target.closest?.(".card-hide");
      if (h) { e.stopPropagation(); return toggleHide(h.dataset.hide); }
      const fv = e.target.closest?.(".card-fav");
      if (fv) { e.stopPropagation(); return toggleFavorite(fv.dataset.fav); }
      captureOpener(el);
      select(el.dataset.id, true);
    };
    // Клавиатура: карточка — тоже кнопка (role="button" tabindex="0" в cardHtml).
    // e.target !== el — чтобы Enter/Space на вложенных «Сравнить»/«Скрыть»
    // (у них есть родной click от Enter/Space) не открывали ЕЩЁ и карточку
    el.onkeydown = (e) => {
      if (e.target !== el) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        captureOpener(el);
        select(el.dataset.id, true);
      }
    };
  });

  // Первая отрисовка даёт настоящую высоту — перерисовываем с ней один раз
  if (measureRow(host)) paintWindow();
}

/* ── Чёрный список и повторы объявлений ───────────────────────────────────────
 * Агентства размножают одно и то же объявление (2.scoring… 1.scraper/db.py, mark_offer_duplicates):
 * видимой остаётся одна карточка, остальные лежат в её поле dp. Скрыть квартиру
 * значит скрыть ГРУППУ: ключ — a.g (общий для всех повторов), а не id карточки, иначе
 * при смене «главной» скрытая квартира вернулась бы в выдачу под другим номером.
 * Список живёт в localStorage этого браузера; из бота он приезжает параметром ?hide=. */
const hideKey = (a) => a.g || a.id;

/* Живой счётчик на кнопке профиля — пересечение сохранённых ключей с квартирами, которые
 * сейчас есть: снятые с продажи остаются ключом в localStorage (вдруг вернутся), но в списке
 * их не видно, и сырое число ключей с ним расходилось бы. */
function _liveCount(keySet, keyFn) {
  if (!keySet.size) return 0;
  let n = 0;
  for (const a of state.all) if (keySet.has(keyFn(a))) n++;
  return n;
}

function saveHidden() {
  try { localStorage.setItem("wf_hidden", JSON.stringify([...state.hidden])); } catch {}
}

/* Список целиком из хранилища, а не «добавить к своему»: другая вкладка или бот могли снять отметку, и старая
 * копия вернула бы её (B-1651, B-1659). Перед каждым изменением — тоже: меняем одну квартиру, а не весь список. */
function loadSet(set, key) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]").map(String);
    set.clear();
    saved.forEach((k) => set.add(k));
  } catch {}
}
const loadHidden = () => loadSet(state.hidden, "wf_hidden");

/* Пункт «Скрытые» в меню профиля (#menu-hidden в app.html): счётчик и «нажатое» состояние. */
function hiddenTagRefresh() {
  const b = $("#menu-hidden");
  if (!b) return;
  const n = _liveCount(state.hidden, hideKey);
  const badge = b.querySelector(".menu-badge");
  badge.hidden = n === 0;
  badge.textContent = String(n);
  b.setAttribute("aria-pressed", String(state.showHidden));
  refreshProfileDot();
  // То же переключение — ссылкой у счётчика над списком
  const c = $("#count-hidden");
  if (c) {
    c.hidden = (n === 0 && !state.showHidden) || state.onlyFav;
    c.dataset.n = String(n);
    c.title = tr(state.showHidden ? "cnt_back_t" : "cnt_hidden_t");
    c.setAttribute("aria-pressed", String(state.showHidden));
    fitCountHidden();
  }
}

// Счётчики избранного и скрытых над списком: значок и число
function fitCountHidden() {
  const c = $("#count-hidden"), f = $("#count-fav"), head = c?.parentElement;
  if (!head) return;
  const n = nf.format(Number(c.dataset.n || 0)), nfav = nf.format(Number(f?.dataset.n || 0));
  // контурные значки вместо эмодзи: сердце — как на карточке, скрытые — перечёркнутый глаз
  if (!c.hidden) {
    c.classList.toggle("ds-chip", state.showHidden);
    c.innerHTML = state.showHidden ? esc(tr("cnt_back")) : `${EYE_OFF}<span>${n}</span>`;
    c.setAttribute("aria-label", state.showHidden ? tr("cnt_back") : tr("cnt_hidden_a")(n));
  }
  if (f && !f.hidden) {
    f.classList.toggle("ds-chip", state.onlyFav);
    f.innerHTML = state.onlyFav ? esc(tr("cnt_back")) : `${HEART(false).replace('width="16" height="16"', 'width="14" height="14"')}<span>${nfav}</span>`;
    f.setAttribute("aria-label", state.onlyFav ? tr("cnt_back") : tr("cnt_fav_a")(nfav));
  }
}

/* ── Избранное ────────────────────────────────────────────────────────────────
 * Та же архитектура, что у скрытых: ключ a.g || a.id, localStorage этого браузера. Ничего не
 * фильтрует само — закладка. Избранное и скрытое исключают друг друга (toggle*, синхронизация). */
const favKey = (a) => a.g || a.id;

function saveFavorites() {
  try { localStorage.setItem("wf_fav", JSON.stringify([...state.favorites])); } catch {}
}

const loadFavorites = () => loadSet(state.favorites, "wf_fav");

/* Отметили или написали заметку в другой вкладке — здесь то же */
function watchOtherTabs() {
  window.addEventListener("storage", (e) => {
    if (e.key === "wf_fav" || e.key === "wf_hidden") {
      loadFavorites(); loadHidden();
      if (!state.all.length) return;
      if (state.showHidden && !state.hidden.size) state.showHidden = false;
      if (state.onlyFav && !state.favorites.size) state.onlyFav = false;
      apply(false); hiddenTagRefresh(); favTagRefresh();
      const open = state.activeId && findApt(state.activeId);
      if (open) refreshSheetActions(open);
    } else if (e.key === "wf_notes") {
      loadNotesFromTabs();
      if (state.all.length) paintWindow();
    } else if (e.key === "wf_places" && JSON.stringify(storedPlaces()) !== JSON.stringify(state.places)) {
      state.places = storedPlaces();          // иначе правка здесь вернула бы удалённое там (B-1753)
      renderPlaces();
      if (state.all.length) refreshPlaceTimes();
    }
  });
}

/* Заметки других вкладок: по каждой квартире — более свежая правка */
function loadNotesFromTabs() {
  try {
    for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem("wf_notes") || "{}")))
      if (!state.notes[k] || (state.notes[k].at || 0) < (v.at || 0)) state.notes[k] = v;
  } catch {}
}

/* Переразмещённая квартира (продавец снял и выставил заново — у Otodom новый
 * id, db.link_relisted) несёт старые ключи в a.ak: избранное и скрытое
 * переходят на её новый ключ. Старые ключи не удаляем — их знает бот. */
/* Все ключи, под которыми квартира могла быть отмечена: свой id, старые (ak) и id повторов и
 * бывших повторов (gm) — те же, что у бота (0.common/flat_keys.py). */
const altKeys = (a) => [a.id, ...(a.ak || []), ...(a.gm || [])];

function relistCarry() {
  let fav = false, hid = false;
  const toBot = [], favToBot = [];
  for (const a of state.all) {
    if (!a.ak && !a.gm && !a.g) continue;
    const keys = altKeys(a);
    // скрытая (по любому ключу) в избранное не переносится; перенесённое — и боту
    const isHid = [hideKey(a), ...keys].some((k) => state.hidden.has(k));
    if (!isHid && !state.favorites.has(favKey(a)) && keys.some((k) => state.favorites.has(k))) {
      state.favorites.add(favKey(a)); fav = true; favToBot.push(favKey(a));
    }
    if (!state.hidden.has(hideKey(a)) && !state.favorites.has(favKey(a)) && keys.some((k) => state.hidden.has(k))) {
      state.hidden.add(hideKey(a)); hid = true; toBot.push(hideKey(a));
    }
    // заметка и «Посещённая» под любым прежним ключом переезжают на текущий ключ карточки
    // заметку удалили под текущим ключом (пустая со временем) — старая под прежним её не возвращает (B-1661)
    const noteNow = state.notes[favKey(a)];
    const oldNote = !noteNow?.t && keys.map((k) => state.notes[k]).find((n) => n?.t && (n.at || 0) > (noteNow?.at || 0));
    if (oldNote) { state.notes[favKey(a)] = oldNote; try { localStorage.setItem("wf_notes", JSON.stringify(state.notes)); } catch {} }
    const oldVis = !state.visited?.[favKey(a)] && keys.map((k) => state.visited?.[k]).find((v) => v?.v);
    if (oldVis) { state.visited[favKey(a)] = oldVis; try { localStorage.setItem("wf_visited", JSON.stringify(state.visited)); } catch {} }
  }
  if (fav) { saveFavorites(); pushLists({ favorites: favToBot }); }
  if (hid) { saveHidden(); pushLists({ hidden: toBot }); }   // новый ключ — и боту
}

/* ── Сортировка списка ───────────────────────────────────────────────────────
 * Помнится в localStorage (wf_sort) и пишется в адрес (?sort=, кроме дефолтной
 * «p») — syncUrl; ?sort= из ссылки главнее сохранённой (readUrl). */
const _SORT_VALUES = new Set(["p", "-p", "-sc", "ppm", "-a", "-seen", "-hid"]);

function saveSort() {
  try { localStorage.setItem("wf_sort", state.sort); } catch {}
}

function loadSort() {
  try {
    const v = localStorage.getItem("wf_sort");
    if (v && _SORT_VALUES.has(v)) state.sort = v;
  } catch {}
}

/* Пункт «Избранное» в меню профиля (#menu-fav). */
function favTagRefresh() {
  const b = $("#menu-fav");
  if (!b) return;
  const n = _liveCount(state.favorites, favKey);
  const badge = b.querySelector(".menu-badge");
  badge.hidden = n === 0;
  badge.textContent = String(n);
  b.setAttribute("aria-pressed", String(state.onlyFav));
  refreshProfileDot();
  const c = $("#count-fav");
  if (c) {
    c.hidden = (n === 0 && !state.onlyFav) || state.showHidden;
    c.dataset.n = String(n);
    c.title = tr(state.onlyFav ? "cnt_fav_back_t" : "cnt_fav_t");
    c.setAttribute("aria-pressed", String(state.onlyFav));
    fitCountHidden();
  }
}

/* Точка-индикатор на кнопке профиля: есть что показать (избранное и/или скрытые), даже когда
 * меню закрыто. Живой счётчик (_liveCount): всё снятое с продажи — точка не горит. */
function refreshProfileDot() {
  const dot = $("#profile-dot");
  if (dot) dot.hidden = !(_liveCount(state.favorites, favKey) || _liveCount(state.hidden, hideKey));
}

let toastTimer = 0;
function toast(text, undo) {
  let t = $("#toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast"; t.setAttribute("role", "status");
    document.body.appendChild(t);
  }
  t.innerHTML = `<span>${esc(text)}</span>${undo ? `<button type="button">${esc(tr("undo"))}</button>` : ""}`;
  t.hidden = false;
  if (undo) t.querySelector("button").onclick = () => { undo(); t.hidden = true; };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

/* Иконки скрыть/избранное в шапке открытой карточки: карточка не перерисовывается целиком
 * (сбросились бы фокус, скролл, раскрытые <details>) — правим точечно. */
function refreshSheetActions(a) {
  if (state.activeId !== a.id) return;
  const isFav = state.favorites.has(favKey(a));
  const isHidden = state.hidden.has(hideKey(a));
  const favIcon = $("#sheet-fav-icon");
  if (favIcon) {
    favIcon.innerHTML = HEART(isFav); favIcon.classList.toggle("on", isFav);
    favIcon.title = tr(isFav ? "unfav_t" : "fav_t");
    favIcon.setAttribute("aria-label", tr(isFav ? "unfav" : "fav"));
  }
  const hideIcon = $("#sheet-hide-icon");
  if (hideIcon) {
    hideIcon.innerHTML = HIDE_ICON(isHidden, true);
    hideIcon.title = tr(isHidden ? "unhide_t" : "hide_t");
    hideIcon.setAttribute("aria-label", tr(isHidden ? "unhide" : "hide"));
  }
}

/* «Отменить» возвращает обе отметки такими, какими они были до нажатия (B-1650): сердечко на скрытой снимает «скрыта», и
 * повторное нажатие его не вернуло бы. fav, hid — ключи квартиры, стоявшие до нажатия. */
function restoreMarks(id, fav, hid) {
  const a = findApt(id);
  if (!a) return;
  loadHidden(); loadFavorites();
  const keys = [...new Set([favKey(a), hideKey(a), ...altKeys(a)])];
  const put = (set, was) => {
    const del = keys.filter((x) => set.has(x) && !was.includes(x)), add = was.filter((x) => !set.has(x));
    del.forEach((x) => set.delete(x)); add.forEach((x) => set.add(x));
    return [add, del];
  };
  const [fa, fd] = put(state.favorites, fav), [ha, hd] = put(state.hidden, hid);
  saveHidden(); saveFavorites();
  const ch = { favorites: fa, unfavorites: fd, hidden: ha, unhidden: hd };
  pushLists(Object.fromEntries(Object.entries(ch).filter(([, v]) => v.length)));
  if (state.showHidden && !state.hidden.size) state.showHidden = false;
  if (state.onlyFav && !state.favorites.size) state.onlyFav = false;
  apply(false);
  hiddenTagRefresh(); favTagRefresh(); refreshSheetActions(a);
}
/* Ключи квартиры, под которыми она сейчас в избранном и в скрытых */
const marksOf = (a) => {
  const keys = [...new Set([favKey(a), hideKey(a), ...altKeys(a)])];
  return [keys.filter((x) => state.favorites.has(x)), keys.filter((x) => state.hidden.has(x))];
};

function toggleHide(id) {
  const a = findApt(id);
  if (!a) return;
  loadHidden(); loadFavorites();
  const was0 = marksOf(a);
  const k = hideKey(a);
  // по ЛЮБОМУ ключу квартиры (повтор/переразмещение)
  const wasHidden = [k, ...altKeys(a)].some((x) => state.hidden.has(x));
  // вернуть — снять ВСЕ ключи квартиры, иначе relistCarry снова скроет её по старому
  const unKeys = wasHidden ? [k, ...altKeys(a)].filter((x) => state.hidden.delete(x) || x === k) : [];
  if (!wasHidden) state.hidden.add(k);
  // скрыть — значит, не в избранном
  const unFavKeys = wasHidden ? [] : [favKey(a), ...altKeys(a)].filter((x) => state.favorites.delete(x));
  const unfav = unFavKeys.length > 0;
  saveHidden();
  if (unfav) { saveFavorites(); favTagRefresh(); }
  pushLists(wasHidden ? { unhidden: [...new Set(unKeys)] } : { hidden: [k], ...(unfav ? { unfavorites: [...new Set(unFavKeys)] } : {}) });
  // в режиме «Скрытые» после возврата последней квартиры выходим из режима — иначе пустой экран
  if (state.showHidden && !state.hidden.size) state.showHidden = false;
  // скрытие не подбрасывает список в начало (resetScroll=false): самое частое действие при
  // просмотре длинного списка
  apply(false);
  hiddenTagRefresh();
  refreshSheetActions(a);
  toast(tr(wasHidden ? "unhid_toast" : "hid_toast"),
        () => restoreMarks(id, ...was0));
}

function toggleFavorite(id) {
  const a = findApt(id);
  if (!a) return;
  loadHidden(); loadFavorites();
  const was0 = marksOf(a);
  const k = favKey(a);
  const was = [k, ...altKeys(a)].some((x) => state.favorites.has(x));
  // убрать — снять ВСЕ ключи квартиры, иначе relistCarry вернёт её в избранное
  const unFav = was ? [k, ...altKeys(a)].filter((x) => state.favorites.delete(x) || x === k) : [];
  if (!was) state.favorites.add(k);
  const unKeys = was ? [] : [hideKey(a), ...altKeys(a)].filter((x) => state.hidden.delete(x));
  const unhid = unKeys.length > 0;
  saveFavorites();
  if (unhid) { saveHidden(); hiddenTagRefresh(); }
  pushLists(was ? { unfavorites: [...new Set(unFav)] } : { favorites: [k], ...(unhid ? { unhidden: unKeys } : {}) });
  // «только избранное» без единого избранного показывало бы пустой список
  if (state.onlyFav && !state.favorites.size) state.onlyFav = false;
  apply(false);   // не прыгать наверх — та же причина, что у toggleHide выше
  favTagRefresh();
  // apply() мог закрыть шторку сам (если «только избранное» и мы его только что
  // убрали) — refreshSheetActions сама проверяет state.activeId, ничего лишнего
  refreshSheetActions(a);
  toast(tr(was ? "unfav_toast" : "fav_toast"),
        () => restoreMarks(id, ...was0));
}

/* Когда квартиру последний раз проверяли на Otodom. Снятая с продажи находится ревизией
 * с задержкой (порядка суток и больше), поэтому давность показываем и предупреждаем, если
 * она большая. В базе только ДЕНЬ проверки (scraped_at — DATE), часы недоступны. */
const STALE_DAYS = 3;
function checkedText(a) {
  if (!a.ck) return "—";
  const days = Math.max(0, Math.round((Date.now() - new Date(a.ck + "T00:00:00").getTime()) / 86400000));
  const txt = days === 0 ? tr("today") : days === 1 ? tr("yesterday") : tr("ago_d")(days);
  return days >= STALE_DAYS ? `⚠ ${txt} · ${tr("stale_hint")}` : txt;
}

/* Плашка «+N дублей» в карточке списка */
/** Объявление с OLX (1.scraper/olx.py): только собственники, которых нет на Otodom */
const isOlx = (u) => /^https:\/\/www\.olx\.pl\//.test(u || "");

function dupNote(a) {
  return a.dp?.length ? `<div class="dup-note">${esc(tr(a.sr === 2 ? "dup_note_jk" : a.sr ? "dup_note_series" : "dup_note")(a.dp.length))}</div>` : "";
}

/* Блок повторов в шторке: диапазон цен и ссылка на каждое объявление */
function dupsHtml(a) {
  if (!a.dp?.length) return "";
  const prices = [a.p, ...a.dp.map((d) => d[1])].filter((v) => v != null);
  const range = prices.length ? `${nf.format(Math.min(...prices))} – ${nf.format(Math.max(...prices))} zł` : "";
  // Ряд соседних квартир одной планировки (export: sr) — у каждой строки площадь и этаж,
  // список по площади
  const series = !!a.sr;
  const m2 = (v) => v == null ? "" : `${v.toLocaleString(LANG === "pl" ? "pl-PL" : "ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${tr("m2")}`;
  const flr = (f) => f == null ? "" : `${tr("fl_short")} ${f}`;
  // у ряда продавец обычно один — пишем его раз под списком, а не в каждой строке
  const sellers = [...new Set(a.dp.map((d) => [LABEL.ut[d[2]], d[3]].filter(Boolean).join(" · ")))];
  const oneSeller = series && sellers.length === 1;
  const items = a.dp.map(([u, p, ut, ag, seen, ar, fl]) => `<li>
      ${series ? `<span class="dup-m2">${esc([m2(ar), flr(fl)].filter(Boolean).join(" · "))}</span>` : ""}
      <a href="${esc(safeUrl(u))}" target="_blank" rel="noopener">${money(p)}</a>
      <span>${oneSeller ? "" : esc([LABEL.ut[ut], ag, isOlx(u) ? "OLX" : null].filter(Boolean).join(" · "))}${seen ? `${oneSeller ? "" : " · "}${esc(fmtDate(seen))}` : ""}</span></li>`).join("");
  const areas = series ? [a.a, ...a.dp.map((d) => d[5])].filter((v) => v != null) : [];
  const areaRange = areas.length ? ` · ${m2(Math.min(...areas)).replace(` ${tr("m2")}`, "")}–${m2(Math.max(...areas))}` : "";
  return `<details class="dups${series ? " dups--series" : ""}"><summary>${esc(tr(a.sr === 2 ? "dups_jk" : series ? "dups_series" : "dups_t")(a.dp.length))}${areaRange}${range ? ` · ${range}` : ""}</summary>
      <ul>${items}</ul><small>${oneSeller ? `${esc(sellers[0])}. ` : ""}${esc(tr(a.sr === 2 ? "dup_jk_hint" : series ? "dup_series_hint" : "dup_hint"))}</small></details>`;
}

/* Шум квартиры: МАКСИМУМ по всем слоям (дороги, ж/д, трамвай, промышленность,
 * самолёты), см. 2.scoring/noise.py. nl — нижняя граница полосы Lden (55/60/65/70/75),
 * 0 = тихо. Показываем полосу («65–69 дБ», «75+ дБ») и источник максимума. */
/** «≈ 30 800 zł (2%) — не указана, уточнить» / «нет — продаёт хозяин» (cm, cms из export.py) */
function commText(a) {
  const why = tr("comm_s")[a.cms];
  if (!a.cm) return `${tr("c_none")}${why ? ` — ${why}` : ""}`;
  const pct = String(a.cm).replace(".", ",");
  return `${a.cmz ? `≈\u00a0${nf.format(a.cmz)} zł (${pct}%)` : `${pct}%`}${why ? ` — ${why}` : ""}`;
}

function noiseText(a) {
  if (a.nl == null) return "—";
  // Источник — до ветвления по громкости (известен и у тихих размеченных точек). 0 — «до 45 дБ»;
  // нет данных — null («—»).
  const src = a.ns ? ` · ${tr("ns_" + a.ns)}` : "";
  if (a.nl === 0) return `${tr("noise_lt")}${src}`;
  return `${noiseBand(a.nl)} ${tr("db")}${src}`;
}

// ── Карта ───────────────────────────────────────────────────────────────────
/* Карта — MapLibre GL (векторные плитки OpenFreeMap, без ключа): рисует на видеокарте, зум
 * плавный, подписи чёткие на любом масштабе. Подложка — Bright+ (Bright, у которого значки и
 * подписи на ступень зума раньше и номера домов с z16); тёмная тема — своя палитра (darkStyle).
 *
 * Модуль грузится динамически: CDN не ответил — список квартир работает, на месте карты —
 * понятное сообщение. Свои слои (квартиры, снятые, линии, остановки, шум, воздух, изохроны)
 * рисуются поверх подложки; при смене темы стиль меняется целиком, и они добавляются заново
 * (addOwnLayers на style.load). */
const WMS = "https://wms.um.warszawa.pl/serwis";
// источник шума → часть имени слоя WMS: HALAS_<имя>_<LDWN|LN>_2022
const NOISE_SRC = { road: "DROGOWY", rail: "KOLEJOWY", air: "LOTNICZY", tram: "TRAMWAJOWY", industry: "PRZEMYSLOWY" };
// палитра карты города, от тихого к громкому (цвета сверены по картинке слоя)
const NOISE_BANDS = [[45, "#ffff00"], [50, "#ffbf0f"], [55, "#fc8a1e"], [60, "#fd5805"], [65, "#de3e3e"], [70, "#b17ed9"],
                     [75, "#03abe2"]].map(([db, color]) => [noiseBand(db), color]);

const MAPLIBRE_JS = "https://unpkg.com/maplibre-gl@6.11.0/dist/maplibre-gl.mjs";
const OFM_STYLE = "https://tiles.openfreemap.org/styles/bright";
let ml = null;              // модуль maplibre-gl
let mapReady = false;       // стиль загружен и свои слои добавлены
let linkCardId = null;      // открыта по ссылке ?card= — фильтр её не закрывает (см. apply)
let sheetCardId = null;     // открытая карточка — в адресе как ?card=
let sheetUrlKeep = null;    // служебные параметры адреса (iso, t, lang, report), пока в нём только карточка
let cardFly = null;         // id из ?card=, к которому подлететь, когда карта будет готова
const styleCache = {};      // "light" | "dark" → объект стиля
let firstLabel = null;      // id первого слоя подписей подложки — шум/воздух/изохроны кладём под него

/* Bright+: значки и подписи на ступень зума раньше, номера домов с z16 */
function brightPlus(st) {
  const z = { poi_r1: 14, poi_r7: 15, poi_r20: 16, "highway-name-minor": 14, "highway-name-path": 15 };
  st.layers.forEach((l) => { if (z[l.id] != null) l.minzoom = z[l.id]; });
  // подписи — польское название (name:latin — английское); значки номеров дорог убраны — их
  // картинок в стиле нет
  st.layers = st.layers.filter((l) => !/shield/.test(l.id));
  st.layers.forEach((l) => {
    const tf = l.layout?.["text-field"];
    if (tf && JSON.stringify(tf).includes("name:latin")) l.layout["text-field"] = ["coalesce", ["get", "name:pl"], ["get", "name"]];
  });
  const at = st.layers.findIndex((l) => l.id === "poi_r20");
  st.layers.splice(at < 0 ? st.layers.length : at, 0, {
    id: "housenumber", type: "symbol", source: "openmaptiles", "source-layer": "housenumber", minzoom: 16,
    layout: { "text-field": ["get", "housenumber"], "text-font": ["Noto Sans Regular"], "text-size": 10 },
    paint: { "text-color": "#8a8580", "text-halo-color": "#ffffff", "text-halo-width": 1 },
  });
  return st;
}

/* Тёмная Bright+: у Bright тёмного варианта нет, а юзер живёт в тёмной теме.
 * Каждый цвет стиля (в т.ч. внутри выражений) — инверсия светлоты с сохранением
 * оттенка: вода остаётся синей, парки зелёными, белые подписи становятся светлыми
 * на тёмном. Насыщенность чуть ниже — тёмная карта не должна «светиться». */
const NAMED = { white: "#ffffff", black: "#000000", transparent: "rgba(0,0,0,0)" };
function parseColor(s) {
  s = NAMED[s] || s;
  let m = /^#([0-9a-f]{3,8})$/i.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/i.exec(s);
  if (m) { const p = m[1].split(",").map((x) => parseFloat(x)); return [p[0], p[1], p[2], p[3] ?? 1]; }
  m = /^hsla?\(([^)]+)\)$/i.exec(s);
  if (m) {
    const p = m[1].split(",").map((x) => parseFloat(x));
    const [h, sat, l] = [p[0] / 360, p[1] / 100, p[2] / 100];
    const q = l < .5 ? l * (1 + sat) : l + sat - l * sat, pp = 2 * l - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? pp + (q - pp) * 6 * t : t < .5 ? q : t < 2 / 3 ? pp + (q - pp) * (2 / 3 - t) * 6 : pp; };
    return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255, p[3] ?? 1];
  }
  return null;
}
/* Тёмная Bright+ — своя холодная графитовая палитра. Цвет светлой схемы подсказывает роль
 * (вода, зелень, дорога, подпись) и порядок светлоты; оттенок задаём сами:
 *   земля — графит с лёгкой синевой (11–14%), здания чуть светлее;
 *   зелень — едва заметно зеленее земли; вода — глубокая синяя;
 *   улицы — серые, главные дороги светлее; подписи — светло-серые. */
function hsl(s) {
  const c = parseColor(s);
  if (!c) return null;
  const [r, g, b] = c.map((v, i) => i < 3 ? v / 255 : v);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0, sat = 0;
  if (d) {
    sat = l > .5 ? d / (2 - mx - mn) : d / (mx + mn);
    h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, sat, l, c[3]];
}
const isBlue = (h, sat) => sat > .15 && h >= 185 && h <= 250;
const isGreen = (h, sat) => sat > .12 && h >= 60 && h <= 170;
const hslStr = (h, s_, l, a) => `hsla(${Math.round(h)},${Math.round(s_ * 100)}%,${Math.round(l * 100)}%,${a})`;
function darkColor(s, role) {
  const c = hsl(s);
  if (!c) return s;
  const [h, sat, l, a] = c;
  if (role === "halo") return hslStr(220, .12, .09, a);
  if (role === "text") return isBlue(h, sat) ? hslStr(210, .45, .68, a)
    : sat > .3 ? hslStr(h, sat * .45, .72, a) : hslStr(220, .08, .12 + .72 * (1 - l), a);
  if (role === "line") {
    if (isBlue(h, sat)) return hslStr(212, .4, .24, a);                 // реки, каналы
    if (sat > .3 && h >= 20 && h <= 65) return hslStr(220, .06, .37 + .08 * (l - .5), a);  // главные дороги — светлее улиц, без бежевого
    return hslStr(220, .07, .17 + .14 * l, a);                         // улицы, обводки, пути
  }
  if (isBlue(h, sat)) return hslStr(212, .45, .18 + .05 * (1 - l), a);   // вода
  if (isGreen(h, sat)) return hslStr(160, .1, .125 + .04 * (1 - l), a);  // парки, леса, газоны — едва зелёные
  return hslStr(220, .1, .1 + .09 * (1 - l), a);                        // земля, застройка, здания
}
/* Светлая подложка приглушённая: оранжевые дороги и бежевая застройка Bright спорили бы с
 * точками рейтинга. Дороги — белые с серой каймой, земля — нейтрально-серая, зелень и вода —
 * мягче. */
function lightColor(s, role) {
  const c = hsl(s);
  if (!c) return s;
  const [h, sat, l, a] = c;
  if (role === "halo") return s;
  if (role === "text") return sat > .3 && !isBlue(h, sat) ? hslStr(h, sat * .35, Math.min(l, .4), a) : s;
  if (role === "line") {
    if (isBlue(h, sat)) return hslStr(205, .35, .78, a);
    if (sat > .3 && h >= 15 && h <= 65) return l > .62 ? hslStr(0, 0, 1, a) : hslStr(210, .1, .8, a);
    return s;
  }
  if (isBlue(h, sat)) return hslStr(205, .4, .84, a);
  if (isGreen(h, sat)) return hslStr(130, Math.min(sat, .22), Math.max(l, .86), a);
  if (sat > .25 && (h < 60 || h > 300)) return hslStr(h, .25, Math.max(l, .9), a);   // промзона, больницы — едва тонированы
  return hslStr(210, .08, Math.max(.93, Math.min(l + .03, .97)), a);
}
/* Перекраска стиля подложки: каждый цвет слоя — через colorFn(цвет, роль), роль — по свойству. */
function recolorStyle(st, colorFn) {
  const walk = (v, role) => typeof v === "string" ? (parseColor(v) ? colorFn(v, role) : v)
    : Array.isArray(v) ? v.map((x) => walk(x, role)) : v;
  st.layers.forEach((l) => {
    if (!l.paint) return;
    const water = /water|river|ocean|lake/.test(l.id);
    l.paint = Object.fromEntries(Object.entries(l.paint).map(([k, v]) => {
      const role = /halo-color$/.test(k) ? "halo" : /^(text|icon)-/.test(k) ? "text"
        : k.startsWith("line-") && !water ? "line" : "fill";
      return [k, walk(v, role)];
    }));
  });
  return st;
}
const lightStyle = (st) => recolorStyle(st, lightColor);
const darkStyle = (st) => recolorStyle(st, darkColor);

/* Свои цвета (линии, остановки, снятые) — с контрастом к подложке не ниже 4:1 (WCAG) в обеих
 * темах: в тёмной светлоту поднимаем, в светлой — опускаем. Фон — самый частый под точками:
 * графит (тёмная) и застройка #eae5e0 (светлая). */
function onMap(c) {
  const dark = currentTheme() === "dark";
  const x = hsl(c);
  if (!x) return c;
  const [h, sat, l0, a] = x;
  const s2 = dark ? Math.max(sat, .45) : sat;
  const rgb = (L) => {   // hsl → [r,g,b] 0..1
    const q = L < .5 ? L * (1 + s2) : L + s2 - L * s2, p = 2 * L - q;
    const f = (t) => { t = (t % 1 + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return [f(h / 360 + 1 / 3), f(h / 360), f(h / 360 - 1 / 3)];
  };
  const lum = ([r, g, b]) => [r, g, b].map((v) => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((acc, v, i) => acc + v * [.2126, .7152, .0722][i], 0);
  const bg = lum(dark ? [.0945, .1035, .1155] : [.918, .898, .878]);
  const ratio = (L) => { const v = lum(rgb(L)); return (Math.max(v, bg) + .05) / (Math.min(v, bg) + .05); };
  let L = l0;
  if (dark) while (L < .9 && ratio(L) < 4) L += .02;
  else while (L > .1 && ratio(L) < 4) L -= .02;
  return L === l0 ? c : hslStr(h, s2, L, a);
}

async function loadStyle(theme) {
  if (!styleCache.light) {
    const st = brightPlus(await fetch(OFM_STYLE).then((r) => r.json()));
    styleCache.dark = darkStyle(structuredClone(st));   // тёмная — от исходных цветов (роли по оттенку)
    styleCache.light = lightStyle(st);
  }
  return structuredClone(styleCache[theme] || styleCache.light);
}

/* Смена темы сайта → смена подложки без перезагрузки страницы. Свои слои
 * вернутся сами (style.load → addOwnLayers). */
function applyMapTheme(theme) {
  if (!map) return;
  loadStyle(theme).then((st) => { mapReady = false; map.setStyle(st, { diff: false }); })
    .catch((e) => console.warn("Стиль карты не загрузился — остаётся прежний", e));
}

// точки квартир: на тёмной — светлее акцента сайта, на светлой — акцент с контрастом ≥ 4:1 (onMap)
const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const accentColor = () => currentTheme() === "dark" ? cssVar("--map-accent") : onMap(cssVar("--map-accent"));
const fc = (features) => ({ type: "FeatureCollection", features });
const pt = (lon, lat, props = {}) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: props });

function initMap() {
  initMapAsync().catch((e) => {
    console.error("Карта не загрузилась", e);
    const box = $("#map");
    if (box) box.innerHTML = `<div class="map-err">${esc(tr("map_err"))}</div>`;
  });
}

async function initMapAsync() {
  const mod = await import(MAPLIBRE_JS);
  ml = mod.default ?? mod;
  const style = await loadStyle(currentTheme());
  map = new ml.Map({
    container: "map", style, center: [21.01, 52.23], zoom: 11, maxZoom: 19,
    attributionControl: { compact: true },
    dragRotate: false, pitchWithRotate: false, touchPitch: false,   // 3D и поворот юзеру не нужны
    locale: { "NavigationControl.ZoomIn": tr("map_zoom_in"), "NavigationControl.ZoomOut": tr("map_zoom_out") },
  });
  window.__wfmap = map;      // для проверок (playwright, design_check): двигать карту из теста
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation?.();
  map.addControl(new ml.NavigationControl({ showCompass: false }), "bottom-right");
  // «Что рядом»: вернуть вид «квартира + объекты» после того, как карту подвинули
  map.addControl({
    onAdd() {
      const box = document.createElement("div");
      box.className = "maplibregl-ctrl maplibregl-ctrl-group near-home"; box.hidden = true;
      box.innerHTML = `<button type="button" title="${esc(tr("near_home"))}" aria-label="${esc(tr("near_home"))}"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="12" cy="12" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2.2" fill="currentColor"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>`;
      box.querySelector("button").onclick = () => { nearObjHot(null); nearObjsPaint(true); };
      return box;
    }, onRemove() {},
  }, "top-left");   // справа карту закрывает шторка карточки
  // легенда цвета точек и «загружаем» до первой отрисовки
  const mbox = document.getElementById("map");
  if (!mbox.querySelector(".map-legend")) {
    const leg = document.createElement("div");
    leg.className = "map-legend maplibregl-ctrl";
    leg.innerHTML = `<span class="ml-t" data-i18n="leg_t">${esc(tr("leg_t"))}</span><span><i class="ml-d ml-hi"></i>${SCORE_COLORS[0]}+</span><span><i class="ml-d ml-mid"></i>${SCORE_COLORS[1]}–${SCORE_COLORS[0] - 1}</span><span><i class="ml-d ml-lo"></i><span data-i18n="leg_lo">${esc(tr("leg_lo"))}</span></span>`;   // data-i18n: смена языка без перезагрузки (07.12.2026)
    // вторая строка — пока на карте «Что рядом» (nearObjsPaint)
    const nl = document.createElement("div");
    nl.className = "ml-near"; nl.hidden = true;
    leg.appendChild(nl);
    map.addControl(boxControl(leg), "bottom-left");   // «Линии» встают над ней, не под неё
    const ld = document.createElement("div");
    ld.className = "map-loading"; ld.id = "map-loading"; ld.textContent = tr("map_loading"); ld.dataset.i18n = "map_loading";
    mbox.appendChild(ld);
  }
  map.on("style.load", addOwnLayers);
  map.once("idle", attribMin);
  map.on("resize", () => legLayout());
  // Клик по карте закрывает панель слоёв (сама панель — вне холста карты, её клики сюда не доходят)
  map.on("click", () => { if (lp?._open) { lp._open = false; lp.render(); } });
  initLegends();
  buildLayerControl();
  initLines();
}

/* Подсказка при наведении (мышь). Одна на всю карту. */
let tip = null;
function hoverTip(layerId, html, opts = {}) {
  map.on("mousemove", layerId, (e) => {
    const f = e.features?.[0];
    if (!f) return;
    map.getCanvas().style.cursor = "pointer";
    const h = html(f, e);
    if (!h) return;
    tip ||= new ml.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: "map-tip", maxWidth: "280px" });
    tip.setLngLat(opts.sticky ? e.lngLat : f.geometry.type === "Point" ? f.geometry.coordinates : e.lngLat).setHTML(h).addTo(map);
    if (opts.cls) tip.addClassName(opts.cls); else tip.removeClassName("rem-tip");
  });
  map.on("mouseleave", layerId, () => { map.getCanvas().style.cursor = ""; tip?.remove(); });
}
let tipsBound = false;

/* Свои источники и слои — после каждой загрузки стиля (старт, смена темы). */
function addOwnLayers() {
  firstLabel = map.getStyle().layers.find((l) => l.type === "symbol")?.id;
  const accent = accentColor();
  const dark = currentTheme() === "dark";
  const add = (src, data) => map.getSource(src) || map.addSource(src, { type: "geojson", data });
  // Границы выбранных районов и их микрорайонов (фильтр «Район»). Серые — без onMap(): в тёмной
  // теме он красит их в синий, и невыбранное не отличалось бы от выбранного
  const areaDark = currentTheme() === "dark";
  const areaGrey = areaDark ? "#8f99a1" : "#56636c";
  add("areas", fc([]));
  map.addLayer({ id: "areas-fill", type: "fill", source: "areas", filter: ["==", ["get", "sel"], 1],
    paint: { "fill-color": accent, "fill-opacity": areaDark ? .18 : .08 } }, firstLabel);
  map.addLayer({ id: "areas-sub-hit", type: "fill", source: "areas", filter: ["==", ["get", "k"], "s"],
    paint: { "fill-color": "#000", "fill-opacity": 0 } }, firstLabel);
  map.addLayer({ id: "areas-sub", type: "line", source: "areas", filter: ["==", ["get", "k"], "s"],
    paint: { "line-color": areaGrey, "line-width": 1, "line-dasharray": [2, 2] } }, firstLabel);
  map.addLayer({ id: "areas-dist", type: "line", source: "areas", filter: ["==", ["get", "k"], "d"],
    paint: { "line-color": accent, "line-width": 2 } }, firstLabel);
  map.addLayer({ id: "areas-label", type: "symbol", source: "areas", filter: ["==", ["get", "k"], "s"],
    layout: { "text-field": ["get", "n"], "text-font": ["Noto Sans Regular"], "text-size": 12,
              "symbol-placement": "point" },
    paint: { "text-color": ["case", ["==", ["get", "sel"], 1], accent, areaGrey],
             "text-halo-color": areaDark ? "#0f1114" : "#ffffff", "text-halo-width": 1.5 } });
  // снизу вверх: (шум, воздух, изохроны — под подписями) → снятые → гало → квартиры → линии → остановки → круг «рядом»
  add("removed", fc([]));
  map.addLayer({ id: "removed", type: "circle", source: "removed", layout: { visibility: "none" },
    paint: { "circle-radius": 4, "circle-color": onMap("#8b8a81"), "circle-opacity": currentTheme() === "dark" ? .7 : .85,
             "circle-stroke-width": 1.5, "circle-stroke-color": currentTheme() === "dark" ? "#0f1114" : "#ffffff" } });
  add("halo", fc([]));
  map.addLayer({ id: "halo", type: "circle", source: "halo",
    paint: { "circle-radius": 15, "circle-color": accent, "circle-opacity": .18, "circle-stroke-width": 2, "circle-stroke-color": accent } });
  add("apts", fc([]));
  map.addLayer({ id: "apts", type: "circle", source: "apts",
    // Все точки одного размера; на весь город мельче, иначе сливаются в пятно
    paint: { "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 14, 6, 17, 7],
             // цвет — рейтинг, те же границы, что у плашки рейтинга (scoreCls)
             "circle-color": ["step", ["get", "sc"], dark ? "#7d8a95" : "#8995a0", SCORE_COLORS[1], dark ? "#f0a94b" : "#d08a1c", SCORE_COLORS[0], dark ? "#4cc38a" : "#16794a"],
             "circle-opacity": .92,
             "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 14, 2],
             "circle-stroke-color": currentTheme() === "dark" ? "#0f1114" : "#fcfcfb" } });
  // цена подписью рядом с точкой — с 14-го зума, когда точки уже не сливаются
  map.addLayer({ id: "apts-price", type: "symbol", source: "apts", minzoom: 14,
    layout: { "text-field": ["get", "pl"], "text-font": ["Noto Sans Bold"], "text-size": 12, "text-offset": [0, -1.15],
              "text-anchor": "bottom", "text-allow-overlap": false, "text-padding": 2 },
    paint: { "text-color": dark ? "#e9eef2" : "#0e1a24", "text-halo-color": dark ? "#161b20" : "#ffffff", "text-halo-width": 2 } });
  add("lines", fc([]));
  /* Обводка линий в цвет темы: поверх шума и воздуха любой цвет линии с какой-то полосой
   * сливается. Белая (светлая тема) или почти чёрная (тёмная) кайма отделяет линию. */
  const caseColor = currentTheme() === "dark" ? "#0f1114" : "#ffffff";
  map.addLayer({ id: "lines-case", type: "line", source: "lines", filter: ["!=", ["get", "t"], "metro_construction"],
    layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": caseColor } });
  map.addLayer({ id: "lines", type: "line", source: "lines", filter: ["!", ["in", ["get", "t"], ["literal", ["metro_construction", "metro_planned", "tram_planned"]]]],
    layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "c"] } });
  map.addLayer({ id: "lines-constr", type: "line", source: "lines", filter: ["in", ["get", "t"], ["literal", ["metro_construction", "metro_planned", "tram_planned"]]],
    layout: { "line-cap": "round", "line-join": "round" }, paint: { "line-color": ["get", "c"], "line-dasharray": [0.5, 2] } });
  add("stops", fc([]));
  map.addLayer({ id: "stops", type: "circle", source: "stops", paint: { "circle-color": currentTheme() === "dark" ? "#1b1e23" : "#ffffff" } });
  add("near", fc([]));
  map.addLayer({ id: "near-fill", type: "fill", source: "near", paint: { "fill-color": accent, "fill-opacity": .07 } });
  map.addLayer({ id: "near-line", type: "line", source: "near", paint: { "line-color": accent, "line-width": 2, "line-dasharray": [3, 2] } });
  // «Что рядом» на карте: объекты раскрытого списка плюсов/минусов открытой карточки, линия от
  // квартиры — к объекту под курсором; формы минусов (дорога, пути, ЛЭП, промзона) под точками
  add("nshape", fc([]));
  map.addLayer({ id: "nshape-fill", type: "fill", source: "nshape", filter: ["==", ["geometry-type"], "Polygon"],
    paint: { "fill-color": ["get", "c"], "fill-opacity": .14 } });
  map.addLayer({ id: "nshape-line", type: "line", source: "nshape", filter: ["!=", ["geometry-type"], "Point"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: { "line-color": ["get", "c"], "line-opacity": .85, "line-width": 2 } });
  add("nlink", fc([]));
  map.addLayer({ id: "nlink", type: "line", source: "nlink",
    paint: { "line-color": ["get", "c"], "line-width": 2, "line-dasharray": [2, 1.5] } });
  add("nobj", fc([]));
  map.addLayer({ id: "nobj", type: "circle", source: "nobj",
    // кольцо цвета плюса/минуса на белом (тёмном) — не путается с точками квартир;
    // под курсором — залитое и крупнее
    // кружок цвета плюса/минуса со значком категории; под курсором — крупнее, с обводкой
    paint: { "circle-radius": ["case", ["boolean", ["feature-state", "hot"], false], 14, 10.5],
             "circle-color": ["get", "c"],
             "circle-stroke-width": ["case", ["boolean", ["feature-state", "hot"], false], 3, 2],
             "circle-stroke-color": dark ? "#0f1114" : "#ffffff" } });
  addNearIcons();
  map.addLayer({ id: "nobj-icon", type: "symbol", source: "nobj",
    layout: { "icon-image": ["get", "ic"], "icon-size": .95, "icon-allow-overlap": true, "icon-ignore-placement": true } });
  map.addLayer({ id: "nobj-label", type: "symbol", source: "nobj",
    layout: { "text-field": ["get", "t"], "text-font": ["Noto Sans Regular"], "text-size": 11.5,
              "text-offset": [0, 1.25], "text-anchor": "top", "text-optional": true, "text-max-width": 9 },
    paint: { "text-color": dark ? "#e9eef2" : "#15191c", "text-halo-color": dark ? "#0f1114" : "#ffffff", "text-halo-width": 1.6 } });
  nearObjsPaint(false);

  if (!tipsBound) {   // обработчики событий по id слоя переживают смену стиля — вешаем один раз
    tipsBound = true;
    hoverTip("apts", (f) => {
      const a = aptById.get(f.properties.id);
      return a ? `${money(a.p)} · ${num(a.a, " " + tr("m2"))} · ${tr("rating")} ${Math.round(a.sc)}` : "";
    });
    hoverTip("nobj", (f) => esc(f.properties.tip || ""));
    map.on("mousemove", "nobj", (e) => nearObjHot(e.features?.[0]?.id ?? null, "map"));
    map.on("mouseleave", "nobj", () => nearObjHot(null, "map"));
    hoverTip("removed", (f) => removedTipHtml(f.properties.lat, f.properties.lon, f.properties.n), { cls: "rem-tip" });
    map.on("click", "removed", (e) => {
      const p = e.features?.[0]?.properties;
      if (p) openRemovedAt(p.lat, p.lon, e.lngLat);
    });
    bindLinesEvents();
    map.on("click", mapClick);
    ["gios-pt", "airly-pt"].forEach((id) => hoverTip(id, (f) => f.properties.tip));
  }
  mapReady = true;
  areasDraw();
  placeFit();
  renderMarkers();
  document.getElementById("map-loading")?.remove();
  if (state.activeId) highlightMarker(state.activeId);
  // ?card=<id>: карта загрузилась позже карточки — один раз подлетаем к квартире
  if (cardFly) { const c = findApt(cardFly); cardFly = null;
    if (c?.lat != null) mapTo(c.lat, c.lon, 15, 0); }
  buildLayerControl();          // данные слоёв (снятые, воздух, изохроны) — заново в новом стиле
  noiseApply();
  if (linesState.data) linesSetData();
  linesRestyle();
  linesNearDraw();
}

/* ── Панель слоёв ─────────────────────────────────────────────────────────────
 * Слои разложены по раскрывающимся секциям, шум — ОДИН выбор «источник + сутки/ночь»
 * (слои шума всё равно закрашивают друг друга, читать два сразу нельзя).
 * Что включено, хранится в layerOn по СТАБИЛЬНОМУ ключу (apts, tram…), а не по
 * названию или порядку: названия меняются со сменой языка, а группы данных
 * (воздух, снятые) пересоздаются заново — ключ переживает и то и другое. */
const layerOn = new Set(["apts"]);
let layerDefs = [];                 // [{key, group, label, ids}]
const noiseSel = { src: "", night: false };
let lp = null;                      // контрол панели
const lpOpen = new Set((() => {
  try { return JSON.parse(localStorage.getItem("wf_lp_open") || '["offers"]'); } catch { return ["offers"]; }
})());

const LINE_KINDS = ["tram", "metro", "rail", "metro_construction", "metro_planned", "tram_planned"];
function setVis(ids, on) {
  if (!mapReady) return;
  ids.forEach((id) => { if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); });
}
function setLayerOn(key, on) {
  const d = layerDefs.find((x) => x.key === key);
  if (!d) return;
  on ? layerOn.add(key) : layerOn.delete(key);
  if (LINE_KINDS.includes(key)) linesKindsChanged();
  else setVis(d.ids, on);
  refreshLegends();
}

/* Подпись источников карты — свёрнутой кнопкой «i»: MapLibre раскрывает её при старте и при
 * новом источнике, и на телефоне она ложилась бы поверх «Линий». */
function attribMin() {
  const el = document.querySelector("#map .maplibregl-ctrl-attrib.maplibregl-compact");
  if (!el) return;
  el.classList.remove("maplibregl-compact-show");
  el.removeAttribute("open");
}

function noiseApply() {
  if (!mapReady) return;
  if (map.getLayer("noise")) map.removeLayer("noise");
  if (map.getSource("noise")) map.removeSource("noise");
  if (noiseSel.src) {
    const lay = `HALAS_${NOISE_SRC[noiseSel.src]}_${noiseSel.night ? "LN" : "LDWN"}_2022`;
    map.addSource("noise", {
      type: "raster", tileSize: 256, attribution: "Mapa akustyczna Warszawy 2022",
      tiles: [`${WMS}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${lay}&STYLES=&CRS=EPSG:3857` +
              "&BBOX={bbox-epsg-3857}&WIDTH=256&HEIGHT=256&FORMAT=image/png&TRANSPARENT=true"],
    });
    map.addLayer({ id: "noise", type: "raster", source: "noise", paint: { "raster-opacity": .6 } }, firstLabel);
    map.once("idle", attribMin);
  }
  refreshLegends(true);
}

/* Контрол MapLibre — объект с onAdd/onRemove, сам ставит в угол карты */
class LayersPanel {
  constructor() { this._open = false; }
  onAdd() {
    const box = this._box = document.createElement("div");
    box.className = "lp maplibregl-ctrl";
    box.addEventListener("click", (e) => {
      // render() заменяет innerHTML прямо здесь — клик дальше не пускаем
      e.stopPropagation();
      if (e.target.closest(".lp-btn")) { this._open = !this._open; this.render(); }
    });
    box.addEventListener("change", (e) => {
      const el = e.target;
      const focus = el.dataset.k ? `[data-k="${el.dataset.k}"]` : el.dataset.noise ? "[data-noise]" : `[name="${el.name}"][value="${el.value}"]`;
      if (el.dataset.k) setLayerOn(el.dataset.k, el.checked);
      else if (el.dataset.noise) { noiseSel.src = el.value; noiseApply(); }
      else if (el.name === "lp-per") { noiseSel.night = el.value === "night"; noiseApply(); }
      this.render();
      box.querySelector(focus)?.focus();      // перерисовка не должна ронять фокус клавиатуры
    });
    // toggle у <details> не всплывает — ловим на погружении
    box.addEventListener("toggle", (e) => {
      const g = e.target.dataset?.g;
      if (!g) return;
      e.target.open ? lpOpen.add(g) : lpOpen.delete(g);
      try { localStorage.setItem("wf_lp_open", JSON.stringify([...lpOpen])); } catch {}
    }, true);
    // колесо и перетаскивание внутри панели не должны двигать карту
    ["wheel", "touchstart", "mousedown", "dblclick"].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));
    this.render();
    return box;
  }
  onRemove() { this._box?.remove(); }

  render() {
    document.body.classList.toggle("lp-open", this._open);      // «‹ К квартире» на телефоне легла бы на панель (B-1712)
    const box = this._box;
    if (!box) return;
    const inGroup = (g) => layerDefs.filter((d) => d.group === g);
    const item = (d) => `<label class="lp-i"><input type="checkbox" data-k="${esc(d.key)}"${layerOn.has(d.key) ? " checked" : ""}>
        <span>${esc(d.label)}</span></label>`;
    const sec = (g, inner, badge = 0) => inner
      ? `<details class="lp-g" data-g="${g}"${lpOpen.has(g) ? " open" : ""}>
           <summary>${tr("g_" + g)}${badge ? `<em>${badge}</em>` : ""}</summary>${inner}</details>` : "";
    const cnt = (g) => inGroup(g).filter((d) => layerOn.has(d.key)).length;

    const noise = `<label class="lp-sel"><span>${tr("noise_src")}</span>
        <select data-noise="src"><option value="">${tr("noise_off")}</option>${
          Object.keys(NOISE_SRC).map((k) =>
            `<option value="${k}"${noiseSel.src === k ? " selected" : ""}>${tr("nz_" + k)}</option>`).join("")}</select></label>
      <div class="lp-seg" role="radiogroup">
        <label><input type="radio" name="lp-per" value="day"${noiseSel.night ? "" : " checked"}> ${tr("per_day")}</label>
        <label><input type="radio" name="lp-per" value="night"${noiseSel.night ? " checked" : ""}> ${tr("per_night")}</label>
      </div>`;

    const active = layerDefs.filter((d) => d.key !== "apts" && layerOn.has(d.key)).length + (noiseSel.src ? 1 : 0);
    box.innerHTML = `
      <button type="button" class="lp-btn" aria-expanded="${this._open}" aria-label="${tr("layers_t")}" title="${tr("layers_t")}">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 3 2 8.5l10 5.5 10-5.5L12 3Zm0 13.2-8.2-4.5L2 12.7l10 5.5 10-5.5-1.8-1-8.2 4.5Zm0 4-8.2-4.5L2 16.7l10 5.5 10-5.5-1.8-1-8.2 4.5Z" fill="currentColor"/></svg>
        ${active ? `<i class="lp-n">${active}</i>` : ""}
      </button>
      <div class="lp-body"${this._open ? "" : " hidden"}>
        ${sec("offers", inGroup("offers").map(item).join(""), cnt("offers") - (layerOn.has("apts") ? 1 : 0))}
        ${sec("transit", inGroup("transit").map(item).join(""), cnt("transit"))}
        ${sec("noise", noise, noiseSel.src ? 1 : 0)}
        ${sec("air", inGroup("air").map(item).join(""), cnt("air"))}
        ${sec("iso", inGroup("iso").map(item).join(""), cnt("iso"))}
      </div>`;
  }
}

/* Строится при старте, на каждой смене языка и после загрузки стиля: подписи слоёв
 * и данные снятых/воздуха/изохрон приходят позже карты (layers.json). */
function buildLayerControl() {
  if (!map) return;
  layerDefs = [{ key: "apts", group: "offers", label: tr("l_apts"), ids: ["apts", "apts-price", "halo"] }, ...buildDataLayers()];
  if (mapReady) layerDefs.forEach((d) => { if (!LINE_KINDS.includes(d.key)) setVis(d.ids, layerOn.has(d.key)); });
  if (lp) lp.render();
  else { lp = new LayersPanel(); map.addControl(lp, "top-right"); }
  linesRedraw();
  refreshLegends(true);
}

// Польский индекс качества воздуха PM2.5 (µg/m³): порог → цвет (регламентированная шкала).
// GIOŚ и Airly меряют одну величину, поэтому шкала у них общая.
const PM25_BANDS = [[13, "#57b108"], [35, "#b0dd10"], [55, "#ffd911"],
                    [75, "#e58100"], [110, "#e50000"], [Infinity, "#990000"]];
const pm25Color = (v) => PM25_BANDS.find(([thr]) => v <= thr)[1];

/* Полосы (воздух, изохроны) — GeoJSON полос с цветом в свойствах */
const bandsFc = (bands) => fc((bands || []).flatMap((b) => {
  const g = b.geo;
  const feats = g?.type === "FeatureCollection" ? g.features : g?.type === "Feature" ? [g] : g ? [{ type: "Feature", geometry: g, properties: {} }] : [];
  return feats.map((f) => ({ ...f, properties: { ...(f.properties || {}), color: b.color } }));
}));

/* Источник + слои одного набора данных; ids — для включения/выключения */
function dataLayer(id, data, layers, under = false) {
  if (!mapReady) return layers.map((l) => l.id);
  if (map.getSource(id)) map.getSource(id).setData(data);
  else map.addSource(id, { type: "geojson", data });
  layers.forEach((l) => { if (!map.getLayer(l.id)) map.addLayer({ source: id, layout: { visibility: "none" }, ...l }, under ? firstLabel : "halo"); });
  return layers.map((l) => l.id);
}

/* Возвращает описания слоёв [{key, group, label, ids}]. Порядок в списке = порядок в панели. */
function buildDataLayers() {
  const L_ = state.layers || {};
  const out = [];
  const add = (key, group, label, ids) => out.push({ key, group, label, ids });

  /* Снятые с продажи — только адреса, где активных объявлений не осталось (иначе
   * снятые видны в карточке активной). Приглушённые: это история, а не предложение.
   * Подсказка — функцией (removedTipHtml): детали дозагружаются при наведении. */
  if (L_.removed_pts?.length) {
    if (mapReady) map.getSource("removed")?.setData(fc(L_.removed_pts.map((r) => pt(r.lon, r.lat, { lat: r.lat, lon: r.lon, n: r.n }))));
    add("removed", "offers", `${tr("l_rem")} · ${L_.removed_pts.length}`, ["removed"]);
  }

  // Трамвай и метро — данные грузятся при первом включении (linesEnsure)
  add("tram", "transit", tr("l_tram"), ["lines", "stops"]);
  add("metro", "transit", tr("l_metro"), ["lines", "stops"]);
  // Электрички SKM/KM/WKD — из тех же lines.json (sitedata._rail_routes_stops)
  add("rail", "transit", tr("l_rail"), ["lines", "stops"]);
  // Строящееся продолжение M2 — справочный слой (не в скоринге)
  add("metro_construction", "transit", tr("l_metro_construction"), ["lines-constr", "stops"]);
  // Планируемые M3 и M4 — справочно, не в рейтинге; пунктир с каймой
  add("metro_planned", "transit", tr("l_metro_planned"), ["lines-constr", "stops"]);
  // Будущий трамвай — тоже справочно (0.common/planned.py)
  add("tram_planned", "transit", tr("l_tram_planned"), ["lines-constr"]);

  // Изохроны: зоны доступности от личного адреса подписчика
  (L_.iso || []).forEach((entry, i) => {
    const ids = dataLayer(`iso${i}`, bandsFc(entry.bands), [
      { id: `iso${i}-fill`, type: "fill", paint: { "fill-color": ["get", "color"], "fill-opacity": .22 } },
      { id: `iso${i}-line`, type: "line", paint: { "line-color": ["get", "color"], "line-width": 2, "line-opacity": .9 } },
    ], true);
    add(`iso${i}`, "iso", `${tr("l_iso")} ${entry.bands.map((b) => b.min).join("/")} ${tr("min")}`, ids);
  });

  const airPts = (pts) => fc(pts.map((p) => pt(p.lon, p.lat, {
    c: pm25Color(p.v),
    tip: `${esc(p.addr || "")} · PM2.5: ${esc(p.v)} µg/m³${p.pm10 != null ? ` · PM10: ${Math.round(p.pm10)}` : ""}${p.hh ? ` (${esc(p.hh)})` : ""}`,
  })));
  const ptLayer = (id, r) => ({ id, type: "circle", paint: { "circle-radius": r, "circle-color": ["get", "c"], "circle-opacity": .95,
                                                            "circle-stroke-width": 1, "circle-stroke-color": "#555555" } });
  // Госстанции: их мало, поэтому кружок крупнее — это опорные точки
  if (L_.gios?.length) add("gios", "air", tr("l_gios"), dataLayer("gios", airPts(L_.gios), [ptLayer("gios-pt", 11)]));
  // Airly: плотная сеть бытовых сенсоров + интерполяционная поверхность (полосы — под точками и подписями)
  if (L_.air?.length) {
    const band = dataLayer("airly-bands", bandsFc(L_.air_bands), [
      { id: "airly-band", type: "fill", paint: { "fill-color": ["get", "color"], "fill-opacity": .3, "fill-outline-color": ["get", "color"] } }], true);
    add("airly", "air", tr("l_airly"), [...band, ...dataLayer("airly", airPts(L_.air), [ptLayer("airly-pt", 5)])]);
  }
  return out;
}

/* ── Линии, остановки и станции ───────────────────────────────────────────────
 * data/lines.json (GTFS ZTM, ~200 КБ) грузится при первом включении трамвая или метро.
 *  • Навести на линию — подсветка маршрута и подсказка с номером и направлением.
 *  • Нажать линию или номер в панели — маршрут закреплён, остальные приглушены.
 *  • Нажать остановку или станцию — выбор: закрепляются все её маршруты, рисуется
 *    круг «рядом» (500 или 1000 м), в попапе — маршруты и число квартир в круге.
 *    Кнопка «Показать квартиры рядом» включает фильтр по этому кругу. */
const NEAR_R = [500, 1000];                  // метры: ~6 и ~12 минут пешком
const linesState = {
  data: null, loading: null,
  kind: {},               // id маршрута → "tram" | "metro" | "metro_construction"
  color: {},              // id маршрута → цвет линии
  stops: [],              // [остановка] — индекс в массиве = свойство k у точки
  pinned: new Set(), hover: null, box: null,
  sel: null,              // {stop, r} — выбранная остановка
  card: [],               // коды будущих линий у открытой квартиры — видны и без слоя (linesCard)
  popup: null,
};

// Расстояние в метрах — плоское приближение, для радиусов до нескольких км точнее сотни метров не нужно
function distM(la1, lo1, la2, lo2) {
  return Math.hypot((la1 - la2) * 111320, (lo1 - lo2) * 111320 * Math.cos((la1 * Math.PI) / 180));
}
const nearOk = (a, n) => a.lat != null && a.lon != null && distM(a.lat, a.lon, n.p[0], n.p[1]) <= n.r;

const kindsOn = () => LINE_KINDS.filter((k) => layerOn.has(k));

/* Данные линий и остановок в источники (после загрузки lines.json и после смены стиля) */
function linesSetData() {
  const d = linesState.data;
  if (!d || !mapReady) return;
  map.getSource("lines")?.setData(fc(d.routes.flatMap((r) => r.g.map((geom) => ({
    type: "Feature", geometry: { type: "LineString", coordinates: geom.map(([la, lo]) => [lo, la]) },
    properties: { i: r.i, t: r.t, c: onMap(r.c), n: r.n, w: r.w || "" } })))));
  map.getSource("stops")?.setData(fc(linesState.stops.map((s, k) =>
    pt(s.p[1], s.p[0], { k, t: s.t, c: onMap(linesState.color[s.r[0]] || (s.t === "metro" ? "#0000bb" : "#e08300")) }))));
}

/* Стиль линий и остановок — выражениями от закреплённых, наведённой и выбранной */
function linesRestyle() {
  if (mapReady && map.getLayer("lines")) {
    const pinned = ["literal", [...linesState.pinned]];
    const on = ["any", ["in", ["get", "i"], pinned], ["==", ["get", "i"], linesState.hover ?? ""]];
    const dim = linesState.pinned.size > 0;
    const base = ["match", ["get", "t"], "metro", 5, "rail", 4, "metro_construction", 4, "metro_planned", 4, "tram_planned", 4, 3];
    const width = ["case", on, ["+", base, 3], base];
    const op = ["case", on, 1, dim ? .18 : ["match", ["get", "t"], "metro", .9, "rail", .85, "metro_construction", .6, "metro_planned", 1, "tram_planned", 1, .7]];
    ["lines", "lines-constr"].forEach((id) => {
      map.setPaintProperty(id, "line-width", width);
      map.setPaintProperty(id, "line-opacity", op);
    });
    map.setPaintProperty("lines-case", "line-width", ["+", width, 3]);
    map.setPaintProperty("lines-case", "line-opacity", op);
    const kinds = ["literal", kindsOn()];
    const shown = ["any", ["in", ["get", "t"], kinds], ["in", ["get", "w"], ["literal", linesState.card]]];
    map.setFilter("lines", ["all", ["!", ["in", ["get", "t"], ["literal", ["metro_construction", "metro_planned", "tram_planned"]]]], ["in", ["get", "t"], kinds]]);
    map.setFilter("lines-case", ["all", ["!=", ["get", "t"], "metro_construction"], shown]);
    map.setFilter("lines-constr", ["all", ["in", ["get", "t"], ["literal", ["metro_construction", "metro_planned", "tram_planned"]]], shown]);
    map.setFilter("stops", ["in", ["get", "t"], kinds]);
    ["lines-case", "lines", "lines-constr", "stops"].forEach((id) => map.setLayoutProperty(id, "visibility", kindsOn().length || linesState.card.length ? "visible" : "none"));
    // остановка приглушена, если ни один её маршрут не закреплён
    const selK = linesState.sel ? linesState.stops.indexOf(linesState.sel.stop) : -1;
    const stopDim = dim ? ["!", ["in", ["get", "k"], ["literal",
      linesState.stops.map((s, k) => s.r.some((r) => linesState.pinned.has(r)) ? k : -1).filter((k) => k >= 0)]]] : false;
    const sel = ["==", ["get", "k"], selK];
    map.setPaintProperty("stops", "circle-radius", ["case", sel, 9, ["match", ["get", "t"], "tram", 4, "rail", 5, 6]]);
    map.setPaintProperty("stops", "circle-stroke-width", ["case", sel, 4, ["match", ["get", "t"], "metro_construction", 2, "metro_planned", 2.5, 3]]);
    map.setPaintProperty("stops", "circle-stroke-color", ["case", sel, accentColor(), ["get", "c"]]);
    map.setPaintProperty("stops", "circle-opacity", ["case", stopDim, .3, 1]);
    map.setPaintProperty("stops", "circle-stroke-opacity", ["case", stopDim, .3, 1]);
  }
  linesPanel();
  if (linesState.popup && linesState.sel) linesState.popup.setDOMContent(stopPopupNode(linesState.sel.stop));
}

function linesPin(id) {
  const s = linesState.pinned;
  s.has(id) ? s.delete(id) : s.add(id);
  linesRestyle();
}

/* Круг «рядом» вокруг выбранной остановки — многоугольник в метрах */
function linesNearDraw() {
  if (!mapReady) return;
  const sel = linesState.sel;
  if (!sel) { map.getSource("near")?.setData(fc([])); return; }
  const [la, lo] = sel.stop.p, k = 111320, c = Math.cos((la * Math.PI) / 180);
  const ring = Array.from({ length: 65 }, (_, i) => {
    const t = (i / 64) * 2 * Math.PI;
    return [lo + (sel.r * Math.sin(t)) / (k * c), la + (sel.r * Math.cos(t)) / k];
  });
  map.getSource("near")?.setData(fc([{ type: "Feature", geometry: { type: "Polygon", coordinates: [ring] }, properties: {} }]));
}

/* Снять выбор остановки (круг и попап), не трогая закреплённые маршруты и фильтр «рядом». */
function linesDropSel() {
  linesState.sel = null;
  linesNearDraw();
  if (linesState.popup) { const p = linesState.popup; linesState.popup = null; p.remove(); }
}

/* Сбросить всё: выбор, закрепление и фильтр «рядом». */
function linesClearAll() {
  linesDropSel();
  linesState.pinned.clear();
  if (state.near) { state.near = null; apply(); }
  linesRestyle();
}

function stopSelect(s, r, quiet = false) {
  const keep = linesState.sel?.stop === s ? linesState.sel.r : NEAR_R[0];
  const rad = r || keep;
  linesState.sel = { stop: s, r: rad };
  linesState.pinned = new Set(s.r);
  if (state.near) { state.near = { p: s.p, r: rad, name: s.n }; apply(); }   // фильтр следует за выбором
  linesNearDraw();
  linesRestyle();
  if (quiet) return;
  // Прежний попап снимаем ДО открытия нового: его close не должен принять
  // за «пользователь закрыл попап» (иначе выбор сбросился бы на каждом переходе)
  const old = linesState.popup;
  linesState.popup = null;
  old?.remove();
  const pop = new ml.Popup({ offset: 8, className: "stop-popup", maxWidth: "260px" })
    .setLngLat([s.p[1], s.p[0]]).setDOMContent(stopPopupNode(s));
  pop.on("close", () => {
    if (linesState.popup !== pop) return;
    linesState.popup = null;
    if (!state.near) linesClearAll();   // закрыл попап, а фильтр «рядом» не включал — выбор снимается целиком
  });
  linesState.popup = pop;
  pop.addTo(map);
}

function stopPopupNode(s) {
  const r = linesState.sel.r;
  // считаем по base — выдаче со всеми фильтрами КРОМЕ «рядом», иначе включённый фильтр обнулил бы счётчик
  const n = state.base.filter((a) => nearOk(a, { p: s.p, r })).length;
  const chips = s.r.map((id) =>
    `<button type="button" class="lchip${linesState.pinned.has(id) ? " on" : ""}" data-r="${esc(id)}"
       style="--c:${esc(onMap(linesState.color[id] || "#e08300"))}" aria-pressed="${linesState.pinned.has(id)}">${esc(id)}</button>`).join("");
  const box = document.createElement("div");
  box.className = "stop-pop";
  const line = s.t === "metro_construction" || s.t === "metro_planned" ? String(s.r[0] || "").toLowerCase().match(/m\d/)?.[0] : null;
  const when = line ? tr("fut_when")[line] || tr("fut_none") : "";       // срок — тот же, что в карточке (0.common/planned.py, B-1680)
  box.innerHTML = `<small class="stop-kind">${esc(stopKindLabel(s.t))}</small>
    <div class="stop-name">${esc(s.n)}</div>
    ${when ? `<div class="gap-note">${esc(when)}</div>` : ""}
    <div class="lchips">${chips}</div>
    <div class="seg-r" role="group">${NEAR_R.map((v) =>
      `<button type="button" class="ds-chip" data-rad="${v}" aria-pressed="${v === r}">${v} ${tr("m_u")}</button>`).join("")}</div>
    <div class="near-n">${tr("stop_near")}: <b>${nf.format(n)}</b></div>
    <button type="button" class="ds-btn ds-btn--primary ds-btn--sm" data-act="near">${tr(state.near ? "near_off" : "near_on")}</button>`;
  box.addEventListener("click", (e) => {
    e.stopPropagation();
    const chip = e.target.closest(".lchip");
    if (chip) return linesPin(chip.dataset.r);
    const rad = e.target.closest("[data-rad]");
    if (rad) return stopSelect(s, +rad.dataset.rad, true);
    if (e.target.closest("[data-act='near']")) {
      state.near = state.near ? null : { p: s.p, r: linesState.sel.r, name: s.n };
      apply();
      linesRestyle();
    }
  });
  return box;
}

// "Трамвай"/"Метро"/"Метро (строится)" — для подсказок линии и остановки и попапа остановки
const stopKindLabel = (t) =>
  tr(t === "tram_planned" ? "tram_planned_w" : t === "metro" ? "metro_w" : t === "metro_construction" ? "metro_construction_w" : t === "metro_planned" ? "metro_planned_w" : t === "rail" ? "rail_w" : "tram_w");

// подпись к номеру линии: направление, у будущей — срок
const lineSub = (r) => r.t === "tram_planned" ? tr("fut_when")[r.w] || tr("fut_none") : r.n;

/* Открыта карточка — будущий трамвай рядом с квартирой виден и без слоя «Трамвай: планируется» (на
 * телефоне — пока квартира выделена). Линии лежат в lines.json: грузим, только если рядом есть такая. */
function linesCard(a) {
  const codes = (a?.fu || []).filter((x) => x[0] === "t").map((x) => x[1]);
  if (codes.join() === linesState.card.join()) return;
  linesState.card = codes;
  if (codes.length) linesEnsure();
  linesRestyle();
}

function linesDraw(d) {
  d.routes.forEach((r) => { linesState.kind[r.i] = r.t; linesState.color[r.i] = r.c; });
  linesState.stops = d.stops;
  linesSetData();
}

/* События линий и остановок — один раз (переживают смену стиля) */
function bindLinesEvents() {
  ["lines", "lines-constr"].forEach((id) => {
    hoverTip(id, ({ properties: r }) => { const sub = lineSub(r);
      return `${esc(stopKindLabel(r.t))} ${esc(r.i)}${sub && sub !== r.i ? ` · ${esc(sub)}` : ""}`; }, { sticky: true });
    map.on("mousemove", id, (e) => {
      const i = e.features?.[0]?.properties?.i;
      if (i && linesState.hover !== i) { linesState.hover = i; linesRestyle(); }
    });
    map.on("mouseleave", id, () => { if (linesState.hover) { linesState.hover = null; linesRestyle(); } });
    map.on("click", id, (e) => {
      if (map.queryRenderedFeatures(e.point, { layers: ["stops"] }).length) return;   // клик по остановке над линией — её
      const i = e.features?.[0]?.properties?.i;
      if (i) linesPin(i);
    });
  });
  hoverTip("stops", (f) => {
    const s = linesState.stops[f.properties.k];
    return s ? `${esc(stopKindLabel(s.t))} · ${esc(s.n)} · ${s.r.map(esc).join(", ")}` : "";
  });
  map.on("click", "stops", (e) => {
    const s = linesState.stops[e.features?.[0]?.properties?.k];
    if (s) stopSelect(s);
  });
}

/* Смена языка: подсказки строятся на лету, перерисовывать нечего — только панель */
function linesRedraw() {
  if (!linesState.data) return;
  linesRestyle();
}

function linesEnsure() {
  if (linesState.data || linesState.loading) return;
  linesState.loading = fetch(`data/lines.json?v=${BUILD}`).then((r) => r.json())
    .then((d) => { linesState.data = d; linesDraw(d); linesRestyle(); })
    .catch(() => { linesState.loading = null; });   // сеть упала — повторим при следующем включении
}

/* Включили/выключили трамвай/метро/стройку */
function linesKindsChanged() {
  if (kindsOn().length) linesEnsure();
  // выключили слой — выбор его остановки теряет смысл
  if (linesState.sel && !layerOn.has(linesState.sel.stop.t)) linesDropSel();
  linesRestyle();
}

/* Панель номеров маршрутов. Видна, пока включён хотя бы один из слоёв. */
function linesPanel() {
  const box = linesState.box;
  if (!box) return;
  const d = linesState.data;
  const on = kindsOn();
  if (!d || !on.length) { box.style.display = "none"; return; }
  const chips = d.routes
    .filter((r) => on.includes(r.t))
    .map((r) => {
      const pin = linesState.pinned.has(r.i);
      return `<button type="button" class="lchip${pin ? " on" : ""}" data-r="${esc(r.i)}"
                style="--c:${esc(onMap(r.c))}" aria-pressed="${pin}" title="${esc(lineSub(r))}">${esc(r.i)}</button>`;
    }).join("");
  box.innerHTML = `${legHead("lines", tr("lines_title"))}<div class="lchips">${chips}</div>
    <small>${tr("lines_hint")}${linesState.pinned.size || state.near
      ? ` · <a href="#" data-clear="1">${tr("lines_clear")}</a>` : ""}</small>`;
  legApply(box);
  box.style.display = "";
  legLayout();
}

/* Простой контрол MapLibre: готовый DOM-узел в углу карты */
const boxControl = (box) => ({ onAdd: () => box, onRemove: () => box.remove() });

function initLines() {
  const box = linesState.box = document.createElement("div");
  box.className = "legend lines-box maplibregl-ctrl";
  box.style.display = "none";
  legClicks(box);
  ["wheel", "touchstart", "mousedown", "dblclick"].forEach((t) => box.addEventListener(t, (e) => e.stopPropagation()));
  box.addEventListener("click", (e) => {
    e.stopPropagation();          // панель перерисовывается в обработчике — см. попап остановки
    const chip = e.target.closest(".lchip");
    if (chip) return linesPin(chip.dataset.r);
    if (e.target.closest("[data-clear]")) { e.preventDefault(); linesClearAll(); }
  });
  map.addControl(boxControl(box), "bottom-left");
}

/* ── Легенды ──────────────────────────────────────────────────────────────────
 * PM2.5 — шкала из шести полос, где цвет и есть смысл, без подписи её не прочитать.
 * Шум — семь полос карты города. Каждая видна, пока включён соответствующий слой. */
const legends = { air: null, noise: null, iso: null };

/* Обе легенды — в одном контроле рядом: столбиком они залезали бы на панель слоёв */
let legendsBox = null, legendsCtl = null;
function initLegends() {
  legendsBox = document.createElement("div");
  legendsBox.className = "legends maplibregl-ctrl";
  legendsCtl = boxControl(legendsBox);
  const mk = (html) => {
    const box = document.createElement("div");
    box.className = "legend";
    legClicks(box);
    return { box, html, on: false };
  };
  legends.air = mk(() => legHead("air", tr("legend")) + [
    ["0–13", 0], ["13–35", 1], ["35–55", 2], ["55–75", 3], ["75–110", 4], ["&gt;110", 5],
  ].map(([lbl, i]) => `<span><i style="background:${PM25_BANDS[i][1]}"></i>${lbl}</span>`).join(""));
  legends.noise = mk(() => legHead("noise", `${tr("noise_leg")} · ${tr(noiseSel.night ? "per_night" : "per_day")}`) +
    NOISE_BANDS.map(([lbl, c]) => `<span><i style="background:${c}"></i>${lbl}</span>`).join(""));
  // «Доступность» — зоны «доеду за N минут» от вашего адреса, с легендой цветов
  legends.iso = mk(() => legHead("iso", tr("l_iso")) +
    ((state.layers.iso?.[0]?.bands) || []).map((b) => `<span><i style="background:${b.color}"></i>≤ ${b.min} ${tr("min")}</span>`).join(""));
}

/* Свернуть легенду до заголовка: заголовок — кнопка со стрелкой; свёрнутые — в localStorage, на
 * телефоне по умолчанию свёрнуты (легенды и «Линии» закрывали бы треть карты). */
const LEG_KEY = "wf_leg_min";
function legMin() {
  try { const v = localStorage.getItem(LEG_KEY); if (v != null) return new Set(JSON.parse(v)); } catch (e) { /* приватный режим */ }
  return new Set(matchMedia("(max-width: 640px)").matches ? ["air", "noise", "lines"] : []);
}
function legHead(key, title) {
  const min = legMin().has(key);
  return `<button type="button" class="leg-head" data-leg="${key}" aria-expanded="${!min}">${esc(title)}<span aria-hidden="true">${CHEV(min)}</span></button>`;
}
function legApply(box) {
  const h = box.querySelector(".leg-head");
  if (h) box.classList.toggle("legend--min", legMin().has(h.dataset.leg));
}
function legClicks(box) {
  box.addEventListener("click", (e) => {
    const h = e.target.closest(".leg-head");
    if (!h) return;
    e.stopPropagation();
    const set = legMin(), k = h.dataset.leg;
    set.has(k) ? set.delete(k) : set.add(k);
    try { localStorage.setItem(LEG_KEY, JSON.stringify([...set])); } catch (err) { /* без памяти — только до перезагрузки */ }
    box.classList.toggle("legend--min", set.has(k));
    h.setAttribute("aria-expanded", String(!set.has(k)));
    h.lastElementChild.innerHTML = CHEV(set.has(k));
    legLayout();
  }, true);
}

/* Легенды шума и PM2.5 — внизу, слева от кнопок зума. Налезают на «Рейтинг» или «Линии»
 * (узкий экран, развёрнутые номера) — встают над ними. */
function legLayout() {
  if (!legendsBox) return;
  legendsBox.style.bottom = "";
  if (!legendsCtl?._on) return;
  const b = legendsBox.getBoundingClientRect();
  let up = 0;
  [document.querySelector("#map .map-legend"), linesState.box].filter((e) => e?.offsetHeight)
    .map((e) => e.getBoundingClientRect()).sort((p, q) => q.bottom - p.bottom)   // снизу вверх
    .forEach((a) => { if (b.left < a.right + 6 && b.top - up < a.bottom + 6 && b.bottom - up > a.top - 6) up = Math.ceil(b.bottom - a.top) + 10; });
  if (up) legendsBox.style.bottom = `${up}px`;
}

/* force — пересобрать текст (сменился язык или период шума), иначе только показать/спрятать */
function refreshLegends(force = false) {
  if (!legends.air || !map) return;
  const airOn = layerDefs.some((d) => (d.key === "gios" || d.key === "airly") && layerOn.has(d.key));
  const isoOn = layerDefs.some((d) => d.key.startsWith("iso") && layerOn.has(d.key));
  [[legends.noise, !!noiseSel.src], [legends.air, airOn], [legends.iso, isoOn]].forEach(([lg, on]) => {
    if (on && (force || !lg.on)) { lg.box.innerHTML = lg.html(); legApply(lg.box); }
    if (on && !lg.on) { legendsBox.append(lg.box); lg.on = true; }
    if (!on && lg.on) { lg.box.remove(); lg.on = false; }
  });
  const any = legends.air.on || legends.noise.on || legends.iso.on;
  if (any && !legendsCtl._on) { map.addControl(legendsCtl, "bottom-right"); legendsCtl._on = true; }
  if (!any && legendsCtl._on) { map.removeControl(legendsCtl); legendsCtl._on = false; }
  legLayout();
}

/* Рисуем все отфильтрованные квартиры, без потолка: карта показывает то же, что список. Две
 * тысячи точек для MapLibre — один слой на видеокарте. Размер у всех одинаковый. */
const aptById = new Map();
/* «1,43 млн» / «890 тыс.» — подпись цены на карте */
function shortPrice(p) {
  if (!p) return "";
  return p >= 995000 ? `${(p / 1e6).toFixed(2).replace(/0$/, "").replace(".", ",")} ${tr("mln")}` : `${Math.round(p / 1000)} ${tr("ths")}`;
}

function renderMarkers() {
  aptById.clear();
  state.shown.forEach((a) => aptById.set(a.id, a));
  if (!mapReady) return;
  map.getSource("apts")?.setData(fc(state.shown.filter((a) => a.lat != null)
    .map((a) => pt(a.lon, a.lat, { id: a.id, sc: a.sc ?? 0, pl: shortPrice(a.p) }))));
  // после смены фильтров — гало вернуть (или убрать, если квартира выпала)
  highlightMarker(state.activeId);
}

/* ── Выбор квартиры ──────────────────────────────────────────────────────────
 * Три вещи совпадают: карточка в списке подсвечена, список прокручен к ней, маркер выделен. */
/* Закрыть шторку без управления фокусом — для АВТОМАТИЧЕСКИХ закрытий (квартира
 * выпала из фильтра в apply()), где человек мог в этот момент печатать в поле
 * фильтра: красть у него фокус обратно на карточку было бы грубо. */
function hideSheetOnly() {
  $("#sheet").hidden = true;
  if ($("#near-back")) $("#near-back").hidden = true;   // возвращать больше не к чему
  linkCardId = null;
  if (sheetCardId) { sheetCardId = null; syncUrl(); }   // карточка закрыта — ?card= из адреса уходит
  syncNearObjs();
  if (!isPhone()) linesCard(null);   // телефон: карта — другой экран, линия остаётся у выделенной квартиры
  galleryKeys = null;      // галерея закрытой карточки не должна ловить стрелки
  if (aroundOn) setCollapsed(false, false);
}

/* Закрыть шторку по ДЕЙСТВИЮ человека (крестик, Escape) — с возвратом фокуса
 * туда, откуда шторку открыли (a11y). Ищем карточку ЗАНОВО по id — см.
 * комментарий у sheetOpenerId: сохранённая ссылка на узел была бы уже
 * отсоединена. Если карточка сейчас вне окна виртуализации (проскроллили) —
 * просто не найдётся, и фокус остаётся как есть — не ошибка. */
function closeSheet() {
  hideSheetOnly();
  if (sheetOpenerId) {
    const el = document.querySelector(`.card[data-id="${CSS.escape(sheetOpenerId)}"]`)
      || document.querySelector(".list .card");      // телефон: карточка могла уйти из окна списка
    if (el) el.focus();
  }
  sheetOpenerId = null;
}

function select(id, fromList) {
  const a = state.all.find((x) => x.id === id);
  if (!a) {                     // снятая с продажи (строка внизу «Избранного») — только карточка
    const ar = archIndex()?.get(id);
    if (ar) openArch(id);
    return;                     // неизвестный id — не портим state раньше проверки
  }
  state.activeId = id;

  // Прокручиваем не «когда клик был с карты», а когда карточки НЕ ВИДНО.
  // Клик из списка обычно виден и так, но после сравнения, смены языка или
  // возврата фильтра выбранная может оказаться далеко за пределами окна.
  scrollListTo(id);

  // Подсветку карточки даёт ПЕРЕРИСОВКА окна, а не правка атрибута: карточки
  // может не быть в DOM (виртуализация), а toggleAttribute ставил data-active=""
  // вместо "1", и селектор [data-active="1"] не срабатывал вовсе
  paintWindow();
  highlightMarker(id);
  openSheet(a);
  // после openSheet: место под карточку уже известно. Выбрали точку на карте — карта стоит, если точку видно
  if (a.lat != null && mapReady && (fromList || underSheet(a))) mapTo(a.lat, a.lon, fromList ? 15 : 0, 400);
}

/* Прокрутка к карточке по номеру в выдаче, а не scrollIntoView: нужного узла в DOM обычно нет
 * (в окне ~40 карточек из двух тысяч). Считаем позицию сами и перерисовываем окно.
 *
 * На телефоне #list — вкладка: пока активна «Карта», clientHeight === 0, и scrollTop браузер
 * игнорирует. Тогда запоминаем цель и докручиваем, когда «Список» станет видимым (showTab). */
let pendingScrollId = null;

function scrollListTo(id) {
  const host = $("#list");
  const idx = state.shown.findIndex((x) => x.id === id);
  if (idx < 0) return;                       // квартира вне текущего фильтра

  if (host.clientHeight === 0) {             // список сейчас скрыт (вкладка «Карта»)
    pendingScrollId = id;
    return;
  }

  const top = idx * rowH;
  const seen = host.scrollTop;
  // уже целиком в окне — не дёргаем прокрутку под рукой у человека
  if (top >= seen && top + rowH <= seen + host.clientHeight) return;

  host.scrollTop = Math.max(0, top - (host.clientHeight - rowH) / 2);
}

/* Выделение маркера. При двух тысячах точек «где я» иначе не понять.
 * Гало — отдельный круг под точками (слой halo): увеличить саму точку мало,
 * в плотной застройке она теряется среди соседей. */
function highlightMarker(id) {
  if (!mapReady) return;
  const a = id && (aptById.get(id) || archIndex()?.get(id));   // снятой точки на карте нет — только гало
  map.getSource("halo")?.setData(fc(a && a.lat != null ? [pt(a.lon, a.lat)] : []));
}

/* Минуты до личного адреса: в layers.json это {токен: {id: минуты}}. */
function commute(id) {
  const tt = state.layers?.tt;
  if (!tt) return null;
  for (const tok in tt) if (tt[tok][id] != null) return tt[tok][id];
  return null;
}

/* ── «Мои места» ─────────────────────────────────────────────────────────────
 * До 3 мест с названием. Адрес → координаты один раз при добавлении
 * (api.py /geocode), время на транспорте до всех квартир — по координатам
 * (/commute-times) и кэшируется в браузере до следующей выгрузки данных
 * (ключ — координаты мест + meta.generated). Хранение: вход по ссылке из
 * бота → профиль на сервере (prefs.places), иначе localStorage (wf_places).
 * Первое место — для фильтра «≤ N мин» (#f-tmax читает commute()). */
async function loadPlaces() {
  let places = null;
  const prof = await syncProfile();   // вход по ссылке из бота: профиль + избранное/скрытые с ботом
  if (prof) {
    state.profilePrefs = prof.prefs;
    state.bot = prof.bot;
    refreshNotify();
    places = state.profilePrefs.places
      || (state.profilePrefs.work ? [{ name: tr("f_work"), ...state.profilePrefs.work }] : null);
    if ([10, 15, 20].includes(state.profilePrefs.walk_max)) {
      state.walkMax = state.profilePrefs.walk_max;
      try { localStorage.setItem("wf_walk_max", String(state.walkMax)); } catch {}   // ключ минут при следующем открытии
    }
    // бот мог прислать своё избранное/скрытые — site-ui.js дописал их в localStorage
    loadHidden(); loadFavorites();
    mergeNotes(prof.prefs?.notes);
    mergeVisited(prof.prefs?.visited);
    mergeWant(prof.prefs);
    relistCarry();
    if (state.all.length) paintWindow();   // строки заметок в карточках списка
  } else if (!profileToken()) {
    $("#menu-status").dataset.i18n = "profile_device";   // ссылка отозвана — уже без входа
    $("#menu-status").textContent = tr("profile_device");
    $("#menu-login-foot").hidden = false;
    if ($("#tg-login")) $("#tg-login").hidden = false;
  }
  const mine = storedPlaces();        // с местами профиля их уже сложил site-ui.js::syncProfile
  // мест в профиле нет, а в браузере добавлены до входа — отправить профилю, а не потерять (B-1696)
  let first = false;
  try { first = !!prof && localStorage.getItem("wf_places_base") === "0"; } catch {}
  const send = first && (Array.isArray(state.profilePrefs.places) || mine.length > (places || []).length);
  state.places = Array.isArray(places) && !send ? places.slice(0, 3) : mine;
  if (send) savePlaces();
  renderPlaces();
  await refreshPlaceTimes();
}

function storedPlaces() {
  try {
    const p = JSON.parse(localStorage.getItem("wf_places") || "[]");
    return Array.isArray(p) ? p.slice(0, 3) : [];
  } catch { return []; }
}

/* Минуты до «Моих мест» в этом браузере: ключ — координаты мест, выгрузка данных и «пешком до». */
const placeTimesKey = () =>
  JSON.stringify([state.places.map((p) => [(+p.lat).toFixed(5), (+p.lon).toFixed(5)]), BUILD, state.walkMax]);
function cachedPlaceTimes(key) {
  try {
    const c = JSON.parse(localStorage.getItem("wf_ptimes") || "null");
    return c && c.key === key && Array.isArray(c.times) ? c : null;
  } catch { return null; }
}

/** Минуты — в фильтр «≤ N мин», карточки и поле фильтра. */
function usePlaceTimes({ times, modes = [], walks = [], alts = [] }) {
  state.placeTimes = times;
  state.placeModes = modes; state.placeWalk = walks; state.placeAlt = alts;
  // фильтр «≤ N мин» и commute() читают state.layers.tt — там только первое место
  state.layers.tt = { places: times[0] };
  $("#f-tmax").disabled = false;
  $("#commute-field")?.removeAttribute("hidden");
}

/** До первого подсчёта: места и минуты, сохранённые в прошлый раз для этой же выгрузки. */
function restorePlaceTimes() {
  if (hasCommute()) return;                         // личная ссылка ?iso= — минуты уже есть
  state.places = storedPlaces();
  const c = state.places.length ? cachedPlaceTimes(placeTimesKey()) : null;
  if (c) usePlaceTimes(c);
}

async function savePlaces(what = "places") {
  if (what !== "walk") trackPlaces(state.places);
  try { localStorage.setItem("wf_places", JSON.stringify(state.places)); } catch {}
  const tok = profileToken();
  if (!tok || !state.profilePrefs) return;
  // время правки: сервер не даст старой вкладке откатить более свежие места
  const stamp = what === "walk" ? { walk_at: Date.now() } : { places_at: Date.now() };
  try {
    if (await putPrefs(tok, { places: state.places, walk_max: state.walkMax, ...stamp })) {
      sharedPlaces(state.places);      // места общие с профилем: пустой список профиля — уже удаление
      // другая вкладка успела сохранить свежее — показываем сохранённое, а не своё
      const sp = state.profilePrefs.places;
      if (Array.isArray(sp) && JSON.stringify(sp) !== JSON.stringify(state.places)) {
        state.places = sp.slice(0, 3);
        try { localStorage.setItem("wf_places", JSON.stringify(state.places)); } catch {}
        renderPlaces();
      }
      if ([10, 15, 20].includes(state.profilePrefs.walk_max)) state.walkMax = state.profilePrefs.walk_max;
    }
  } catch {}
}

let placeTimesCtl = null;
async function refreshPlaceTimes() {
  const msg = $("#place-msg");
  if (!state.places.length) {
    state.placeTimes = []; state.placeModes = []; state.placeWalk = []; state.placeAlt = [];
    if (state.layers.tt) delete state.layers.tt.places;
    refreshWorkUI(); apply();
    return;
  }
  const key = placeTimesKey();
  let { times = null, modes = [], walks = [], alts = [] } = cachedPlaceTimes(key) || {};
  if (!times) {
    if (msg) msg.textContent = tr("place_times_busy");
    // Поздний ответ на старый набор мест не затирает свежий: прошлый запрос отменяем, ответ
    // сверяем с текущим ключом; 60 с — предел ожидания.
    placeTimesCtl?.abort();
    const ctl = placeTimesCtl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 60000);
    try {
      const r = await fetch(`${API_BASE}/commute-times`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ places: state.places.map((p) => ({ lat: p.lat, lon: p.lon })), walk_max: state.walkMax }),
        signal: ctl.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (ctl !== placeTimesCtl) return;              // уже ушёл запрос на новый набор мест
      if (!r.ok || !Array.isArray(data.times)) { if (msg) msg.textContent = srvMsg(data.error, tr("place_err")); return; }
      times = data.times;
      modes = data.modes || []; walks = data.walk || []; alts = data.alt || [];
      try { localStorage.setItem("wf_ptimes", JSON.stringify({ key, times, modes, walks, alts })); } catch {}
    } catch {
      if (ctl === placeTimesCtl && msg) msg.textContent = tr("place_err");
      return;
    } finally { clearTimeout(timer); }
    if (msg) msg.textContent = "";
  }
  usePlaceTimes({ times, modes, walks, alts });
  rowMeasuredNormal = 0; rowMeasuredGap = 0;   // в карточке появилась/сменилась строка
  refreshWorkUI(); apply();
  // открытая карточка (например, по ссылке ?card= из бота) успела открыться раньше,
  // чем пришло время до мест, — перерисовываем, иначе строки «Работа» в ней нет
  if (!$("#sheet").hidden && state.activeId) { const a = findApt(state.activeId); if (a) openSheet(a); }
  reportRerender?.();   // отчёт: время до «Моих мест» пришло позже
}

/* Каким транспортом время до места: значки в строке карточки, словами — в «Сводке». Ответ без
 * modes — ничего не показываем. Значки — свои SVG; автобус — только запасной вариант, текстом
 * «(автобус)». */
const MODE_SVG = {
  m: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M4.6 11.2V5l3.4 4 3.4-4v6.2" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  t: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M6 1.5h4M8 1.5v2.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><rect x="3.6" y="3.7" width="8.8" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M3.6 8h8.8" stroke="currentColor" stroke-width="1.4"/><path d="M5 14.8l1-2.1M11 14.8l-1-2.1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  r: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 12V5.5C3.5 3 5.5 1.8 8 1.8s4.5 1.2 4.5 3.7V12z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M3.5 7.6h9" stroke="currentColor" stroke-width="1.4"/><circle cx="5.8" cy="10" r=".9" fill="currentColor"/><circle cx="10.2" cy="10" r=".9" fill="currentColor"/><path d="M5 14.6l1-2.4M11 14.6l-1-2.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  w: '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8.6" cy="2.6" r="1.5" fill="currentColor"/><path d="M8.3 5.2 6.6 9.6l2.2 1.8.9 3.4M6.6 9.6l-1.3 5.2M8.3 5.2l2.4 2.4 2 .4M8.3 5.2 5.8 6.6 4.6 8.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
function placeModes(i, id) {
  const m = state.placeModes[i]?.[id];
  return typeof m === "string" ? m : null;
}
function modeIcons(m) {
  if (m == null) return "";
  const rail = [...m].filter((c) => MODE_SVG[c] && c !== "w");
  const icons = (rail.length ? rail : m.includes("b") ? [] : ["w"]).map((c) => MODE_SVG[c]).join("");
  return icons + (m.includes("b") ? ` <span class="mode-bus">(${tr("mode_w").b})</span>` : "");
}
const modeWords = (m) => m == null ? tr("transit") : (m ? [...m].map((c) => tr("mode_w")[c]).join(" + ") : tr("mode_w")[""]);

function refreshWorkUI() {
  const pl = state.places[0];
  const host = $("#work-place");
  if (host) {
    host.textContent = "";
    if (pl) {
      const b = document.createElement("b");
      b.textContent = pl.name;
      host.append(b, ` · ${pl.q ? pl.q + " · " : ""}${tr("transit")}`);
    } else {
      host.textContent = tr("places_none");
    }
  }
  if (!pl) $("#commute-field")?.setAttribute("hidden", "");
}

function renderPlaces() {
  const list = $("#places-list");
  if (!list) return;
  list.textContent = "";
  state.places.forEach((pl, i) => {
    const row = document.createElement("div");
    row.className = "ds-box places-row";
    const txt = document.createElement("div");
    txt.className = "places-row__text";
    const n = document.createElement("b"); n.textContent = pl.name;
    const q = document.createElement("span"); q.className = "ds-note"; q.textContent = pl.q || "";
    txt.append(n, q);
    row.appendChild(txt);
    if (i === 0) {
      const tag = document.createElement("span");
      tag.className = "ds-tag"; tag.textContent = tr("place_filter");
      row.appendChild(tag);
    } else {
      const up = document.createElement("button");
      up.type = "button"; up.className = "ds-btn ds-btn--link"; up.textContent = tr("place_make_first");
      up.onclick = async () => { state.places.unshift(...state.places.splice(i, 1)); await placesChanged(); };
      row.appendChild(up);
    }
    const del = document.createElement("button");
    del.type = "button"; del.className = "ds-icon-btn"; del.textContent = "×";
    del.setAttribute("aria-label", `${tr("place_remove")}: ${pl.name}`);
    del.onclick = async () => { state.places.splice(i, 1); await placesChanged(); };
    row.appendChild(del);
    list.appendChild(row);
  });
  $("#places-add").hidden = state.places.length >= 3;
  const wm = $("#walk-max");
  const wt = $("#walk-max-t");   // «?» после заголовка: data-i18n перезаписывает textContent — кнопку вне h3
  if (wt && !wt.nextElementSibling?.classList.contains("rh-btn")) wt.insertAdjacentHTML("afterend", rateHelpBtn(false, "commute"));
  if (wm) {
    wm.textContent = "";
    [10, 15, 20].forEach((n) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "ds-chip"; b.textContent = tr("walk_max_v")(n);
      b.setAttribute("aria-pressed", String(state.walkMax === n));
      b.onclick = async () => {
        if (state.walkMax === n) return;
        state.walkMax = n;
        try { localStorage.setItem("wf_walk_max", String(n)); } catch {}
        renderPlaces();
        await savePlaces("walk");
        await refreshPlaceTimes();
      };
      wm.appendChild(b);
    });
  }
  const badge = $("#menu-places .menu-badge");
  badge.hidden = !state.places.length;
  badge.textContent = String(state.places.length);
}

async function placesChanged() {
  renderPlaces();
  await savePlaces();
  await refreshPlaceTimes();
}

function setPlacesOpen(on) {
  $("#places-dlg").hidden = !on;
  $("#places-overlay").hidden = !on;
  if (on) { closeAllFilterUI(); renderPlaces(); $("#place-name").focus(); }
}

function bindPlaces() {
  $("#open-places").onclick = (e) => { e.stopPropagation(); setPlacesOpen(true); };
  $("#places-close").onclick = () => setPlacesOpen(false);
  $("#places-overlay").onclick = () => setPlacesOpen(false);
  $("#places-dlg").addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#places-dlg").hidden) setPlacesOpen(false); });
  $("#place-add").onclick = async () => {
    const msg = $("#place-msg");
    const addr = $("#place-addr").value.trim();
    if (!addr) { msg.textContent = tr("place_need_addr"); return; }
    if (state.places.length >= 3) { msg.textContent = tr("place_max"); return; }
    const btn = $("#place-add");
    btn.disabled = true; msg.textContent = tr("place_busy");
    try {
      const r = await fetch(`${API_BASE}/geocode`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address: addr }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) { msg.textContent = srvMsg(data.error, tr("place_err")); return; }
      state.places.push({ name: $("#place-name").value.trim() || tr("place_default"),
                          q: addr, lat: data.lat, lon: data.lon });
      $("#place-name").value = ""; $("#place-addr").value = ""; msg.textContent = "";
      await placesChanged();
    } catch {
      msg.textContent = tr("place_err");
    } finally {
      btn.disabled = false;
    }
  };
}

/* ── «Уведомлять по этому поиску» ─────────────────────────────────────────────
 * Кнопка над списком сохраняет текущие фильтры сайта в бот (POST
 * /profile/search → бот применит и подтвердит в Telegram). Бот хранит поиск
 * своими полями, сервер отдаёт его и параметрами сайта (bot.query) — их и
 * сравниваем. Макет — холст «Warsaw Flats — Мои места и профиль», страница
 * «Уведомлять по поиску». Состояния: без входа → «Войти через Telegram»;
 * поиск ≠ боту → «Сохранить в бот»; совпадает и подписан → «Уведомления вкл.». */
const NTF_LIST = new Set(["rooms", "mt", "ut", "cs", "district", "sub"]);

/* Параметры поиска в сравнимом виде: числа — числами, списки — отсортированы */
function normQuery(q) {
  const out = {};
  Object.entries(q).forEach(([k, v]) => {
    if (v == null || v === "") return;
    out[k] = NTF_LIST.has(k) ? String(v).split(",").filter(Boolean).sort().join(",") : +v;
  });
  return JSON.stringify(Object.keys(out).sort().map((k) => [k, out[k]]));
}

/* Сводка поиска для окна: те же подписи, что у чипов и кнопок фильтров */
function querySummary(q) {
  const n = (k) => (q[k] == null || q[k] === "" ? null : +q[k]);
  const list = (k) => String(q[k] || "").split(",").filter(Boolean);
  const bits = [];
  const rooms = list("rooms").sort().map((r) => (r === "5" ? "5+" : r));
  if (rooms.length) bits.push(tr("ntf_rooms")(rooms.join(", ")));
  [[tr("ntf_price"), "price_min", "price", tr("k_u")], [tr("f_area2"), "area", "area_max", tr("m2")],
   [tr("f_year2"), "year", "year_max", ""], [tr("f_score"), "score", "score_max", ""]]
    .forEach(([label, lo, hi, unit]) => { const t = rangeText(label, n(lo), n(hi), unit); if (t) bits.push(t); });
  Object.keys(q).filter((k) => /^ax\d+$/.test(k)).sort()
    .forEach((k) => bits.push(`${axisName(+k.slice(2))} ≥ ${q[k]}`));
  const d = [...list("district"), ...list("sub").map((k) => k.split(":")[1])];
  if (d.length) bits.push(d.length <= 2 ? d.map(distName).join(", ") : tr("ntf_districts")(d.length));
  [["mt", LABEL.mt], ["ut", LABEL.ut], ["cs", LABEL.cs]].forEach(([k, labels]) =>
    list(k).forEach((v) => bits.push(labels[v] || v)));
  if (n("commute") != null) bits.push(`${state.places[0]?.name || tr("f_work")} ≤ ${n("commute")} ${tr("min")}`);
  return bits;
}

function currentQuery() { return Object.fromEntries(filterParams()); }

/* Сохранённый поиск с теми же фильтрами, что на сайте (несколько поисков — bot.searches;
 * старый сервер без них — один поиск bot.query) */
function savedMatch() {
  const bot = state.bot;
  if (!bot) return null;
  const cq = normQuery(currentQuery());
  if (!bot.searches) return normQuery(bot.query || {}) === cq ? { id: null, name: "", notify: true } : null;
  return bot.searches.find((x) => normQuery(x.query || {}) === cq) || null;
}

/* Поиск сохранён и по нему приходят уведомления */
function notifyOn() {
  const m = savedMatch();
  return !!state.bot?.subscribed && !!m?.notify;
}

function refreshNotify() {
  const on = notifyOn();
  const btn = $("#notify-btn");
  btn.setAttribute("aria-pressed", String(on));
  $("#notify-btn-t").dataset.i18n = on ? "ntf_on" : "ntf_btn";
  $("#notify-btn-t").textContent = tr(on ? "ntf_on" : "ntf_btn");
  btn.setAttribute("aria-label", tr(on ? "ntf_on" : "ntf_btn"));   // на телефоне подпись скрыта — остаётся значок
  if (!$("#notify-pop").hidden) renderNotify();   // окно открыто — фильтры или язык сменились
}

function renderNotify() {
  const logged = !!state.bot, on = notifyOn();
  const bits = querySummary(currentQuery());
  $("#notify-t").textContent = tr(on ? "ntf_on_t" : "ntf_t");
  $("#notify-lead").textContent = tr(!logged ? "ntf_lead_out" : on ? "ntf_lead_on" : "ntf_lead");
  $("#notify-sum").textContent = bits.length ? bits.join(" · ") : tr("ntf_all");
  // «Сейчас в боте»: что пропадёт при сохранении — зачёркнуто
  const diff = $("#notify-diff");
  const botBits = logged && !on ? querySummary(state.bot.query || {}) : [];
  diff.hidden = !botBits.length;
  diff.replaceChildren(document.createTextNode(`${tr("ntf_now")} `));
  botBits.forEach((b, i) => {
    if (i) diff.append(" · ");
    const el = document.createElement(bits.includes(b) ? "span" : "s");
    el.textContent = b;
    diff.append(el);
  });
  $("#notify-note").textContent = tr(!logged ? "ntf_login_note" : on ? "ntf_on_note"
    : state.bot.subscribed ? "ntf_when" : "ntf_off_note");
  $("#notify-sec").textContent = tr(on ? "ntf_off" : "ntf_cancel");
  $("#notify-main").textContent = tr(on ? "done" : "ntf_save");
  $("#notify-main").hidden = !logged;
  $("#notify-login").hidden = logged;
  // Несколько поисков: «Сохранить как новый» / «Заменить …»; сохранён, но без уведомлений —
  // «Включить уведомления»
  const list = logged ? state.bot.searches : null, m = list ? savedMatch() : null;
  if (list && on) {                                  // несколько поисков: какой именно сохранён
    $("#notify-lead").textContent = `${tr("ntf_saved_as")} «${m.name}». ${tr("ntf_when")}`;
    $("#notify-note").textContent = "";
  }
  if (list && !on) {
    diff.hidden = true;
    if (m) {                                         // сохранён, уведомления выключены
      $("#notify-t").textContent = tr("ntf_on_t");
      $("#notify-lead").textContent = `${tr("ntf_saved_as")} «${m.name}». ${tr("ntf_muted")}`;
      $("#notify-main").textContent = tr("ntf_turn_on");
    } else {
      if (list.length) $("#notify-lead").textContent = tr("ntf_lead_multi");
      $("#notify-main").textContent = tr(list.length ? "ntf_new" : "ntf_save");
      $("#notify-main").hidden = list.length >= 5;
    }
  }
  renderSearchList(list || [], m);
}

/* «Мои поиски» в том же окне «Сохранить поиск»: каждый — имя с метками и «Показать»
 * (открыть его фильтры), у открытого сейчас — метка; текущий поиск не сохранён — у каждого «Заменить» */
function renderSearchList(list, m) {
  const box = $("#notify-repl");
  box.replaceChildren();
  box.hidden = !list.length;
  if (!list.length) return;
  const lbl = document.createElement("p");
  lbl.className = "ds-note notify-list-h";
  lbl.textContent = tr(!m && list.length >= 5 ? "ntf_full" : "srch_my");
  box.append(lbl);
  list.forEach((x) => {
    const row = document.createElement("div");
    const cur = x.id === m?.id;
    row.className = `notify-row${cur ? " on" : ""}`;
    const name = document.createElement("div");
    name.className = "notify-name";
    name.append(x.name);
    const tag = (key, yes) => {
      const s = document.createElement("span");
      s.className = `ds-tag${yes ? " ds-tag--yes" : ""}`;
      s.textContent = tr(key);
      name.append(s);
    };
    if (cur) tag("srch_now", true);
    if (!x.notify || !state.bot.subscribed) tag("srch_muted");
    row.append(name);
    if (!cur) {
      const a = document.createElement("a");
      a.href = `?${new URLSearchParams({ ...(x.query || {}), lang: LANG })}`;
      a.className = "ds-btn ds-btn--sm notify-open";
      a.textContent = tr("srch_show");
      row.append(a);
    }
    if (!m) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "ds-btn ds-btn--sm notify-repl-btn";
      b.dataset.sid = x.id;
      b.textContent = tr("ntf_repl_btn");
      row.append(b);
    }
    box.append(row);
  });
}

function setNotifyOpen(open) {
  const pop = $("#notify-pop"), btn = $("#notify-btn");
  pop.hidden = !open;
  $("#notify-overlay").hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (!open) return;
  closeAllFilterUI();
  $("#notify-err").hidden = true;
  renderNotify();
  // под кнопкой, левым краем немного левее неё, но не за край экрана;
  // на телефоне CSS делает из окна шторку снизу и эти координаты не действуют
  const r = btn.getBoundingClientRect();
  pop.style.top = `${r.bottom + 8}px`;
  pop.style.left = `${Math.max(12, Math.min(r.left - 60, innerWidth - pop.offsetWidth - 12))}px`;
  (state.bot ? $("#notify-main") : $("#notify-login")).focus();
}

async function postSearch(body) {
  const r = await fetch(`${API_BASE}/profile/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Profile-Token": profileToken() },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) throw new Error(data.error || "");
  return data;
}

async function postSearchEdit(body) {
  const r = await fetch(`${API_BASE}/profile/search/edit`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Profile-Token": profileToken() },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.ok) throw new Error(data.error || "");
  return data;
}

/* ── Короткие ссылки ─────────────────────────────────────────────────────────
 * «Поделиться» отдаёт ссылку вида app.html?s=k3J9xQ: строка поиска хранится в 6.valuate
 * (/short), личное (?t=, iso) туда не попадает. Сервер недоступен — полная ссылка, тоже без
 * личного. */
// «Отчёт» в карточке: делятся отчётом, в его шапке есть ссылка на объявление
const REPORT_SVG = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M8 13h8M8 17h5"/></svg>`;
const SHARE_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7"/><path d="M16 6l-4-4-4 4"/><path d="M12 2v13"/></svg>`;

function shareQuery() {
  const p = filterParams();
  if (state.sort !== "p") p.set("sort", state.sort);
  if (state.want.length) p.set("want", state.want.join(","));
  p.set("lang", LANG);
  return p;
}

async function shareOut(url, title) {
  // телефон — системное меню (WhatsApp, Telegram…); компьютер — в буфер обмена
  if (navigator.share && matchMedia("(pointer: coarse)").matches) {
    try { await navigator.share({ url, title }); return; } catch (e) { if (e.name === "AbortError") return; }
  }
  try { await navigator.clipboard.writeText(url); toast(tr("share_copied")); }
  catch { prompt(tr("share_copy"), url); }
}

/** Короткая ссылка ?s=<код> на строку q (/short); сервер спит — полная ссылка. */
async function shortUrl(q) {
  const base = `${location.origin}${location.pathname}`;
  try {
    const r = await fetch(`${API_BASE}/short`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q: q.toString() }), signal: AbortSignal.timeout(5000),
    });
    const j = r.ok ? await r.json() : null;
    if (j?.code) return `${base}?s=${j.code}`;
  } catch {}
  return `${base}?${q}`;
}

async function shareSearch() {
  shareOut(await shortUrl(shareQuery()), tr("share_title"));
}

/** ?s=<код> → сохранённая строка поиска в адресе (до readUrl). Не нашлась или
 *  сервер спит — открываем обычный поиск и говорим об этом. */
async function resolveShort() {
  const cur = new URLSearchParams(location.search);
  const code = cur.get("s");
  if (!code) return;
  let q = null;
  try {
    const r = await fetch(`${API_BASE}/short/${encodeURIComponent(code)}`, { signal: AbortSignal.timeout(5000) });
    q = r.ok ? (await r.json()).q : null;
  } catch {}
  if (q == null) { cur.delete("s"); history.replaceState(null, "", `?${cur}`); toast(tr("share_gone")); return; }
  const p = new URLSearchParams(q);
  if (p.get("lang") && p.get("lang") !== LANG) { location.replace(`?${p}`); await new Promise(() => {}); }
  history.replaceState(null, "", `?${p}`);
  shortOpen = { code, q: canonQ(p) };   // пока поиск не меняли — в адресе остаётся ?s=<код>
}
/* Короткий адрес: открыли ?s=<код> — адресная строка показывает код, пока фильтры те же;
 * изменили фильтры — полный поиск. */
const SHORT_KEYS_RE = /^(price_min|price|area|area_max|score|score_max|year|year_max|commute|ax\d|rooms|mt|ut|cs|district|sub|sort|want|lang|view|report)$/;
function canonQ(p) {
  return [...p].filter(([k, v]) => v !== "" && SHORT_KEYS_RE.test(k)).sort().map(([k, v]) => `${k}=${v}`).join("&");
}

function bindNotify() {
  const sb = $("#share-btn");
  if (sb) { sb.addEventListener("click", shareSearch); sb.setAttribute("aria-label", tr("share_btn")); sb.title = tr("share_btn"); }
  $("#notify-btn").onclick = (e) => { e.stopPropagation(); setNotifyOpen($("#notify-pop").hidden); };
  $("#notify-overlay").onclick = () => setNotifyOpen(false);
  $("#notify-pop").addEventListener("click", (e) => e.stopPropagation());
  document.addEventListener("click", () => { if (!$("#notify-pop").hidden) setNotifyOpen(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#notify-pop").hidden) { setNotifyOpen(false); $("#notify-btn").focus(); }
  });
  const busy = async (btn, body, after, edit = null) => {
    const err = $("#notify-err"), label = btn.textContent;
    btn.disabled = true; btn.textContent = tr("ntf_saving"); err.hidden = true;
    try {
      after(edit ? await postSearchEdit(edit) : await postSearch(body));
      setNotifyOpen(false);
      refreshNotify();
    } catch (e) {
      err.textContent = srvMsg(e.message, tr("ntf_err"));
      err.hidden = false;
      btn.textContent = label;
    } finally {
      btn.disabled = false;
    }
  };
  // бот применяет заявку в течение минуты — список поисков меняем у себя сразу
  const local = (query, sid, isNew) => saveLocal(state.bot, {
    query, sid, isNew, name: querySummary(query).slice(0, 3).join(" · ") || tr("ntf_all"),
  });
  $("#notify-main").onclick = () => {
    if (notifyOn()) { setNotifyOpen(false); return; }   // «Готово»
    const list = state.bot.searches, m = savedMatch();
    if (list && m?.id) {                                 // сохранён, уведомления выключены
      busy($("#notify-main"), null, () => turnOn(state.bot, m), { sid: m.id, op: "notify", on: true });
      return;
    }
    const isNew = !!list?.length;
    busy($("#notify-main"), isNew ? { query: currentQuery(), new: true } : { query: currentQuery() },
         (d) => local(d.query, list?.find((x) => x.active)?.id, isNew));
  };
  $("#notify-repl").onclick = (e) => {
    const b = e.target.closest(".notify-repl-btn");
    if (!b) return;
    busy(b, { query: currentQuery(), sid: b.dataset.sid }, (d) => local(d.query, b.dataset.sid, false));
  };
  $("#notify-sec").onclick = () => {
    if (!notifyOn()) { setNotifyOpen(false); return; }  // «Отмена»
    const m = savedMatch();
    if (state.bot.searches && m?.id && state.bot.searches.filter((x) => x.notify).length > 1) {
      // другие поиски продолжают присылать — выключаем только этот
      busy($("#notify-sec"), null, () => { m.notify = false; }, { sid: m.id, op: "notify", on: false });
      return;
    }
    busy($("#notify-sec"), { subscribe: false }, () => { state.bot.subscribed = false; });
  };
}

/* ── Сравнение двух квартир ──────────────────────────────────────────────────
 * Только две: при двух колонках таблица влезает в шторку и отдельный экран не
 * нужен. Расстояния до GIS-слоёв сюда НЕ идут — там около 40 строк, они утопят
 * то, ради чего сравнение затевалось.
 *
 * Ход: в карточке жмём «Сравнить» — квартира откладывается. Открываем вторую,
 * там уже «Сравнить с уже выбранной».
 *
 * Направление «лучше» задано ЯВНО и только там, где оно объективно. У этажа,
 * года, района, продавца его нет: пометка «лучше» на строке «этаж» — это
 * таблица, которая уверенно врёт. Площадь тоже без направления — больше метров
 * за большую цену не лучше; направление даёт цена за м², она в списке есть. */
const CMP_ROWS = [
  ["cmp_g_price"],
  ["cmp_price",  (a) => a.p,            "min", (v) => money(v)],
  ["f_ppm",      (a) => a.ppm,          "min", (v) => `${nf.format(Math.round(v))} ${tr("ppm_u")}`],
  // «от …» — czynsz или отопление не указаны, как в карточке; ★ такой квартире не ставим: неизвестно
  ["f_own",      (a) => ownCost(a)?.total, "min",
    (v, a) => `${ownCost(a).full ? "" : tr("own_from") + " "}${nf.format(Math.round(v))} ${tr("mo")}`, (a) => !!ownCost(a)?.full],
  ["cmp_deals",  (a) => a.tr?.g,        "min", (v) => `${signed(v, (x) => String(Math.round(x)))}%`],
  ["cmp_g_flat"],
  ["f_area2",    (a) => a.a,            null,  (v) => num(v, " " + tr("m2"))],
  ["f_rooms2",   (a) => a.r,            null,  (v) => v],
  ["f_floor",    (a) => floorNo(a),      null,  (v) => floorTxt(v)],
  ["f_year2",    (a) => a.by,           null,  (v) => v],
  ["f_market2",  (a) => LABEL.mt[a.mt], null,  (v) => v],
  ["f_cond2",    (a) => LABEL.cs[a.cs], null,  (v) => v],
  ["cmp_g_place"],
  ["f_district", (a) => a.d,            null,  (v) => v],
  ["f_commute2", (a) => commute(a.id),  "min", (v) => `${v} ${tr("min")}`],
  ["f_metro",    (a) => a.wm,           "min", (v) => `${v} ${tr("min")}`],
  // 0 — «тише 45 дБ», не буквально ноль (см. noiseText)
  ["f_noise",    (a) => a.nl,           "noise", (v) => v === 0 ? tr("noise_lt") : `${v >= QUIET_DB ? tr("noisy_w") : tr("quiet_w")} · ${noiseBand(v)} ${tr("db")}`],
  ["f_school",   (a) => a.se,           "max", (v) => `${Math.round(v)}%`],
  ["cmp_g_rating"],
  ["cmp_rating", (a) => a.sc,           "max", (v) => Math.round(v)],
  "AXES",
  ["cmp_g_ad"],
  ["f_seller2",  (a) => LABEL.ut[a.ut], null,  (v) => v],
  ["f_since",    (a) => a.seen,         null,  (v) => fmtDate(v)],
];

function cmpHtml(a, b) {
  const axes = (state.meta.axes || []).map((_, i) =>
    [axisName(i), a.ax?.[i], b.ax?.[i], "max", (v) => v]);

  // Группы: строка-заголовок, пустые группы не выводим
  const rows = CMP_ROWS.flatMap((r) => r === "AXES" ? axes
    : r.length === 1 ? [[tr(r[0]), "group"]]
    : [[tr(r[0]), r[1](a), r[1](b), r[2], r[3], r[4]]]);

  const html = rows.map(([name, va, vb, dir, fmt, sure]) => {
    if (va === "group") return `<tr class="cmp-g"><th colspan="3">${esc(name)}</th></tr>`;
    if (va == null && vb == null) return "";
    const txt = [va == null ? "—" : String(fmt(va, a)), vb == null ? "—" : String(fmt(vb, b))];
    const same = txt[0] === txt[1];   // на экране одинаково — разницы нет, ★ не нужна
    // Кто лучше — только для строк с заданным направлением и разными числами
    let best = 0;
    if (dir === "noise") {   // ★ только если одна тихая (<55 дБ), а другая шумная (06.12.2026)
      if (va != null && vb != null && (va < QUIET_DB) !== (vb < QUIET_DB)) best = va < QUIET_DB ? 1 : 2;
    } else if (dir && !same && typeof va === "number" && typeof vb === "number") {
      best = dir === "min" ? (va < vb ? 1 : 2) : (va > vb ? 1 : 2);
    }
    if (best && sure && !sure(best === 1 ? a : b)) best = 0;
    const cell = (side) =>
      `<td class="${best === side ? "cmp-best" : ""}">${esc(txt[side - 1])}${best === side ? " ★" : ""}</td>`;
    // Одинаковое гасим: сравнение — про то, чем квартиры отличаются
    return `<tr class="${same ? "cmp-same" : ""}">
      <th>${esc(name)}</th>${cell(1)}${cell(2)}</tr>`;
  });
  const body = html.filter((h, i) => !(h.startsWith('<tr class="cmp-g"') &&
    (i + 1 >= html.length || html.slice(i + 1).findIndex((x) => x) < 0 ||
     html[i + 1 + html.slice(i + 1).findIndex((x) => x)].startsWith('<tr class="cmp-g"')))).join("");

  // как заголовок карточки: район · микрорайон, улица — без улицы колонки не различить
  const head = (x) => esc([x.d, [x.sd, x.st?.replace(/^ul\.\s*/i, "")].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || tr("noaddr"));
  return `<h2 id="sheet-h2" class="cmp-h2">${esc(tr("cmp_title"))}</h2>
    <table class="cmp">
      <tr><th></th><th>${head(a)}</th><th>${head(b)}</th></tr>
      ${body}
    </table>
    <div class="sheet-links">
      <a class="ds-btn" href="${esc(safeUrl(a.u))}" target="_blank" rel="noopener">${tr("otodom")} 1</a>
      <a class="ds-btn" href="${esc(safeUrl(b.u))}" target="_blank" rel="noopener">${tr("otodom")} 2</a>
      <button type="button" class="ds-btn" id="cmp-close">${tr("cmp_back")}</button>
    </div>`;
}

/* Выбор из списка: первый клик откладывает, второй по другой карточке —
 * открывает сравнение, повторный по той же — отменяет. */
function pickCompare(id) {
  // Список не менялся — незачем прыгать наверх и заново мерить высоту строки,
  // поэтому обновляем окно точечно (paintWindow), а не renderList()
  if (state.cmpId === id) { state.cmpId = null; return paintWindow(); }
  if (state.cmpId) {
    // Ищем в ВИДИМОЙ выдаче: отложенная квартира могла выпасть из фильтров
    // (см. сброс state.cmpId в apply()) — сравнивать с тем, чего не видно, нельзя
    const a = state.shown.find((x) => x.id === state.cmpId);
    const b = state.shown.find((x) => x.id === id);
    state.cmpId = null;
    if (a && b) { paintWindow(); return openCompare(a, b); }
    // отложенная квартира устарела — эта карточка становится новым первым выбором
  }
  state.cmpId = id;
  paintWindow();
}

/* Кнопка сравнения. Пусто — «Сравнить» (отложить). Уже отложена другая —
 * «Сравнить с уже выбранной». Отложена ЭТА же — «Отменить сравнение». */
function bindCompare(a) {
  const btn = $("#cmp-btn");
  if (!btn) return;
  // В ВИДИМОЙ выдаче: отложенная квартира могла выпасть из фильтров — тогда
  // «other» не находится, и кнопка ведёт себя как первый пик, а не сравнение с призраком
  const other = state.cmpId && state.cmpId !== a.id
    ? state.shown.find((x) => x.id === state.cmpId) : null;

  btn.textContent = other ? tr("cmp_with")
    : state.cmpId === a.id ? tr("cmp_drop") : tr("cmp_pick");

  btn.onclick = () => {
    if (other) return openCompare(other, a);
    state.cmpId = state.cmpId === a.id ? null : a.id;
    bindCompare(a);
    paintWindow();          // отметка в списке должна совпадать со шторкой, скролл не трогаем
  };
}

let cmpPair = null;      // что сейчас в сравнении — перерисовать при смене языка
function openCompare(a, b) {
  cmpPair = [a, b];
  // Опекуна фокуса здесь НЕ трогаем: его должен был поставить вызывающий код
  // (клик по .card-cmp в paintWindow()) ДО того, как что-либо перерисовало
  // список — иначе document.activeElement к этому моменту уже "body" (см.
  // комментарий у openSheet() ниже).
  $("#sheet-body").innerHTML = cmpHtml(a, b);
  $("#sheet").hidden = false;
  $("#sheet-close").focus();
  $("#cmp-close").onclick = () => { state.cmpId = null; openSheet(a); };
}

/* ── Расстояния до GIS-объектов ──────────────────────────────────────────────
 * Из чего сложился рейтинг: около 40 слоёв с метрами до ближайшего объекта.
 * Файл data/dist.json пишет export.py (sitedata.build_dist). Весит больше 3 МБ, поэтому грузим лениво, при первом
 * открытии карточки, а не вместе со страницей.
 * Формат записи: [индекс_слоя, метры, название, "lat,lon", минут_пешком];
 * подпись/знак/вес лежат отдельно в dist.layers, чтобы не дублироваться
 * в каждой из десятков тысяч записей. */
let BUILD = "";     // версия сборки данных (meta.generated) — гасит кеш точечно
let distData = null, remData = null, heavyLoading = null, distFailed = false;
// Сортировка «Что рядом»: "distance" (по умолчанию, ближайшее сверху) или "weight" (важные слои
// сверху, внутри — ближние). Один режим на сессию и на обе секции.
let distSortMode = "distance";
let distTab = null;   // «Что рядом»: открыт список плюсов (pos) / минусов (neg) / ни одного
let photoData = null;
let galleryKeys = null;

/* JSON с проверкой ответа: 404/500 — ошибка, а не «пустые данные» */
function getJSON(url) {
  const get = () => fetch(url).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
  return get().catch(() => new Promise((ok) => setTimeout(ok, 800)).then(get));      // разовый обрыв связи — ещё одна попытка
}

/* Фото и снимки снятых — кусками по id (export.py: write_shards). Номер куска — та же
 * формула, что export.py::shard_of; ссылка CDN хранится токеном, размеры — здесь. */
const SHARDS = 32;
function shardOf(id) {
  let h = 0;
  for (const c of String(id)) h = (Math.imul(h, 31) + c.codePointAt(0)) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x45d9f3b) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h % SHARDS;
}
const shardUrl = (dir, id) => `data/${dir}/${String(shardOf(id)).padStart(2, "0")}.json?v=${BUILD}`;
const PH_PFX = "https://ireland.apollo.olxcdn.com/v1/files/";
const phPair = (p) => typeof p === "string"
  ? [`${PH_PFX}${p}/image;s=655x491;q=80`, `${PH_PFX}${p}/image;s=184x138;q=80`] : p;

/* Фото грузим ОТДЕЛЬНО от расстояний: «Что рядом» не ждёт картинок. */
/* Планировки (raw.floorPlans) — только для отчёта, отдельным файлом */
let planData = null, planLoading = null;
// Сбой загрузки — пустые данные только до следующей попытки: промис сбрасывается, иначе один
// сетевой сбой отключал бы фото/сделки/историю до перезагрузки
function loadPlans() {
  planLoading ||= getJSON(`data/plans.json?v=${BUILD}`)
    .then((d) => (planData = d))
    .catch(() => { planData = {}; planLoading = null; });
  return planLoading;
}

const phShards = new Map();   // номер куска → промис загрузки
function loadPhotos(id) {
  if (id == null) return Promise.resolve();
  const n = shardOf(id);
  if (!phShards.has(n)) {
    phShards.set(n, getJSON(shardUrl("ph", id))
      .then((d) => { photoData ||= {}; for (const [k, v] of Object.entries(d)) photoData[k] = v.map(phPair); })
      .catch(() => { phShards.delete(n); }));
  }
  return phShards.get(n);
}
const photosReady = (id) => phShards.has(shardOf(id)) && !!photoData;

/* Галерея: крупный кадр + лента миниатюр. Переключение — на самой странице,
 * без модалок: карточка и так узкая, лишний слой поверх мешал бы. */
function galleryHtml(a) {
  const pics = a.ph || photoData?.[a.id];   // у снятой — фото из снимка карточки   // [[полный размер, миниатюра], …] — см. build_photos()
  if (!pics?.length) return a.img ? `<img class="ph-main" src="${esc(a.img)}" alt="" loading="lazy">` : "";
  const many = pics.length > 1;
  const thumbs = !many ? "" : `<div class="ph-strip" tabindex="0" aria-label="${esc(tr("photos_strip"))}">${
    pics.map(([, th], i) => `<img src="${esc(th)}" alt="" loading="lazy" data-i="${i}"
                        class="ph-th${i ? "" : " on"}">`).join("")}</div>`;
  // Стрелки только когда есть куда листать; кадры зациклены — с последнего на первый
  const arrows = !many ? "" :
    `<button class="ph-nav prev" data-d="-1" aria-label="←">‹</button>
     <button class="ph-nav next" data-d="1" aria-label="→">›</button>`;
  return `<div class="ph">
    <img class="ph-main" src="${esc(pics[0][0])}" alt="" loading="lazy">
    ${arrows}
    ${many ? `<div class="ph-n"><span>1</span> / ${pics.length}</div>` : ""}
    ${thumbs}
  </div>`;
}

/* Клик по миниатюре меняет крупный кадр. Вешаем один обработчик на контейнер:
 * карточка перерисовывается целиком, и переподписываться на каждую картинку
 * пришлось бы каждый раз.
 *
 * Миниатюры — отдельные маленькие URL (poля "thumbnail" у Otodom, ~184×138),
 * а не те же полноразмерные "medium" (655×491), уменьшенные CSS до 58×44:
 * иначе открытие галереи тянуло бы до десяти полноразмерных снимков ради
 * крохотной ленты. Крупный кадр при переключении берём из pics (полный
 * размер по тому же индексу), а не из src самой миниатюры. */
function bindGallery(a) {
  const box = $("#sheet-body").querySelector(".ph");
  if (!box) { galleryKeys = null; return; }   // нет галереи у этой карточки — гасим старое замыкание
  const thumbs = [...box.querySelectorAll(".ph-th")];
  if (!thumbs.length) {   // один кадр — стрелок и лент нет, на весь экран — по клику
    galleryKeys = null;
    box.onclick = (e) => { if (e.target.closest?.(".ph-main")) openViewer(a, 0); };
    return;
  }
  const pics = a.ph || photoData?.[a.id] || [];
  let cur = 0;

  const show = (i) => {
    cur = (i + thumbs.length) % thumbs.length;   // зацикливаем в обе стороны
    box.querySelector(".ph-main").src = pics[cur]?.[0] ?? thumbs[cur].src;
    thumbs.forEach((t, k) => t.classList.toggle("on", k === cur));
    const n = box.querySelector(".ph-n span");
    if (n) n.textContent = String(cur + 1);
    // держим активную миниатюру в поле зрения ленты
    thumbs[cur].scrollIntoView?.({ block: "nearest", inline: "nearest" });
  };

  box.onclick = (e) => {
    const nav = e.target.closest?.(".ph-nav");
    if (nav) return show(cur + +nav.dataset.d);
    const th = e.target.closest?.(".ph-th");
    if (th) return show(thumbs.indexOf(th));
    if (e.target.closest?.(".ph-main")) openViewer(a, cur);
  };

  // Стрелки клавиатуры работают, пока открыта карточка И галерея ещё в DOM —
  // вторая проверка страхует от висячего замыкания на отсоединённый узел
  galleryKeys = (e) => {
    if ($("#sheet").hidden || !document.body.contains(box)) return;
    if (e.key === "ArrowLeft") show(cur - 1);
    else if (e.key === "ArrowRight") show(cur + 1);
  };
}


/* ── Фото на весь экран ──────────────────────────────────────────────────────
 * Клик по крупному кадру или кнопка «Планировка»: фото объявления в большом размере, за ними —
 * планировки (plans.json, последние кадры с подписью). Листание — стрелки, ← →, свайп;
 * закрыть — ×, Esc, клик по фону. */
const PH_MEDIUM = "/image;s=655x491;q=80";
const bigPhoto = (u) => (u.endsWith(PH_MEDIUM) ? u.slice(0, -PH_MEDIUM.length) + "/image;s=1600x1200;q=85" : u);

async function openViewer(a, start) {
  if (a.pl && !planData) await loadPlans();
  const photos = (a.ph || photoData?.[a.id] || (a.img ? [[a.img]] : [])).map(([u]) => ({ src: bigPhoto(u), cap: "" }));
  const plans = (planData?.[a.id] || []).map((u) => ({ src: u, cap: tr("sh_plan") }));
  const items = [...photos, ...plans];
  if (!items.length) return;
  let cur = start === "plan" ? photos.length : Math.min(start, items.length - 1);
  const opener = document.activeElement;
  const box = document.createElement("div");
  box.className = "lb";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-modal", "true");
  box.innerHTML = `<img class="lb-img" alt="">
    ${items.length > 1 ? `<button type="button" class="lb-nav prev" aria-label="←">‹</button>
    <button type="button" class="lb-nav next" aria-label="→">›</button>` : ""}
    <button type="button" class="lb-x" aria-label="${esc(tr("ph_close"))}">×</button>
    <div class="lb-cap"></div>`;
  document.body.appendChild(box);
  const img = box.querySelector(".lb-img"), cap = box.querySelector(".lb-cap");
  const show = (i) => {
    cur = (i + items.length) % items.length;
    resetZoom();
    img.src = items[cur].src;
    cap.textContent = [items.length > 1 ? `${cur + 1} / ${items.length}` : "", items[cur].cap].filter(Boolean).join(" · ");
  };
  const close = () => { box.remove(); document.removeEventListener("keydown", keys, true); opener?.focus?.(); };
  const keys = (e) => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
    else if (e.key === "ArrowLeft") { e.stopPropagation(); show(cur - 1); }
    else if (e.key === "ArrowRight") { e.stopPropagation(); show(cur + 1); }
  };
  box.onclick = (e) => {
    if (moved) return;   // конец жеста — не клик (не закрываем по фону)
    const nav = e.target.closest(".lb-nav");
    if (nav) show(cur + (nav.classList.contains("next") ? 1 : -1));
    else if (e.target === box || e.target.closest(".lb-x")) close();
  };
  // Жесты на телефоне: два пальца — увеличить (до 4×), одним пальцем при увеличении — двигать,
  // двойной тап — 2,5× / обратно; без увеличения одним пальцем — свайп к соседнему кадру
  let z = 1, tx = 0, ty = 0, x0 = null, moved = false, lastTap = 0;
  const pts = new Map();
  let pinch = null, pan = null;
  const apply = () => {
    if (z <= 1.01) { z = 1; tx = ty = 0; }
    else {   // не уводим картинку за край
      const mx = img.offsetWidth * (z - 1) / 2, my = img.offsetHeight * (z - 1) / 2;
      tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
    }
    img.style.transform = z === 1 ? "" : `translate(${tx}px, ${ty}px) scale(${z})`;
    box.classList.toggle("zoomed", z > 1);
  };
  const resetZoom = () => { z = 1; apply(); };
  const dist = () => { const [p, q] = [...pts.values()]; return Math.hypot(p.x - q.x, p.y - q.y); };
  box.addEventListener("pointerdown", (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 2) { pinch = { d: dist(), z }; x0 = null; moved = true; }
    else if (pts.size === 1) {
      moved = false; x0 = z === 1 ? e.clientX : null;
      pan = z > 1 ? { x: e.clientX, y: e.clientY, tx, ty } : null;
    }
  });
  box.addEventListener("pointermove", (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pts.size === 2) { z = Math.min(4, Math.max(1, pinch.z * dist() / pinch.d)); apply(); }
    else if (pan) {
      if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) > 6) moved = true;
      tx = pan.tx + e.clientX - pan.x; ty = pan.ty + e.clientY - pan.y; apply();
    }
  });
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (pts.size < 2) pinch = null;
    if (pts.size === 1 && z > 1) {   // один палец остался — продолжаем двигать им
      const [p] = pts.values(); pan = { x: p.x, y: p.y, tx, ty };
    }
    if (pts.size) return;
    pan = null;
    if (x0 != null && Math.abs(e.clientX - x0) > 50) { show(cur + (e.clientX < x0 ? 1 : -1)); moved = true; }
    x0 = null;
    if (e.pointerType === "touch" && !moved && e.target === img) {
      const now = Date.now();
      if (now - lastTap < 300) { z = z > 1 ? 1 : 2.5; tx = ty = 0; apply(); lastTap = 0; }
      else lastTap = now;
    }
  };
  box.addEventListener("pointerup", up);
  box.addEventListener("pointercancel", up);
  document.addEventListener("keydown", keys, true);
  show(cur);
  box.querySelector(".lb-x").focus();
}

/* removed_l.json (детали по каждой снятой квартире) нужен в ДВУХ местах:
 * блоку «Что рядом» в карточке активной квартиры (лениво при её первом
 * открытии, вместе с dist.json — см. loadHeavy) и тултипу точек «Снято с
 * продажи» на карте (может понадобиться и без единой открытой карточки).
 * Поэтому фетч у него свой, с отдельным кэширующим промисом — loadHeavy()
 * его переиспользует, а не дублирует запрос. */
let remLoading = null, remFailed = false;
function loadRemoved() {
  remLoading ||= getJSON(`data/removed_l.json?v=${BUILD}`)
    .then((d) => { remData = d; remById = null; remFailed = false; })
    .catch(() => { remData ||= {}; remFailed = true; remLoading = null; });
  return remLoading;
}

/* Полный снимок карточки снятой (фото, оси, удобства) — отдельным куском rsnap/ */
const snapShards = new Map();
function loadSnap(a) {
  const n = shardOf(a.id);
  if (!snapShards.has(n)) {
    snapShards.set(n, getJSON(shardUrl("rsnap", a.id)).catch(() => { snapShards.delete(n); return {}; }));
  }
  return snapShards.get(n).then((d) => {
    const snap = d[a.id];
    if (snap) Object.assign(a, snap, { ph: (snap.ph || []).map(phPair), ...pickOwn(a), full: true });
    a.needSnap = false;
    return a;
  });
}
// поля самой записи снятой (цена, даты) важнее полей снимка — как в archIndex
const ARCH_OWN = ["id", "u", "p", "ppm", "a", "r", "sc", "d", "st", "mt", "ut", "by", "on", "off", "fl", "tf", "cs", "lat", "lon"];
const pickOwn = (a) => Object.fromEntries(ARCH_OWN.filter((k) => a[k] !== undefined).map((k) => [k, a[k]]));

/* Снятые с продажи как квартиры для той же карточки: id → объект в полях apartments.json.
 * Снятые со снимком несут полную карточку (snap: фото, оси, удобства — export.save_snapshots),
 * без него — только то, что хранит listings_history. a.off — признак снятой во всём коде. */
let archById = null;
function archIndex() {
  if (archById || !remData) return archById;
  archById = new Map();
  Object.entries(remData).forEach(([key, rows]) => {
    const [lat, lon] = key.split(",").map(Number);
    rows.forEach(({ snap, ...r }) => archById.set(r.id, { ...(snap || {}), ...r, lat, lon, full: !!snap,
                                                          needSnap: !snap && !!r.sn }));
  });
  return archById;
}

/* Клик по серой точке «Снято с продажи»: одна квартира — сразу её карточка,
 * несколько по адресу — список на выбор (всплывающее окно карты) */
let remPopup = null;
function openRemovedAt(lat, lon, latlng) {
  loadRemoved().then(() => {
    const rows = remData?.[locKey(lat, lon)] || [];
    if (rows.length === 1) return openArch(rows[0].id);
    if (!rows.length) return;
    const items = rows.map((r) => `<button type="button" class="rem-pick" data-arch="${esc(r.id)}">
        <b>${money(r.p)}</b> · ${num(r.a, " " + tr("m2"))} · ${r.r ?? "?"} ${tr("rooms_s")}<br>
        <span>${esc(removedPeriod(r))}</span></button>`).join("");
    remPopup?.remove();
    remPopup = new ml.Popup({ maxWidth: "300px", className: "rem-pop" }).setLngLat(latlng)
      .setHTML(`<div class="rem-pick-t">${esc(tr("arch_here"))}</div><div class="rem-pick-list">${items}</div>`)
      .addTo(map);
  });
}

/* «Карточка» у снятых — в «Что рядом» карточки и в списке на карте */
function bindArchLinks() {
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.(".rem-open, .rem-pick");
    if (!b) return;
    if (b.classList.contains("rem-pick")) remPopup?.remove();
    // из карточки квартиры в продаже — запомнить её для «‹ Назад к квартире»
    sheetBackNext = b.closest("#sheet") && !state.activeArch ? state.activeId : null;
    openArch(b.dataset.arch);
  });
}

let sheetBackNext = null;   // id карточки, из которой открыли снятую

const CHEV_L = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>`;

/* Квартира по id: в продаже или снятая (карточки, избранное, скрытые) */
const findApt = (id) => state.all.find((x) => x.id === id) || archIndex()?.get(id);

/* Карточка снятой квартиры: та же шторка, что у активной (openSheet) */
function openArch(id, linkArch = false) {
  return loadRemoved().then(() => {
    const a = archIndex()?.get(id);
    if (a) {
      // карточка со снимком встаёт не сразу; точка не под ней — как в select()
      return Promise.resolve(openSheet(a)).then(() => {
        if (state.activeId !== a.id || a.lat == null) return;
        if (!mapReady) cardFly = a.id;                    // по прямой ссылке карта ещё грузится (B-1697)
        else if (linkArch) mapTo(a.lat, a.lon, 15, 0);
        else if (underSheet(a)) mapTo(a.lat, a.lon, 0, 400);
      });
    }
    if (remLoading) toast(tr("card_none"));     // снятые загрузились (при сбое — null), а такой нет
  });
}

/* Тяжёлые файлы (dist.json, снятые) нужны только внутри секции «Что рядом» — тянем их, когда
 * её раскрыли (distShellHtml/bindDistLazyLoad), а не при открытии карточки. Одно обещание на
 * всех: два клика не дадут двух загрузок; загружено для прошлой карточки — новая открывается
 * с готовым содержимым. */
function loadHeavy() {
  heavyLoading ||= Promise.all([
    getJSON(`data/dist.json?v=${BUILD}`).catch(() => null),
    loadRemoved(),
  ]).then(([d]) => {
    // не загрузилось — данных нет, а не «рядом ничего нет»: пустой список читался как «без минусов» (B-1648)
    distFailed = !d;
    if (d) distData = d;
    if (!d || remFailed) heavyLoading = null;      // следующее раскрытие попробует снова
  });
  return heavyLoading;
}

// Ключ точки — те же 5 знаков, что в export.py: активные и снятые
// объявления по одному адресу должны попадать в одну корзину
const locKey = (lat, lon) => `${lat.toFixed(5)},${lon.toFixed(5)}`;

/* Снятые с продажи по этому же адресу. Единственный источник истории цен
 * по дому: сколько просили за соседние квартиры и когда объявление ушло. */
/* Снятые в точке квартиры + её прежние объявления (a.ak) с другой меткой —
 * та же выборка, что export.py (rm/rms). */
let remById = null;
function remRowsFor(a) {
  if (!remData) return null;
  remById ||= new Map(Object.values(remData).flat().map((r) => [r.id, r]));
  const rows = remData[locKey(a.lat, a.lon)] || [];
  const ids = new Set(rows.map((r) => r.id));
  return rows.concat((a.pv || []).filter((k) => !ids.has(k)).map((k) => remById.get(k)).filter(Boolean));
}

function removedHtml(a, part = null) {
  if (a.lat == null) return "";
  let rows = remRowsFor(a);
  // размытая метка (≥100 м): в точке — объявления всего района, «соседей по дому» нет
  if ((a.blur || 0) >= 100) rows = rows?.filter((r) => sameFlat(a, r));
  if (part) rows = rows?.filter((r) => sameFlat(a, r) === (part === "same"));
  if (!rows?.length) return "";
  const other = part === "other";
  const items = rows.map((r) => `
    <div class="rrow">
      <span class="roff">${esc(removedPeriod(r))}</span>
      <div>${money(r.p)}${r.ppm ? ` · ${nf.format(Math.round(r.ppm))} ${tr("ppm_u")}` : ""}</div>
      <div>${num(r.a, " " + tr("m2"))} · ${esc(r.r ?? "?")} ${tr("rooms_s")}${other && r.fl != null ? ` · ${tr("fl_short")} ${floorNo(r)}` : ""}${r.sc != null ? ` · ${tr("rating")} ${Math.round(r.sc)}` : ""}</div>
      <div class="rrow-act"><button type="button" class="ds-btn ds-btn--sm rem-open" data-arch="${esc(r.id)}">${tr("arch_open")}</button>
        <a class="ds-btn ds-btn--sm" href="${esc(safeUrl(r.u))}" target="_blank" rel="noopener">${tr("arch")}</a></div>
    </div>`).join("");
  const title = part ? tr(part === "same" ? "rem_same" : "rem_other") : tr("rem");
  return `<details class="ds-box fold rem" data-rem="${part || ""}"><summary><span class="ds-section-label">${title} · ${rows.length}</span></summary><div class="fold-body">${items}${other ? `<small class="rem-hint">${tr("rem_other_hint")}</small>` : ""}</div></details>`;
}

/* Тултип точки слоя «Снято с продажи» на карте: до загрузки remData — только счётчик (r.n из
 * export.py); loadRemoved() идемпотентен (remLoading). После загрузки — адрес/цена/площадь/дата
 * по каждой квартире в точке (до 8, дальше «+ ещё N»), как removedHtml. */
function removedTipHtml(lat, lon, n) {
  loadRemoved();
  const rows = remData?.[locKey(lat, lon)];
  if (!rows?.length) return esc(tr("rem_tip")(n));
  const LIMIT = 8;
  const items = rows.slice(0, LIMIT).map((r) => {
    const addr = esc([r.d, r.st].filter(Boolean).join(", ") || tr("noaddr"));
    const bits = [num(r.a, " " + tr("m2")), r.r != null ? `${r.r} ${tr("rooms_s")}` : null,
                  r.off ? esc(removedPeriod(r)) : null].filter(Boolean).join(" · ");
    return `<div class="rem-tip-row"><b>${money(r.p)}</b> · ${addr}<br>${bits}</div>`;
  }).join("");
  const more = rows.length > LIMIT ? `<div class="rem-tip-more">${tr("rem_more")(rows.length - LIMIT)}</div>` : "";
  return `<div class="rem-tip-list">${items}${more}</div>`;
}

const fmtM = (m) => (m >= 1000 ? (m / 1000).toFixed(1).replace(".", ",") + " " + tr("km") : Math.round(m) + " " + tr("m_u"));

// строка — настоящий плюс (удобство рядом) или минус (помеха ближе своей границы): вывод из
// dist.json (verdicts.place). Остальные — под «Ещё N»
function nearCounts(d, layers) {
  const L = layers[d[0]];
  return !!L && d[5] === (L[1] ? 1 : -1);
}
function distRow(d, layers, i = -1) {
  // подпись слоя переводим через meta.i18n
  const label = distName((layers[d[0]] || ["?"])[0]);
  // пешие минуты — только у плюсов: минус действует по прямой (шум, вид), обход до него ничего
  // не значит
  const walk = d[4] != null && (layers[d[0]] || [])[1] ? ` <span class="dw">· ${d[4]} ${tr("min")}</span>` : "";
  // Название — текст (строка ведёт к объекту на нашей карте),
  // Google Maps — отдельный маленький значок в конце строки
  const name = d[2] ? `<span class="dname">${esc(d[2])}</span>` : "";
  const gm = d[3] ? ` <a class="dgm" href="https://www.google.com/maps?q=${encodeURIComponent(d[3]).replace(/%2C/gi, ",")}" target="_blank" rel="noopener" title="Google Maps" aria-label="Google Maps"><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : "";
  const L = layers[d[0]] || [];
  const zero = (L[2] ?? 1) === 0 ? ` <span class="dzero">${esc(tr("not_in_rating"))}</span>` : "";
  const onMap = d[3] && d[1] <= NEAR_MAP_MAX_M;
  const axc = L[1] && L[3] != null && L[3] <= 2 ? ` style="border-left-color:var(--ax-${L[3]})"` : "";
  return `<div class="drow"${axc}${i >= 0 && onMap ? ` data-ni="${i}" tabindex="0"` : ""}><span>${esc(label)}${zero}${name ? `<br>${name}` : ""}</span>
          <b>${fmtM(d[1])}${walk}${gm}</b></div>`;
}

/* «В планах» — будущие трамвай, метро и большие дороги до 500 м: a.fu, строки [вид, код, метры, вывод,
 * имя] (0.common/planned.py). Вывод (плюс, минус, 0) готов, здесь слова; на рейтинг не влияет. */
const futWhen = (x) => tr("fut_when")[x[1]] || tr("fut_none");
const futName = ([kind, code, , , n]) => kind === "t" ? tr("fut_name")[code] : kind === "m" ? tr("fut_metro")(code.toUpperCase(), n) : n || tr("fut_road0");
// «трамвай у самого дома», «дорога в 45 м»
const futShort = ([kind, , m, v]) => kind === "t" && v < 0 && m <= state.meta.verdict.house ? tr("fut_house") : tr("fut_at")(tr("fut_kind")[kind], fmtM(m));
const futSub = (x) => x[0] === "r" ? tr("fut_road")(futWhen(x)) : futWhen(x);
function futHtml(a) {
  if (!a?.fu?.length) return "";
  const row = (x) => `<div class="drow${x[3] > 0 ? " good" : x[3] < 0 ? " bad" : ""}"><span>${esc(futName(x))}<br><span class="dname">${
    esc(x[3] > 0 ? tr("fut_good")(futSub(x)) : x[3] < 0 ? tr("fut_bad")(futSub(x)) : futSub(x))}</span></span><b>${fmtM(x[2])}</b></div>`;
  return `<div class="dsec plan"><p class="plan-h">${esc(tr("fut_t"))}</p>${a.fu.map(row).join("")}<div class="gap-note">${esc(tr("fut_note"))}</div></div>`;
}

// Вызывается только когда distData уже загружен (см. distSlotHtml) — до
// загрузки на его месте показывается distShellHtml()
function distHtml(id) {
  const { layers, apts } = distData;
  const rows = apts?.[id];
  if (!rows?.length) return "";

  // Знак слоя (плюс/минус) лежит в мете, а не в записи
  const pos = rows.filter((d) => (layers[d[0]] || [0, true])[1]);
  const neg = rows.filter((d) => !(layers[d[0]] || [0, true])[1]);

  // По умолчанию — от ближайшего объекта; "weight" — важные слои сверху, внутри ближние.
  // Переключатель — bindDistSort, состояние в distSortMode живёт в рамках сессии.
  const byDist = (arr) => [...arr].sort((x, y) => x[1] - y[1]);
  const byWeight = (arr) => [...arr].sort((x, y) =>
    (layers[y[0]]?.[2] ?? 1) - (layers[x[0]]?.[2] ?? 1) || x[1] - y[1]);
  const sorted = distSortMode === "weight" ? byWeight : byDist;

  // Плюсы и минусы — две кнопки в ряд, под ними список выбранной. Выбор — distTab.
  const tab = (arr, title, cls) => arr.length
    ? `<button type="button" class="dtab ${cls}${distTab === cls ? " on" : ""}" data-dt="${cls}" aria-expanded="${distTab === cls}">${title} <span>${arr.filter((d) => nearCounts(d, layers)).length}</span></button>` : "";
  const rowsHtml = (arr) => sorted(arr).map((d) => distRow(d, layers, rows.indexOf(d))).join("");
  // Наверху — настоящие плюсы и минусы, остальные (далеко, вес 0 — «не в рейтинге») — под
  // свёрнутой строкой
  const panel = (arr, cls) => {
    if (!arr.length || distTab !== cls) return "";
    const hit = arr.filter((d) => nearCounts(d, layers));
    const rest = arr.filter((d) => !nearCounts(d, layers));
    return `<div class="dsec ${cls}">${hit.length ? rowsHtml(hit) : `<div class="dnone">${esc(tr(cls === "neg" ? "neg_none" : "pos_none"))}</div>`}
      ${rest.length ? `<details class="dmore"${nearMore ? " open" : ""}><summary>${esc(tr(cls === "neg" ? "neg_more" : "pos_more")(rest.length))}</summary>${rowsHtml(rest)}</details>` : ""}</div>`;
  };

  const sortToggle = `<div class="dsort" role="group" aria-label="${esc(tr("dsort_label"))}">
    <button type="button" class="ds-chip dsort-btn" aria-pressed="${distSortMode === "distance"}" data-sort="distance">${tr("dsort_dist")}</button>
    <button type="button" class="ds-chip dsort-btn" aria-pressed="${distSortMode === "weight"}" data-sort="weight">${tr("dsort_weight")}</button>
  </div>`;

  return `<details class="ds-box fold dist"><summary><span class="ds-section-label">${tr("dist")} ${rateHelpBtn(false, "near")}</span><span class="fold-sum">${tr("dist_sub0")}</span></summary>
    <div class="fold-body">${futHtml(findApt(id))}<div class="dtabs">${tab(pos, tr("pos"), "pos")}${tab(neg, tr("neg"), "neg")}</div>
    ${findApt(id)?.ap ? `<div class="gap-note">${esc(tr("near_approx"))}</div>` : ""}${distTab ? sortToggle : ""}${panel(pos, "pos")}${panel(neg, "neg")}</div></details>`;
}

/* «Полка» вместо реального содержимого «Что рядом», пока dist.json/removed_l.json
 * ещё не загружены: сворачиваемый блок раскрывается как обычно, но данных
 * внутри до раскрытия ещё нет — фетч начинается ИЗ toggle-обработчика
 * (bindDistLazyLoad), не здесь. Число объектов заранее неизвестно (оно и есть
 * в ещё не скачанном dist.json), поэтому в заголовке — без счётчика. */
function distShellHtml() {
  return `<details class="ds-box fold dist" id="dist-lazy"><summary><span class="ds-section-label">${tr("dist")} ${rateHelpBtn(false, "near")}</span><span class="fold-sum">${tr("dist_sub0")}</span></summary>
    <div class="fold-body"><div class="gap-note">${tr(distFailed ? "load_fail" : "dwait")}</div></div></details>`;
}

/* «Что рядом» на карте: раскрыт список «Плюсы» — на карте точки плюсов открытой квартиры,
 * «Минусы» — минусов; свернули список или закрыли карточку — точки убираются. Наведение на
 * строку подсвечивает точку и рисует линию от квартиры, наведение на точку — строку. */
/* Значки категорий в точках «Что рядом»: белый контур 24×24 в кружке цвета плюса/минуса.
 * Ключ — русская подпись слоя из dist.layers. */
const NEAR_ICON_PATHS = {
  metro: "M5 18V6l7 8 7-8v12",
  bus: "M6 4h12a1 1 0 0 1 1 1v11H5V5a1 1 0 0 1 1-1zM5 11h14M8 19v-3M16 19v-3",
  train: "M8 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM6 10h12M9 20l1-4M15 20l-1-4",
  bike: "M6 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 19a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 16l4-7h5l3 7M10 9l3 7",
  tree: "M12 3l6 8h-4l4 6H6l4-6H6zM12 17v4",
  leaf: "M5 19C5 11 11 5 19 5c0 8-6 14-14 14zM5 19l8-8",
  swing: "M5 20V4h14v16M10 4v9h4V4",
  ball: "M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM4 12h16M12 4c3 3 3 13 0 16M12 4c-3 3-3 13 0 16",
  blocks: "M4 13h7v7H4zM13 13h7v7h-7zM8.5 5h7v7h-7z",
  cap: "M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5",
  uni: "M3 20h18M5 20v-9M19 20v-9M9 20v-9M15 20v-9M2 10l10-6 10 6z",
  stroller: "M4 6h3l2 9h9l2-6H9M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  plus: "M12 5v14M5 12h14",
  cart: "M3 4h3l2 11h10l2-8H7M9 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2zM17 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2z",
  gym: "M6 8v8M18 8v8M3 10v4M21 10v4M6 12h12",
  road: "M8 3L5 21M16 3l3 18M12 5v3M12 11v3M12 17v3",
  bridge: "M2 10h20M2 16h20M5 10v6M12 10v6M19 10v6",
  tunnel: "M4 20v-8a8 8 0 0 1 16 0v8M8 20v-7a4 4 0 0 1 8 0v7",
  wall: "M3 6h18v12H3zM3 12h18M9 6v6M15 12v6",
  bolt: "M13 2L5 14h6l-1 8 8-12h-6z",
  factory: "M3 20V10l6 4v-4l6 4V5h4v15z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  rails: "M8 3v18M16 3v18M6 7h12M6 12h12M6 17h12",
  depot: "M3 20V9l9-6 9 6v11M8 20v-6h8v6",
  plane: "M12 3v18M3 13l9-4 9 4M8 20l4-2 4 2",
  cross: "M12 3v18M7 8h10",
  church: "M12 2v6M9 5h6M5 22V12l7-4 7 4v10z",
};
const NEAR_ICON_OF = {
  "Метро": "metro", "Остановка": "bus", "Ж/д станция": "train", "Велодорожка": "bike",
  "Парк (от 2 га)": "tree", "Сквер": "leaf", "Детская площадка": "swing", "Спорт": "ball", "Лес": "tree",
  "Дачи": "leaf", "Детсад": "blocks", "Школа": "cap", "ВУЗ": "uni", "Ясли": "stroller", "Больница": "plus",
  "Супермаркет": "cart", "Фитнес-клуб": "gym", "Зал MultiSport": "gym", "Автострада": "road", "Скоростная дорога": "road", "Крупная улица": "road",
  "Эстакада / виадук": "bridge", "Мост": "bridge", "Тоннель": "tunnel", "Шумозащитный экран": "wall",
  "ЛЭП высокого напр.": "bolt", "ЛЭП среднего напр.": "bolt", "Тяжёлая промышленность": "factory",
  "Вредное производство": "factory", "Сервис и склады": "factory", "Промышленные здания": "factory",
  "Свалка": "trash", "Промышленные отходы": "trash", "Ж/д пути": "rails",
  "Депо и транспортные базы": "depot", "Автовокзал": "bus", "Аэропорт": "plane", "Кладбище": "cross", "Храм или монастырь": "church",
};
function addNearIcons() {
  Object.entries(NEAR_ICON_PATHS).forEach(([k, d]) => {
    const id = "ni-" + k;
    if (map.hasImage(id)) return;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
    const img = new Image(48, 48);
    img.onload = () => { if (!map.hasImage(id)) map.addImage(id, img, { pixelRatio: 4 }); };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
}
const NEAR_MAP_MAX_M = 3000;   // объекты дальше — только в списке
const NEAR_FIT_M = 1500;       // масштаб — по объектам до 1,5 км (иначе по трём ближайшим)
let nearObjs = { id: null, tab: null, rows: [] };
let nearHot = null;
let shapesData = null, shapesLoading = null;   // data/shapes.json — лениво, при первых «Минусах»
function loadShapes() {
  shapesLoading ||= fetch(`data/shapes.json?v=${BUILD}`).then((r) => r.ok ? r.json() : {}).catch(() => ({}))
    .then((j) => { shapesData = j; nearObjsPaint(false); });
  return shapesLoading;
}
// плюсы окрашены по оси рейтинга (Транспорт / Инфраструктура / Зелень), минусы — красным
function nearAxColor(L, tab) {
  if (tab === "neg" || !L || L[3] == null || L[3] > 2) return nearColor(tab);
  return getComputedStyle(document.documentElement).getPropertyValue(`--ax-${L[3]}`).trim() || nearColor(tab);
}
function nearRowColor(d, weak, layers) {
  if (weak) return nearObjs.tab === "neg" ? getComputedStyle(document.documentElement).getPropertyValue("--bad-weak").trim() || "#e3a49c" : "#8995a0";
  return nearAxColor(layers[d[0]], nearObjs.tab);
}
function nearColor(tab) {
  return getComputedStyle(document.documentElement).getPropertyValue(tab === "neg" ? "--bad" : "--good").trim()
    || (tab === "neg" ? "#b42318" : "#137345");
}
let nearMore = false;   // раскрыта «Ещё N»: их точки тоже на карте, бледнее
function syncNearObjs(fit = false) {
  const sheetOpen = !$("#sheet").hidden;
  const det = $("#dist-slot")?.querySelector("details.dist");
  const id = state.activeId;
  const rows = sheetOpen && det?.open && distTab && distData ? (distData.apts?.[id] || []) : [];
  const { layers } = distData || { layers: [] };
  // на карте — только то, что рядом (до 3 км): аэропорт в 9 км отдалил бы карту на весь город
  const want = rows.map((d, i) => [d, i]).filter(([d]) => d[3] && d[1] <= NEAR_MAP_MAX_M
    && distTab === ((layers[d[0]] || [0, true])[1] ? "pos" : "neg") && (nearMore || nearCounts(d, layers)));
  // третий элемент — «далеко» или «не в рейтинге» (бледный оттенок)
  want.forEach((r) => { r[2] = !nearCounts(r[0], layers); });
  nearObjs = { id, tab: distTab, rows: want };
  nearHot = null;
  nearObjsPaint(fit && want.length > 0);
}
function nearObjsPaint(fit) {
  if (!mapReady || !map.getSource("nobj")) return;
  nearHot = null;   // источники перерисованы — подсветки нет, повторное наведение должно сработать
  const a = state.all.find((x) => x.id === nearObjs.id) || archIndex()?.get(nearObjs.id);
  const c = nearColor(nearObjs.tab);
  const { layers } = distData || { layers: [] };
  const feats = nearObjs.rows.map(([d, i, w]) => {
    const [la, lo] = d[3].split(",").map(Number);
    const lbl = distName((layers[d[0]] || ["?"])[0]);
    const pos = (layers[d[0]] || [])[1];
    const far = d[4] != null && pos ? `${d[4]} ${tr("min")}` : fmtM(d[1]);
    return { type: "Feature", id: i, geometry: { type: "Point", coordinates: [lo, la] },
             properties: { c: nearRowColor(d, w, layers), t: d[4] != null && pos ? `${lbl}\n${d[4]} ${tr("min")}` : `${lbl}\n${fmtM(d[1])}`, ic: "ni-" + (NEAR_ICON_OF[(layers[d[0]] || ["?"])[0]] || "plus"),
                           tip: `${lbl}${d[2] ? " · " + d[2] : ""} · ${far}` } };
  });
  map.getSource("nobj").setData(fc(feats));
  // формы минусов: для каждой строки — ТОТ объект, до которого посчитано расстояние
  // (точка лежит на нём: рамка с запасом ~25 м, из подходящих — самая маленькая)
  const shp = [];
  if (nearObjs.tab === "neg" && a?.lat != null) {
    if (!shapesData) loadShapes();
    else {
      const tol = .00025;
      nearObjs.rows.forEach(([d, i, w]) => {
        const [la, lo] = d[3].split(",").map(Number);
        let best = null, bestA = Infinity;
        (shapesData[d[0]] || []).forEach(([bb, g]) => {
          if (g.type === "Point" || g.type === "MultiPoint") return;
          if (lo < bb[0] - tol || lo > bb[2] + tol || la < bb[1] - tol || la > bb[3] + tol) return;
          const ar = (bb[2] - bb[0]) * (bb[3] - bb[1]);
          if (ar < bestA) { bestA = ar; best = g; }
        });
        if (best) shp.push({ type: "Feature", geometry: best, properties: { c: nearRowColor(d, w, layers), r: i } });
      });
    }
  }
  map.getSource("nshape")?.setData(fc(shp));
  nearShapeHot(null);
  // пока на карте объекты — остальные квартиры приглушены, цены скрыты: открытая
  // квартира и её окружение не теряются среди соседних точек
  const on = feats.length > 0;
  const home = document.querySelector(".near-home"); if (home) home.hidden = !on;
  const nl = document.querySelector(".map-legend .ml-near");
  if (nl) {
    nl.hidden = !on;
    // справа карту закрывает шторка карточки — легенда переносится до неё
    const lg = nl.closest(".map-legend"), sh = $("#sheet");
    if (lg) lg.style.maxWidth = on && sh && !sh.hidden && innerWidth > 700
      ? `${Math.max(240, $("#map").offsetWidth - sh.offsetWidth - 40)}px` : "";
    const axs = [...new Set(feats.map((f, i) => (layers[nearObjs.rows[i][0][0]] || [])[3]))].filter((x) => x != null && x <= 2).sort();
    if (on) nl.innerHTML = (nearObjs.tab === "neg"
        ? `<span><i class="ml-d" style="background:${c}"></i>${esc(tr("leg_neg"))}</span>`
          + (nearObjs.rows.some((r) => r[2]) ? `<span><i class="ml-d" style="background:var(--bad-weak)"></i>${esc(tr("leg_weak"))}</span>` : "")
        : axs.map((x) => `<span><i class="ml-d" style="background:var(--ax-${x})"></i>${esc(axisName(x))}</span>`).join("")
          + (nearObjs.rows.some((r) => r[2]) ? `<span><i class="ml-d ml-lo"></i>${esc(tr("leg_far"))}</span>` : ""))
      + (nearObjs.tab === "neg" ? `<span><i class="ml-shape" style="background:${c}"></i>${esc(tr("leg_shape"))}</span>` : "")
      + `<span><i class="ml-link" style="border-color:${nearObjs.tab === "neg" ? c : "var(--ink-2)"}"></i>${esc(tr("leg_link"))}</span>`;
    legLayout();   // легенда стала выше — легенды слоёв над ней
  }
  map.setPaintProperty("apts", "circle-opacity", on ? ["case", ["==", ["get", "id"], nearObjs.id], .95, .22] : .92);
  map.setLayoutProperty("apts-price", "visibility", on || !layerOn.has("apts") ? "none" : "visible");   // «Квартиры» выключены — цены не возвращаем
  map.getSource("nlink")?.setData(fc([]));
  if (fit && a?.lat != null) {
    const b = new ml.LngLatBounds([a.lon, a.lat], [a.lon, a.lat]);
    const near = nearObjs.rows.map(([d], k) => [d[1], feats[k]]).sort((x, y) => x[0] - y[0]);
    const fitSet = near.filter(([m]) => m <= NEAR_FIT_M);
    (fitSet.length >= 3 ? fitSet : near.slice(0, 3)).forEach(([, f]) => b.extend(f.geometry.coordinates));
    map.fitBounds(b, { padding: mapPad(60), maxZoom: 16, duration: 500 });
  }
}
/* Подсветка формы объекта строки под курсором (rowIdx — номер строки, свойство r формы);
 * null — ничего не подсвечено (-2 не совпадёт ни с одной строкой) */
function nearShapeHot(rowIdx) {
  if (!map.getLayer("nshape-line")) return;
  const isHot = ["==", ["get", "r"], rowIdx == null ? -2 : rowIdx];
  map.setPaintProperty("nshape-line", "line-width", ["case", isHot, 4.5, 2]);
  map.setPaintProperty("nshape-line", "line-opacity", ["case", isHot, 1, .7]);
  map.setPaintProperty("nshape-fill", "fill-opacity", ["case", isHot, .38, .14]);
}
function nearObjHot(i, from) {
  if (i === nearHot || !mapReady || !map.getSource("nobj")) return;
  if (nearHot != null) map.setFeatureState({ source: "nobj", id: nearHot }, { hot: false });
  document.querySelectorAll(".drow.hot").forEach((r) => r.classList.remove("hot"));
  nearHot = i;
  const link = [];
  nearShapeHot(i);
  if (i != null) {
    map.setFeatureState({ source: "nobj", id: i }, { hot: true });
    const row = nearObjs.rows.find(([, k]) => k === i);
    const a = state.all.find((x) => x.id === nearObjs.id) || archIndex()?.get(nearObjs.id);
    if (row && a?.lat != null) {
      const [la, lo] = row[0][3].split(",").map(Number);
      link.push({ type: "Feature", geometry: { type: "LineString", coordinates: [[a.lon, a.lat], [lo, la]] },
                  properties: { c: nearRowColor(row[0], row[2], distData?.layers || []) } });
    }
    if (from === "map") document.querySelector(`.drow[data-ni="${i}"]`)?.classList.add("hot");
  }
  map.getSource("nlink")?.setData(fc(link));
}

// dist-slot целиком: реальные данные, если уже загружены этим сеансом, иначе полка
function distSlotHtml(a) {
  return distData ? distHtml(a.id) : distShellHtml();
}

/* «Снято с продажи (N)» — отдельным блоком сразу за «Что рядом». N — из apartments.json (a.rm),
 * сами объявления грузятся при раскрытии блока. */
// два блока — прежние объявления этой квартиры и соседи по дому
function remSlotHtml(a) {
  if (!a.rm) return "";
  if (remData && !remFailed) return removedHtml(a, "same") + removedHtml(a, "other");
  const nSame = (a.pv || []).length, nOther = a.rm - nSame;
  const shell = (part, n) => n ? `<details class="ds-box fold rem" data-rem="${part}"><summary><span class="ds-section-label">${tr(part === "same" ? "rem_same" : "rem_other")} · ${n}</span></summary>
    <div class="fold-body"><div class="gap-note">${tr(remFailed ? "load_fail" : "dwait")}</div></div></details>` : "";
  return shell("same", nSame) + shell("other", nOther);
}

function bindRemLazyLoad(a) {
  $("#rem-slot")?.querySelectorAll("details[data-rem]").forEach((det) => {
    det.addEventListener("toggle", () => {
      if (!det.open) return;
      const part = det.dataset.rem;
      // remData мог доехать другим путём (слой снятых на карте, список) после отрисовки
      // заглушки — перерисовываем и в этом случае
      const say = (k) => { const n = det.querySelector(".gap-note"); if (n) n.textContent = tr(k); };
      if (!remData) say("dwait");
      loadRemoved().then(() => {
        const slot = $("#rem-slot");
        if (state.activeId !== a.id || !slot) return;
        if (remFailed) { say("load_fail"); return; }
        slot.innerHTML = remSlotHtml(a);
        const d = slot.querySelector(`details[data-rem="${part}"]`);
        if (d) d.open = true;
      });
    });
  });
}

// прежние объявления этой квартиры отобраны при выгрузке — export.py::attach_previous
const sameFlat = (a, r) => (a.pv || []).includes(r.id);

/* Догружает dist.json и снятые, когда юзер раскрыл «Что рядом» — открытие карточки остаётся
 * дешёвым. Обработчик живёт до подмены innerHTML; повторное раскрытие до загрузки безвредно. */
function bindDistLazyLoad(a) {
  const det = $("#dist-slot")?.querySelector("#dist-lazy");
  if (!det) return;
  det.addEventListener("toggle", () => {
    if (!det.open) return;          // distData мог доехать после заглушки — всё равно перерисовать
    const say = (k) => { const n = det.querySelector(".gap-note"); if (n) n.textContent = tr(k); };
    if (!distData) say("dwait");
    loadHeavy().then(() => {
      if (state.activeId !== a.id) return;   // юзер уже смотрит другую квартиру
      if (!distData) { say("load_fail"); return; }      // слушатель цел: свернуть и раскрыть — ещё попытка
      const slot = $("#dist-slot");
      if (!slot) return;
      slot.innerHTML = distSlotHtml(a);
      // innerHTML сбрасывает open — раскрываем заново, чтобы контент не
      // "захлопнулся" перед носом у того, кто его только что раскрыл
      const first = slot.querySelector("details");
      if (first) first.open = true;
    });
  });
}

/* Клик по кнопкам сортировки «Что рядом» — переключает distSortMode и перерисовывает #dist-slot,
 * сохраняя раскрытые <details>. Слушатель на самом #dist-slot (подменяется innerHTML, не узел),
 * поэтому переживает и bindDistLazyLoad. */
function bindDistSort(a) {
  const slot = $("#dist-slot");
  if (!slot) return;
  slot.addEventListener("click", (e) => {
    const t = e.target.closest(".dtab");
    if (t && distData) {   // повторное нажатие на открытую — свернуть
      distTab = distTab === t.dataset.dt ? null : t.dataset.dt;
      slot.innerHTML = distSlotHtml(a);
      const d = slot.querySelector("details"); if (d) d.open = true;
      slot.querySelector(`.dtab[data-dt="${t.dataset.dt}"]`)?.focus();   // разметка новая — фокус на той же кнопке
      syncNearObjs(true);
      return;
    }
    const btn = e.target.closest(".dsort-btn");
    if (!btn || !distData) return;
    const mode = btn.dataset.sort;
    if (mode === distSortMode) return;
    distSortMode = mode;
    const open = [...slot.querySelectorAll("details")].map((d) => d.open);
    slot.innerHTML = distSlotHtml(a);
    slot.querySelectorAll("details").forEach((d, i) => { d.open = open[i] ?? false; });
    slot.querySelector(`.dsort-btn[data-sort="${mode}"]`)?.focus();
  });
  // свернули/раскрыли «Что рядом» — точки на карте вслед (toggle не всплывает)
  slot.addEventListener("toggle", (e) => {
    if (e.target.matches("details.dist")) syncNearObjs(e.target.open);
    else if (e.target.matches("details.dmore")) { nearMore = e.target.open; syncNearObjs(false); }
  }, true);
  const rowOf = (e) => e.target.closest?.(".drow[data-ni]");
  slot.addEventListener("mouseover", (e) => { const r = rowOf(e); nearObjHot(r ? Number(r.dataset.ni) : null, "list"); });
  slot.addEventListener("mouseleave", () => nearObjHot(null, "list"));
  // телефон: нажатие на строку (не на ссылку) — показать объект на вкладке «Карта»
  slot.addEventListener("click", (e) => {
    const r = rowOf(e);
    if (!r || e.target.closest("a")) return;
    const row = nearObjs.rows.find(([, k]) => k === Number(r.dataset.ni));
    if (!row) return;
    if (isPhone()) { nearPhoneFocus(row); return; }
    // компьютер: к объекту на карте (с учётом шторки справа), подсветка остаётся
    const [la, lo] = row[0][3].split(",").map(Number);
    mapTo(la, lo, 16, 500);
    nearObjHot(row[1], "list");
  });
}

/* Телефон: карточка и карта — разные экраны. Шторку прячем, не закрывая:
 * точки остаются, а кнопка «‹ К квартире» над картой возвращает карточку. */
function phoneMap(then) {
  $("#sheet").hidden = true;
  $("#tab-map")?.click();
  let back = $("#near-back");
  if (!back) {
    back = document.createElement("button");
    back.id = "near-back"; back.type = "button"; back.className = "near-back";
    document.body.appendChild(back);
    back.onclick = () => { back.hidden = true; $("#tab-list")?.click(); $("#sheet").hidden = false; nearObjHot(null); };
  }
  back.textContent = tr("near_back");
  back.hidden = false;
  setTimeout(() => { nearObjsPaint(false); then(); }, 60);
}
function nearPhoneFocus(row) {
  const [la, lo] = row[0][3].split(",").map(Number);
  phoneMap(() => { mapTo(la, lo, 15.5, 400); nearObjHot(row[1], "list"); });
}

/* «На карте» на строке адреса в карточке: окружение квартиры крупно. Телефон — вкладка «Карта» с возвратом к
 * карточке («‹ К квартире»); компьютер — список убран, карта шире. Повторное нажатие или закрытая
 * карточка возвращают список: убрали его мы, а не человек, поэтому выбор не запоминается. */
function aroundOnMap(a) {
  highlightMarker(a.id);
  if (isPhone()) { phoneMap(() => mapTo(a.lat, a.lon, 15.5, 400)); return; }
  if (aroundOn) { setCollapsed(false, false); return; }
  const wasOpen = !state.collapsed;
  if (wasOpen) setCollapsed(true, false);
  aroundOn = wasOpen;
  $("#around-btn").setAttribute("aria-pressed", String(aroundOn));
  setTimeout(() => mapTo(a.lat, a.lon, 15.5, 500), wasOpen ? 260 : 0);      // после setCollapsed: карта уже шире
}

let cardTracked = false;   // воронка: «открыл квартиру» — один раз за открытие страницы
/* «Параметры» в карточке — по тем же группам, что и сравнение. Группа строки — по её подписи;
 * всё, чего нет в списке (места из профиля, «до работы»), — в «Расположение». */
function factsGroupsHtml(rows) {
  const G = {
    cmp_g_price: ["f_listed", "f_xpark", "f_stor", "f_real", "f_deals", "f_own"],
    cmp_g_flat: ["f_area2", "f_rooms2", "f_floor", "f_lift", "f_year2", "f_market2", "f_cond2", "f_heat", "f_windows", "f_net"],
    cmp_g_ad: ["f_comm", "f_mortg", "f_seller2", "f_since", "f_checked", "arch_period"],
  };
  const of = (k) => {
    for (const [g, keys] of Object.entries(G))
      if (keys.some((x) => { const l = tr(x); return typeof l === "string" ? l === k : Object.values(l).includes(k); })) return g;
    return "cmp_g_place";
  };
  const order = ["cmp_g_price", "cmp_g_flat", "cmp_g_place", "cmp_g_ad"];
  return order.map((g) => {
    const rs = rows.filter(([k]) => of(k) === g);
    if (!rs.length) return "";
    return `<p class="facts-g">${esc(tr(g))}</p><dl class="facts">${rs.map(([k, v]) =>
      `<dt>${k}</dt><dd>${v && typeof v === "object" ? v.html : esc(v)}</dd>`).join("")}</dl>`;
  }).join("");
}

function openSheet(a) {
  // снятая с полным снимком: сперва его кусок (фото, оси), потом карточка
  if (a.off && a.needSnap) return loadSnap(a).then(() => { if (!a.needSnap) openSheet(a); });
  if (!cardTracked) { cardTracked = true; trackEvent("card"); }
  state.activeId = a.id;   // единственный источник истины: и select(), и #cmp-close идут сюда
  // открытая карточка — в адресе (?card=): его можно скопировать и отправить
  if (sheetCardId !== a.id) { sheetCardId = a.id; syncUrl(); }
  if ($("#near-back")) $("#near-back").hidden = true;   // «‹ К квартире» вела к прежней карточке
  // Снятая с продажи (a.off): та же карточка с пометкой «Снято», серой последней ценой и сроком
  // продажи; без сравнения и «Что рядом». Без снимка (a.full=false) — без фото и осей, с пояснением.
  const arch = !!a.off;
  const backId = arch ? sheetBackNext : null;
  sheetBackNext = null;
  state.activeArch = arch;
  // Опекуна фокуса (sheetOpenerId) здесь не ставим: к моменту вызова activeElement часто уже
  // "body" (paintWindow() пересобрал DOM). Его выставляет вызывающий код до перерисовки.

  const rows = [
    [tr("f_ppm"), a.ppm ? `${nf.format(Math.round(a.ppm))} zł` : "—"],
    [tr("f_area2"), a.a != null ? `${a.a.toLocaleString(LANG === "pl" ? "pl-PL" : "ru-RU", { maximumFractionDigits: 2 })} ${tr("m2")}` : "—"],
    [tr("f_rooms2"), a.r ?? "—"],
    [tr("f_floor"), a.fl != null ? `${floorTxt(floorNo(a))}${a.tf ? ` ${tr("f_of")} ${a.tf}` : ""}` : "—"],
    [tr("f_year2"), a.by ?? (a.un?.includes("by") ? tr("unk_v") : "—")],
    ...(a.un?.includes("l") ? [[tr("f_lift"), tr("unk_v")]] : []),
    [tr("f_seller2"), LABEL.ut[a.ut] ?? "—"],
    // комиссия и место в гараже — из текста объявления (costs.py); не указанная комиссия
    // агентства — 2% с пометкой «уточнить»
    // порядок: цена, паркинг и кладовка («150 000 zł (по желанию)»), «Реальная цена» — продавцу
    // со всеми возможными паркингом и кладовкой (xr + xo), «Владение». Комиссия — в «Объявлении»,
    // налоги и вся сумма сделки — в отчёте (юзер 16.12.2026)
    ...(a.p ? [[tr("f_listed"), `${nf.format(a.p)} zł`]] : []),
    [tr("f_xpark"), extraText(a.pst, a.ps || a.pk, a.pkt === "mixed", a.pn || (a.ps || a.pk ? 1 : null))],
    [tr("f_stor"), extraText(a.sst, a.sp)],
    ...(a.p ? [[tr("f_real"), `${nf.format(a.rp ?? a.p)} zł`]] : []),
    // сделки дома или вокруг — проверить самому на чужом сайте (просьба юзера 27.12); у снятых нет
    ...(a.lat != null && !arch && (a.dw || (a.blur || 0) < 100) ? [[tr("f_deals"), { html: `<a href="${esc(dealsUrl(a))}" target="_blank" rel="noopener">${esc(tr(a.dw ? "deals_house" : "deals_near"))}\u00a0↗</a>` }]] : []),
    ...(a.cms ? [[tr("f_comm"), commText(a)]] : []),
    // ипотеку на квартиру не дадут — из описания (ad_facts.no_mortgage); не сказано — строки нет
    ...(a.mg ? [[tr("f_mortg"), tr("mortg_no")[a.mg]]] : []),
    [tr("f_market2"), LABEL.mt[a.mt] ?? "—"],
    [tr("f_cond2"), LABEL.cs[a.cs] ?? (a.un?.includes("cs") ? tr("unk_v") : "—")],
    [tr("f_heat"), tr("ht_full")[a.ht] ?? "—"],   // отопление — как в боте (19.10.2026)
    // стороны света окон — из описания (textflags.orientation); не сказано — строки нет
    ...(a.or ? [[tr("f_windows"), a.or.map((s) => tr("or_side")[s]).join(", ")]] : []),
    // минуты всегда, и для далёкого метро (решение юзера 17.12) — и в списке, и в боте
    [tr("f_metro"), a.wm == null ? "—" : `${a.wm} ${tr("min")}${a.mn ? ` (${a.mn})` : ""}`],
    [tr("f_noise"), noiseText(a)],
    [tr("f_school"), a.se != null ? `${Math.round(a.se)}%` : "—"],
    // Интернет в доме — ссылкой на государственную карту SIDUSIS по координатам (их данные по
    // адресу закрыты капчей). У снятых строки нет.
    ...(a.lat != null && !arch && (a.blur || 0) < 100 ? [[tr("f_net"), { html: `<a href="${esc(netUrl(a))}" target="_blank" rel="noopener">${esc(tr("net_check"))}\u00a0↗</a>` }]] : []),
    [tr("f_own"), ownCost(a) ? { html: ownHtml(a) } : "—"],
    ...(arch ? [[tr("arch_period"), archPeriod(a)]]
      : [[tr("f_since"), fmtDate(a.seen) ?? "—"], [tr("f_checked"), checkedText(a)]]),
  ].filter(([k, v]) => !arch || (v !== "—" && k !== tr("f_own")));   // у снятой — без пустых строк и расчёта владения
  // «Дорога до дома» — только в личной сборке: в публичной изохрон нет
  if (!arch) state.places.forEach((pl, i) => {
    const m = state.placeTimes[i]?.[a.id];
    if (m == null) return;
    const w = state.placeWalk[i]?.[a.id], alt = state.placeAlt[i]?.[a.id];
    // значение — готовый HTML ({html}): основная строка + пешая часть + автобус второй строкой
    rows.push([esc(pl.name), { html: esc(`${m} ${tr("min")} · ${modeWords(placeModes(i, a.id))}`) + rateHelpBtn(false, "commute") +   // имя места вводит юзер — экранируем
      (w != null && w >= 1 ? `<span class="place-sub">${esc(tr("walk_to_stop")(w))}</span>` : "") +
      (alt != null ? `<span class="place-sub">${esc(tr("alt_bus")(alt))}</span>` : "") }]);
  });
  // личная сборка с ?iso= (зоны от адреса из бота) — если мест нет
  if (!arch && !state.places.length) {
    const cm = commute(a.id);
    if (cm != null) rows.push([tr("f_commute2"), `${cm} ${tr("min")}`]);
  }

  $("#sheet-body").innerHTML = `
    ${backId ? `<button type="button" class="sheet-back" id="sheet-back">${CHEV_L} ${esc(tr("back_flat"))}</button>` : ""}
    ${arch ? archTagHtml(tr("arch_tag")(fmtDate(a.off))) : ""}
    <div id="ph-slot">${galleryHtml(a)}</div>
    <div class="sh-head">
      <div class="c2-top">
        <div>${arch && a.p ? `<span class="arch-last">${tr("arch_last")}</span> ` : ""}<span class="price${arch ? " price--arch" : ""}">${money(a.p)}</span>
          ${a.ppm ? `<span class="c2-ppm">${nf.format(Math.round(a.ppm))} ${tr("ppm_u")}</span>` : ""}</div>
        ${arch ? "" : visitBtnHtml(a)}
        ${scoreHtml(a)}
      </div>
      <div class="sh-line"><h2 id="sheet-h2">${esc([a.d, [a.sd, a.st].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || tr("noaddr"))}</h2>${aroundBtnHtml(a)}</div>
      ${a.ap ? `<div class="approx-note">${esc(tr("approx_t")(a.ap))}</div>` : ""}
      <div class="c2-facts">${arch ? "" : resTag(a)}${isOlx(a.u) ? `<span class="ds-tag">${esc(tr("olx_s"))}</span>` : ""}${esc([a.a ? num(a.a, " " + tr("m2")) : null, a.r != null ? `${a.r} ${tr("rooms_s")}` : null,
        a.fl != null ? `${tr("c2_floor")} ${floorNo(a)}${a.tf ? "/" + a.tf : ""}` : null, a.by ? String(a.by) : null].filter(Boolean).join(" · "))}</div>
      <div class="sh-actions">
        ${arch ? `<a class="ds-btn ds-btn--primary ds-btn--main sh-main" href="${esc(safeUrl(a.u))}" target="_blank" rel="noopener">${tr(isOlx(a.u) ? "arch_olx" : "arch_otodom")}</a>`
          : `<a class="ds-btn ds-btn--primary ds-btn--main sh-main" href="?report=${encodeURIComponent(a.id)}&lang=${LANG}" target="_blank" rel="noopener">${REPORT_SVG}${tr("sh_report")}</a>`}
        <button class="ds-icon-btn ds-icon-btn--main sh-btn${state.favorites.has(favKey(a)) ? " on" : ""}" id="sheet-fav-icon" title="${esc(tr(state.favorites.has(favKey(a)) ? "unfav_t" : "fav_t"))}"
                aria-label="${esc(tr(state.favorites.has(favKey(a)) ? "unfav" : "fav"))}">${HEART(state.favorites.has(favKey(a)))}</button>
        <button class="ds-icon-btn ds-icon-btn--main sh-btn" id="sheet-hide-icon" title="${esc(tr(state.hidden.has(hideKey(a)) ? "unhide_t" : "hide_t"))}"
                aria-label="${esc(tr(state.hidden.has(hideKey(a)) ? "unhide" : "hide"))}">${HIDE_ICON(state.hidden.has(hideKey(a)), true)}</button>
      </div>
      ${arch ? `<div class="sh-row2 sh-row2--1">${streetViewHtml(a)}</div>` : `<div class="sh-row2${a.pl ? " sh-row2--4" : ""}">
        <a class="ds-btn ds-btn--head" href="${esc(safeUrl(a.u))}" target="_blank" rel="noopener">${tr(isOlx(a.u) ? "sh_ad_olx" : "sh_ad")}</a>
        ${a.pl ? `<button type="button" class="ds-btn ds-btn--head" id="plan-btn">${tr("sh_plan")}</button>` : ""}
        <button type="button" class="ds-btn ds-btn--head" id="cmp-btn"></button>
        ${streetViewHtml(a)}</div>`}
    </div>
    ${arch && !a.full ? `<p class="ds-box arch-note">${esc(tr("arch_note"))}</p>` : ""}
    <div class="ds-box sumbox sumlist">
      ${flatHtml(a, rows.filter(([k]) => k !== tr("f_ppm")))}
      ${arch ? "" : `<div id="pt-slot">${ptHtml(a)}</div>`}
      ${axesBoxHtml(a)}
      ${noteHtml(a)}
    </div>
    ${wantTagsHtml(a, arch ? ["nt"] : ["vi", "nt"]) /* в карточке уже есть кнопка «Посещённая» в шапке и сама заметка */}
    ${arch ? "" : `<div id="dist-slot">${distSlotHtml(a)}</div><div id="rem-slot">${remSlotHtml(a)}</div>`}
    ${a.dev ? `<div class="sheet-links">
      <a class="ds-btn" href="${esc(safeUrl(a.dev))}" target="_blank" rel="noopener">${tr("devall")}</a>
    </div>` : ""}`;
  $("#sheet").hidden = false;
  $("#sheet-close").focus();
  if (!arch) bindCompare(a);
  bindGallery(a);
  if ($("#around-btn")) $("#around-btn").onclick = () => aroundOnMap(a);
  const planBtn = $("#plan-btn");
  if (planBtn) planBtn.onclick = () => openViewer(a, "plan");
  bindDistSort(a);
  syncNearObjs(true);   // «Что рядом» уже раскрыт с прошлой карточки — точки сразу
  $("#sheet-hide-icon").onclick = () => toggleHide(a.id);
  $("#sheet-fav-icon").onclick = () => toggleFavorite(a.id);
  /* Фото/дистанции при первом открытии карточки; пришли — дорисовываем, ЕСЛИ:
   *  1) пользователь всё ещё смотрит ТУ ЖЕ квартиру (activeId не сменился)
   *  2) шторка всё ещё в режиме карточки, а не переключена на сравнение —
   *     openCompare() кладёт в #sheet-body таблицу БЕЗ #ph-slot/#dist-slot,
   *     и querySelector вернул бы null; .innerHTML на null бросил бы
   *     необработанное исключение внутри промиса. Проверяем реальное наличие
   *     узла, а не только activeId. */
  if (!photosReady(a.id) && !arch) {
    loadPhotos(a.id).then(() => {
      const slot = $("#ph-slot");
      if (state.activeId === a.id && slot) {
        slot.innerHTML = galleryHtml(a);
        bindGallery(a);
      }
    });
  }

  // dist.json и снятые здесь не грузим — только когда юзер раскроет «Что рядом»
  // (bindDistLazyLoad); уже загружены — distSlotHtml() вставила готовое.
  if (!distData && !arch) {
    bindDistLazyLoad(a);
  }
  if (!remData && !arch) bindRemLazyLoad(a);

  // сделки рядом и история цены: файлы маленькие — грузим при первом открытии карточки и
  // перерисовываем «Цену и торг» (итог в его строке зависит от обоих)
  if (!arch && !(rcnData && histData)) {
    Promise.allSettled([loadRcn(), loadHist()]).then(() => {
      const slot = $("#pt-slot");
      if (state.activeId === a.id && slot) { slot.innerHTML = ptHtml(a); bindFold(slot); }
    });
  }
  bindFold($("#sheet-body"));
  $("#sheet-back")?.addEventListener("click", () => { const b = findApt(backId); if (b) { openSheet(b); $("#sheet").scrollTop = 0; } });
  // Рейтинг словами: объекты рядом — из dist.json, грузим при раскрытии «Рейтинга»
  const bindAx = () => {
    const axf = $("#ax-fold");
    if (!axf || distData || arch || state.activeId !== a.id) return;
    const go = () => loadHeavy().then(() => {
      const f = $("#ax-fold");
      if (state.activeId !== a.id || !f) return;
      f.outerHTML = axesBoxHtml(a); bindFold($("#sheet-body"));
      if (!distData) setTimeout(() => watchAx(), 300);       // не загрузилось: свернуть и раскрыть — ещё попытка
    });
    const watchAx = () => $("#ax-fold")?.addEventListener("toggle", (e) => { if (e.target.open) go(); else watchAx(); }, { once: true });
    if (axf.open) go(); else watchAx();
  };
  bindAx();
  bindNote(a);
  bindVisit(a);
  linesCard(a);
}

/* ── «Торг» — одна строка аргументов из того, что уже известно ──────────────
 * Срок в продаже (a.seen — с учётом переразмещений), снижения цены (hist.json)
 * и цена против сделок рядом (rcn.json). Два и больше аргумента — «стоит
 * поторговаться»; цена заметно ниже сделок — «торговаться необязательно»; без
 * аргументов строки нет (не шумим). Как отчёт для торга у Podkluczyk, но из
 * открытых данных. */
/** «Торг» текстом — общий для карточки (ptHtml) и отчёта (reportHtml). Числа считает
 *  0.common/trade.py при выгрузке (a.tr) — те же, что в отчёте бота; здесь только подписи. */
const tradeHas = (a, code) => !!a.tr?.ar?.some(([c]) => c === code);
// с какими сделками сравнили цену: h — в этом доме, s — в домах похожего возраста, n — рядом (trade.deal_kind);
// gh — у снятых до 26.12.2026, их снимок не пересчитывается
const dealKind = (a) => a.tr?.k || (a.tr?.gh ? "h" : "n");
const dealsW = (a) => tr({ h: "deals_w_house", s: "deals_w_similar", n: "deals_w_near" }[dealKind(a)]);
const monthIn = (iso) => `${tr("months_in")[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;       // «июне 2025»
function tradeInfo(a, brief = false) {
  const t = a.tr;
  if (!t) return null;
  const text = {
    days: (d) => tr("trade_days")(d, t.ud),     // ud — обычный срок в районе (0.common/trade.py)
    drops: ([k, v]) => tr("trade_drops")(k, nf.format(v), pctOf(v, t.p0)),
    // перевыставление прячет срок на рынке и историю цены — довод для торга
    relist: (k) => tr("trade_times")(k),
    gap: (g) => (brief ? tr("pt_gap") : tr("trade_gap")(g, dealsW(a))),
    bought: ([p, d]) => (brief ? tr("pt_bought")(monthIn(d)) : tr("trade_bought")(p, monthIn(d))),
  };
  const args = (t.ar || []).map(([code, v]) => text[code](v));
  // подъём цены — факт, на вывод не влияет; копии у других продавцов — в «Правде об объявлении»
  const facts = t.up ? [tr("trade_raised")(t.up[0], nf.format(t.up[1]))] : [];
  let verdict, cls = "";
  if (t.v === "none") { args.push(brief ? tr("pt_cheap") : tr("trade_cheap")(-t.g, dealsW(a))); verdict = tr("trade_none"); }
  else if (t.v === "strong") { verdict = tr("trade_strong"); cls = "good"; }
  else if (t.v === "some") verdict = tr("trade_some");
  else if (facts.length) verdict = facts.shift();
  else return null;
  return { args, facts, verdict, cls };
}

/* ── «Правда об объявлении» ──────────────────────────────────────────────────────
 * Обещания из текста против данных (export: a.tc, adcheck.py) и то, чего объявление не
 * говорит: перевыставления, повторы у других и у того же продавца и по какой цене, не указанные
 * czynsz и комиссия. */
function truthParts(a) {
  const mark = (v) => `<span class="tru-m tru-m--${v === 1 ? "ok" : v === 0 ? "bad" : "na"}">${v === 1 ? "✓" : v === 0 ? "✗" : "≈"}</span>`;
  const claims = (a.tc || []).map(([code, q, v, ...f]) => {
    // f: [мин пешком, метры, название]; у quiet — [дБ, источник]; лес — по расстоянию
    const fact = code === "quiet" ? tr("tru_quiet")(f[0], f[1] ? tr("ns_" + f[1]) : null)
      : tr("tru_near")(tr("tru_l")[code], code === "forest" ? null : f[0], f[1] != null ? fmtM(f[1]) : null,
        code === "forest" || !f[2] ? null : f[2].replace(/\s+(im\.|z Oddział|nr \d+ im\.).*$/i, ""));
    // цитата обрезана внутри скобки («Żłobek (250 m —») — режем до скобки
    const qq = (q.match(/\(/g) || []).length > (q.match(/\)/g) || []).length ? q.slice(0, q.lastIndexOf("(")).replace(/[\s,—–-]+$/, "") : q;
    return `<li>${mark(v)}<span><q>${esc(qq)}</q> — ${esc(fact)}</span></li>`;
  });
  const facts = [];
  if (a.rl && a.seen) facts.push(tr("tru_relist")(a.rl, fmtDate(a.seen)));
  const cp = copiesBySeller(a.sr ? {} : a, (ut) => LABEL.ut[ut]);
  const prices = (ps) => ps.map((p) => nf.format(p)).join(" / ");
  const copies = [
    cp.others.length ? tr("tru_copies")(cp.others.map(([n, ps]) => `${n}${ps.length ? ` — ${prices(ps)}` : ""}`).join(", ")) : null,
    cp.ownN ? tr("tru_again")(cp.ownN, prices(cp.own)) : null,
  ].filter(Boolean);
  facts.push(...copies);
  if (a.ap) facts.push(tr("tru_approx"));
  if (!a.czs) facts.push(tr("tru_nocz"));   // и у первички — как в «Владении» (рой 11.12.2026)
  if (a.cms === "yes" || a.cms === "est" || a.cms === "addr") facts.push(tr("tru_nocm"));
  const bad = (a.tc || []).filter((t) => t[2] === 0).length;
  // все обещания «на грани» (≈) — не подтверждаются и не опровергаются
  const ok = !bad && (a.tc || []).some((t) => t[2] === 1);
  const sum = bad ? tr("tru_bad")(bad) : ok ? tr("tru_ok") : facts[0];
  return { claims, facts, copies, bad, ok, sum, mark };
}

/* ── Свёрнутые блоки карточки ────────────────────────────────────────────────────
 * «История цены» и «Цены сделок рядом» — <details> с итогом в строке summary. Раскрыт ли блок,
 * помним (wf_fold): открыл раз — открыт и у следующих квартир. */
function foldOpen(name, dflt = false) {
  try {
    const st = JSON.parse(localStorage.getItem("wf_fold") || "{}");
    return name in st ? !!st[name] : dflt;
  } catch { return dflt; }
}
function foldSave(name, open) {
  try {
    const st = JSON.parse(localStorage.getItem("wf_fold") || "{}");
    st[name] = open;
    localStorage.setItem("wf_fold", JSON.stringify(st));
  } catch {}
}
function bindFold(root) {
  root?.querySelectorAll("details[data-fold]").forEach((d) => { d.ontoggle = () => foldSave(d.dataset.fold, d.open); });
  root?.querySelectorAll("button[data-more]").forEach((b) => {      // кнопки внутри «Цены и торга»
    b.onclick = () => {
      const open = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(open));
      $(`#pt-${b.dataset.more}`).hidden = !open;
      foldSave(b.dataset.more, open);
    };
  });
}

/* ── «Посещённая» ─────────────────────────────────────────────────────────────────
 * Отметка «был на просмотре» — ставит сам юзер. Ключ и хранение — как у заметки: localStorage
 * wf_visited {ключ: {v, at}}, при входе по личной ссылке — ещё профиль (prefs.visited), слияние
 * по времени правки at; снятая отметка — {v: false, at}, чтобы другое устройство не вернуло её. */
function loadVisited() {
  try { state.visited = JSON.parse(localStorage.getItem("wf_visited") || "{}") || {}; } catch { state.visited = {}; }
}
const isVisited = (a) => !!state.visited?.[favKey(a)]?.v;

/* «Посещённая» — в строке цены перед рейтингом, как «Сравнить» в списке */
function visitBtnHtml(a) {
  const on = isVisited(a);
  return `<button type="button" class="ds-chip visit-btn" id="visit-btn" aria-pressed="${on}" title="${esc(tr("visit_t"))}">${on ? "✓ " : ""}${esc(tr("wa").vi)}</button>`;
}

/* Свёрнутая строка «Параметров»: площадь · комнаты · этаж · год · владение */
function factsSum(a) {
  const o = ownCost(a);
  return [a.a ? num(a.a, " " + tr("m2")) : null, a.r != null ? `${a.r} ${tr("rooms_s")}` : null,
    a.fl != null ? `${tr("c2_floor")} ${floorNo(a)}` : null, a.by ? String(a.by) : null,
    o ? `${tr("f_own").toLowerCase()} ${nf.format(Math.round(o.total))} ${tr("mo")}` : null].filter(Boolean).join(" · ");
}

/* ── Блоки карточки под кнопками: «Квартира», «Цена и торг», «Правда об объявлении», «Рейтинг»,
 * «Моя заметка» — один список раскрывающихся строк. В строке — то, чего нет в шапке карточки. */
function foldHtml(name, label, sum, body, cls = "") {
  return `<details class="srow fold ${cls}" data-fold="${name}"${foldOpen(name) ? " open" : ""}>
    <summary><span class="ds-section-label">${label}</span><span class="fold-sum">${sum}</span></summary>
    <div class="fold-body">${body}</div></details>`;
}

const capFirst = (t) => t.charAt(0).toUpperCase() + t.slice(1);

/* Паркинг / кладовка: «150 000 zł (по желанию)»; в цене или нет данных — словом (pst/sst) */
function extraText(st, price, from = false, n = null) {
  // «обязательно ли — уточнить на просмотре» рядом с ценой — коротко: «(уточнить)»
  const w = price && st === "ask" ? tr("xst_ask_s") : tr("xst")[st || "none"], cnt = n ? `${tr("park_n")(n)} · ` : "";
  return price && st !== "incl" ? `${cnt}${from ? tr("park_from") + " " : ""}${nf.format(price)} zł (${w})` : cnt + (cnt ? w : capFirst(w));
}

/* «Квартира»: группы фактов (цена, квартира, расположение, объявление), под ними — подраздел
 * «Правда об объявлении», свёрнутый: раскрытие помнится (wf_fold.truth). Не сходится
 * обещание — видно и в строке «Квартиры». */
function flatHtml(a, rows) {
  const o = ownCost(a), tp = truthParts(a);
  const sum = [o ? `${tr("f_own").toLowerCase()} ${o.full ? "" : tr("own_from") + " "}${nf.format(Math.round(o.total))} ${tr("mo")}` : "",
    a.or ? tr("or_short")(a.or.map((s) => tr("or_side")[s]).join(", ")) : "",
    a.ht && tr("ht")[a.ht] ? `${tr("f_heat").toLowerCase()} ${tr("ht")[a.ht]}` : ""].filter(Boolean).join(" · ") || factsSum(a);
  const bad = tp.bad ? `<span class="bad">${esc(tr("tru_bad")(tp.bad))}</span>` : "";
  return foldHtml("facts", tr("flat_t"), [esc(sum), bad].filter(Boolean).join(" · "), factsGroupsHtml(rows) + truthSubHtml(a, tp));
}

/* «Цена и торг»: в строке — цена против сделок и вывод торга; внутри — три блока по порядку: сравнение со
 * сделками, история цены (с прошлой продажей), торг. Каждое число — в одном блоке. */
function ptHtml(a) {
  const t = tradeInfo(a, true), r = rcnData ? rcnParts(a) : null, h = histData ? histParts(a) : null;
  if (!t && !r && !h) return "";
  const sum = [r?.sum, t ? `<span class="${t.cls}">${t.verdict}</span>` : ""].filter(Boolean).join(" · ") || h?.sum || "";
  const part = (title, html) => (html ? `<section class="pt-part"><h4 class="pt-part__t">${title}</h4>${html}</section>` : "");
  const why = t ? [...t.args, ...t.facts] : [];
  const body = part(tr("pt_cmp_t"), r?.body) + part(tr("hist_t"), h?.body)
    + part(tr("trade_t"), t ? `<b class="pt-verdict ${t.cls}">${capFirst(t.verdict)}</b>${
      why.length ? `<ul class="pt-args">${why.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}` : "");
  return foldHtml("pt", tr("pt_t"), sum, body, "pt");
}

/* «Правда об объявлении» — подраздел «Квартиры» после «Объявления»: обещания из текста против
 * данных, чего объявление не говорит, копии у других продавцов. Свёрнут, итог — в заголовке. */
function truthSubHtml(a, tp = truthParts(a)) {
  if (!tp.claims.length && !tp.facts.length && !a.dp?.length) return "";
  const body = (tp.claims.length ? `<ul class="tru-list">${tp.claims.join("")}</ul>` : "")
    + (tp.facts.length ? `<ul class="tru-list">${tp.facts.map((f) => `<li>${tp.mark(null).replace("≈", "•")}<span>${esc(f)}</span></li>`).join("")}</ul>` : "")
    + dupsHtml(a);
  const sum = tp.sum ? `<span class="sub-h__sum${tp.bad ? " bad" : ""}">${esc(tp.sum)}</span>` : "";
  return `<details class="sub-fold tru-fold" data-fold="truth"${foldOpen("truth") ? " open" : ""}>
    <summary><span class="sub-fold__t">${tr("tru_t")}</span>${sum}</summary>${body}</details>`;
}

function bindVisit(a) {
  const b = $("#visit-btn");
  if (!b) return;
  b.onclick = () => {
    const on = !isVisited(a);
    state.visited[favKey(a)] = { v: on, at: Date.now() };
    try { localStorage.setItem("wf_visited", JSON.stringify(state.visited)); } catch {}
    b.setAttribute("aria-pressed", String(on));
    b.textContent = (on ? "✓ " : "") + tr("wa").vi;
    if (state.want.includes("vi")) { rowMeasuredNormal = 0; rowMeasuredGap = 0; apply(false); }
    saveNotesRemote();
  };
}

function mergeVisited(remote) {
  let push = false;
  for (const [k, v] of Object.entries(remote || {})) {
    if (!state.visited[k] || state.visited[k].at < v.at) state.visited[k] = v;
  }
  for (const [k, v] of Object.entries(state.visited)) {
    if (!remote?.[k] || remote[k].at < v.at) push = true;
  }
  try { localStorage.setItem("wf_visited", JSON.stringify(state.visited)); } catch {}
  if (push) saveNotesRemote();
}

/* ── «Моя заметка» ────────────────────────────────────────────────────────────
 * Ключ — как у избранного (favKey): заметка переживает смену главной карточки
 * группы дублей и переразмещение (relistCarry). Хранение: localStorage wf_notes,
 * при входе по ссылке из бота — ещё и профиль на сервере (prefs.notes), слияние
 * по времени правки at. Бот показывает заметку в /favorites и уведомлениях. */
const NOTE_PREVIEW = 90, NOTE_LEN = 4000;   // NOTE_LEN — как в profiles.py
function loadNotes() {
  try { state.notes = JSON.parse(localStorage.getItem("wf_notes") || "{}") || {}; } catch { state.notes = {}; }
  pruneNoteTombstones();
}
const noteOf = (a) => state.notes[favKey(a)]?.t || "";

function noteHtml(a) {
  const t = noteOf(a), draft = noteDraft(a), val = draft ?? t;
  const sum = t ? `<span class="note-sum__text">${esc(t.length > NOTE_PREVIEW ? t.slice(0, NOTE_PREVIEW) + "…" : t)}</span>`
                : `<span class="note-sum__add">${tr("note_add")}</span>`;
  return `<details class="srow fold note-box"${draft != null ? " open" : ""}>
    <summary><span class="ds-section-label">${tr("note_t")}</span><span class="fold-sum note-sum">${PEN_SVG}${sum}</span></summary>
    <div class="fold-body">
      <textarea class="ds-input note-input" id="note-input" rows="3" maxlength="${NOTE_LEN}"
                aria-label="${esc(tr("note_t"))}" placeholder="${esc(tr("note_ph"))}">${esc(val)}</textarea>
      <div class="note-bar">
        <span class="note-status" id="note-status" role="status" aria-live="polite"></span>
        <span class="note-count" id="note-count"></span>
        <button type="button" class="ds-btn ds-btn--primary note-save" id="note-save">${tr("note_save")}</button>
      </div>
      <p class="ds-note">${tr(profileToken() ? "note_hint" : "note_hint_local")}</p>
    </div>
  </details>`;
}
const PEN_SVG = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"
  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>`;

/* Сохранение заметки явное: кнопка «Сохранить» (и ⌘/Ctrl+Enter), под полем — что с заметкой
 * сейчас. Пока не сохранено, текст живёт черновиком в этом браузере (wf_note_drafts): закрыл
 * карточку или вкладку — не потерял. */
function loadDrafts() { try { return JSON.parse(localStorage.getItem("wf_note_drafts") || "{}") || {}; } catch { return {}; } }
function noteDraft(a) { const d = loadDrafts()[favKey(a)]; return typeof d === "string" ? d : null; }
function putDraft(k, text) {
  const d = loadDrafts();
  text == null ? delete d[k] : (d[k] = text);
  try { localStorage.setItem("wf_note_drafts", JSON.stringify(d)); } catch {}
}

function bindNote(a) {
  const box = $("#sheet-body .note-box"), ta = $("#note-input"), btn = $("#note-save");
  if (!box || !ta || !btn) return;
  const k = favKey(a);
  const fit = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight + 2, innerHeight * 0.6) + "px"; };
  box.ontoggle = () => { if (box.open) { fit(); if (!redrawing) ta.focus(); } };
  const keepDraft = debounce(() => putDraft(k, ta.value.trim() === noteOf(a) ? null : ta.value), 300);
  ta.oninput = () => { keepDraft(); fit(); noteBar(a); };
  ta.onkeydown = (e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); btn.click(); } };
  btn.onclick = async () => {
    btn.disabled = true;
    noteBar(a, "saving");
    const res = await setNote(a, ta.value);
    if (res !== "error") putDraft(k, null);
    noteBar(a, res === "error" ? "error" : null);
  };
  if (box.open) fit();
  noteBar(a);
}

function noteBar(a, mode) {
  const ta = $("#note-input"), st = $("#note-status"), cnt = $("#note-count"), btn = $("#note-save");
  if (!ta || !st || !btn) return;
  const dirty = ta.value.trim() !== noteOf(a);
  cnt.textContent = ta.value.length > NOTE_LEN * 0.8 ? `${ta.value.length} / ${NOTE_LEN}` : "";
  let cls = "", text = "", retry = mode === "error";
  if (mode === "saving") text = tr("note_saving");
  else if (mode === "error") { cls = "is-bad"; text = tr("note_err"); }
  else if (dirty) { cls = "is-warn"; text = tr("note_dirty"); }
  else if (noteOf(a)) {
    // Всегда видно, где лежит заметка: «в профиле» — только если сервер прислал её с тем же
    // временем правки
    const at = state.notes[favKey(a)].at, d = new Date(at);
    const when = `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}, ${d.toTimeString().slice(0, 5)}`;
    const onServer = (state.remoteNotes[favKey(a)]?.at || 0) >= at;
    if (!profileToken()) { cls = "is-ok"; text = tr("note_ok_local")(when); }
    else if (onServer) { cls = "is-ok"; text = tr("note_ok")(when); }
    else { cls = "is-warn"; text = tr("note_not_sent"); retry = true; }
  }
  st.className = "note-status " + cls;
  st.textContent = text;
  btn.textContent = tr(retry ? "note_retry" : "note_save");
  btn.disabled = mode === "saving" || (!dirty && !retry);
}

/* Сохранить заметку: в этот браузер и, если есть профиль, на сервер.
 * Ответ: "profile" — сервер подтвердил; "local" — профиля нет, только браузер;
 * "error" — на сервер не дошло (браузер помнит, черновик остаётся). */
async function setNote(a, text) {
  loadNotesFromTabs();
  const k = favKey(a), t = text.trim().slice(0, NOTE_LEN);
  if ((state.notes[k]?.t || "") !== t) {
    // удаление — пустая заметка со временем правки: иначе профиль/другое устройство при слиянии
    // вернули бы её
    state.notes[k] = { t, at: Date.now() };
    // под прежними номерами — тоже: метка удаления живёт 90 дней, старая заметка вернулась бы после неё
    if (!t) altKeys(a).forEach((x) => { if (state.notes[x]?.t) state.notes[x] = { t: "", at: Date.now() }; });
    try { localStorage.setItem("wf_notes", JSON.stringify(state.notes)); } catch {}
    // с чипом «Есть заметка» заметка меняет состав списка — пересчитать; иначе перерисовать видимые строки
    if (state.want.includes("nt")) { rowMeasuredNormal = 0; rowMeasuredGap = 0; apply(false); } else paintWindow();
    // и подпись summary в карточке, не трогая открытое поле ввода
    const lab = $("#sheet-body .note-sum");
    if (lab) {
      lab.querySelectorAll(".note-sum__text, .note-sum__add").forEach((n) => n.remove());
      lab.insertAdjacentHTML("beforeend", t ? `<span class="note-sum__text">${esc(t.length > NOTE_PREVIEW ? t.slice(0, NOTE_PREVIEW) + "…" : t)}</span>`
                                            : `<span class="note-sum__add">${tr("note_add")}</span>`);
    }
  }
  return saveNotesRemote();
}

/* Заметки с сервера (профиль) + этого браузера: по каждой квартире — более
 * свежая правка. Если у браузера было новее — отправляем профилю. */
/* Метки удалённых заметок ({t:"", at}) сервер хранит 90 дней (profiles.NOTE_TOMBSTONE_DAYS);
 * браузер — столько же, иначе слал бы профилю метку, которую тот уже выбросил. */
function pruneNoteTombstones() {
  const old = Date.now() - 90 * 86400000;
  let gone = false;
  for (const [k, v] of Object.entries(state.notes)) if (!v?.t && !(v?.at >= old)) { delete state.notes[k]; gone = true; }
  if (gone) try { localStorage.setItem("wf_notes", JSON.stringify(state.notes)); } catch {}
}

function mergeNotes(remote) {
  state.remoteNotes = remote || {};
  let push = false;
  for (const [k, v] of Object.entries(remote || {})) {
    if (!state.notes[k] || state.notes[k].at < v.at) state.notes[k] = v;
  }
  pruneNoteTombstones();
  for (const [k, v] of Object.entries(state.notes)) {
    if (!remote?.[k] || remote[k].at < v.at) push = true;
  }
  try { localStorage.setItem("wf_notes", JSON.stringify(state.notes)); } catch {}
  if (push) saveNotesRemote();
}

async function saveNotesRemote() {
  const tok = profileToken();
  if (!tok) return "local";
  if (!state.profilePrefs) return "error";     // профиль ещё не загрузился — сохранять поверх нечего
  try {
    if (!(await putPrefs(tok, { notes: state.notes, visited: state.visited }))) return "error";
    state.remoteNotes = state.profilePrefs.notes || {};
    const open = state.activeId && findApt(state.activeId);
    if (open) noteBar(open);           // фоновая отправка (слияние при входе) — статус открытой карточки
    return "profile";
  } catch { return "error"; }
}

/* ── История цены (data/hist.json, export.build_price_history) ─────────────────
 * Ступенчатая линия одной серии: легенды нет (её называет заголовок), подписаны
 * только первая и последняя цена; у каждой точки — подсказка (hit-зона 24px),
 * а список изменений под графиком — его табличный вид. */
let histData = null, histLoading = null;
function loadHist() {
  histLoading ||= getJSON(`data/hist.json?v=${BUILD}`)
    .then((d) => (histData = d)).catch(() => { histLoading = null; });
  return histLoading;
}

// история уже отфильтрована при выгрузке (0.common/trade.py::hist_pts)
const histPtsOf = (a) => histData?.[a.id] || [];

/** «История цены» для блока «Цена и торг»: sum — «−42 015 zł (−3,0%) · менялась 1 раз», body — одна лента по
 *  порядку: прошлая продажа квартиры, первая цена в объявлении, смены; от трёх смен — ещё график. Ни
 *  продажи, ни смен — null. */
function histParts(a) {
  const pts = histPtsOf(a), own = ownSale(a), chg = pts.length >= 2;
  if (!own && !chg) return null;
  const dmy = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`;
  const ev = tr("pt_ev"), row = (iso, name, v, d) => `<li><span class="ph-d">${dmy(iso)}</span><span>${name}</span><b>${nf.format(v)} zł</b>${
    chg ? `<span class="ph-diff ${d < 0 ? "good" : d > 0 ? "bad" : ""}">${d ? signed(d) : ""}</span>` : ""}</li>`;
  const rows = [
    own ? row(own.d, ev[own.mk], own.p) : "",
    ...(chg ? pts.map(([iso, v], i) => row(iso, i ? ev[v < pts[i - 1][1] ? "down" : "up"] : ev.first, v, i ? v - pts[i - 1][1] : 0))
      : a.p && a.seen ? [row(a.seen, ev.first, a.p)] : []),
  ].join("");
  let sum = "";
  if (chg) {
    const p0 = pts[0][1], tot = pts[pts.length - 1][1] - p0;
    sum = tr("hist_sum")(pts.length - 1, `<b class="${tot < 0 ? "good" : tot > 0 ? "bad" : ""}">${signed(tot)} zł${pctOf(tot, p0) ? ` (${signed(tot, (x) => pctOf(x, p0))}%)` : ""}</b>`);
  }
  return { sum,
    body: `<ul class="phist-list${chg ? " phist-list--chg" : ""}">${rows}</ul>${pts.length > 3 ? histChart(pts) : ""}${own ? ownSaleNote(a, own) : ""}` };
}

function histChart(pts) {
  const k = (v) => `${nf.format(Math.round(v / 1000))} ${tr("k_short")}`;
  const dm = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}`;
  const day = (iso) => Date.parse(iso + "T00:00:00") / 86400000;
  const W = Math.max(280, Math.min(440, window.innerWidth) - 76), H = 120, L = 8, R = 84,      // ширина карточки: подписи 12 px не сжимаются (B-1713)
     T = 14, B = 22;
  const d0 = day(pts[0][0]), d1 = Math.max(day(new Date().toISOString().slice(0, 10)), day(pts[pts.length - 1][0]) + 1);
  const vals = pts.map((p) => p[1]), lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.15 || hi * 0.02;
  const y = (v) => T + (hi + pad - v) / (hi + pad - (lo - pad)) * (H - T - B);
  const x = (iso) => L + (day(iso) - d0) / Math.max(1, d1 - d0) * (W - L - R);
  const xe = W - R;
  let path = "";
  pts.forEach(([iso, v], i) => { path += i ? `H${x(iso).toFixed(1)}V${y(v).toFixed(1)}` : `M${x(iso).toFixed(1)},${y(v).toFixed(1)}`; });
  path += `H${xe}`;
  const dots = pts.map(([iso, v], i) => {
    const chg = i ? v - pts[i - 1][1] : 0;
    const tip = `${dm(iso)}.${iso.slice(2, 4)} — ${nf.format(v)} zł${i ? ` (${signed(chg)})` : ""}`;
    return `<g class="ph-pt"><circle cx="${x(iso).toFixed(1)}" cy="${y(v).toFixed(1)}" r="12" class="ph-hit"><title>${tip}</title></circle>
      <circle cx="${x(iso).toFixed(1)}" cy="${y(v).toFixed(1)}" r="4" class="ph-dot"/></g>`;
  }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" class="phist-svg" role="img" aria-label="${esc(tr("hist_t"))}">
        <line x1="${L}" x2="${xe}" y1="${H - B}" y2="${H - B}" class="ph-axis"/>
        <path d="${path}V${H - B}H${L}Z" class="ph-area"/><path d="${path}" class="ph-line"/>${dots}
        <text x="${x(pts[0][0]).toFixed(1)}" y="${(y(vals[0]) - 8).toFixed(1)}" class="ph-lab">${k(vals[0])}</text>
        <text x="${xe + 6}" y="${(y(vals[vals.length - 1]) + 4).toFixed(1)}" class="ph-lab">${k(vals[vals.length - 1])}</text>
        <text x="${L}" y="${H - 6}" class="ph-date">${dm(pts[0][0])}</text>
        <text x="${xe}" y="${H - 6}" class="ph-date" text-anchor="end">${tr("hist_today")}</text>
      </svg>`;
}

/* ── Цены реальных сделок рядом (RCN Варшавы) ──────────────────────────────────
 * data/rcn.json пишет export.py (2.scoring/rcn.py::nearby): медиана zł/м² сделок своего рынка
 * за год вокруг квартиры, «в этом доме» и 8 ближайших. Объявление — цена, которую просят;
 * сделка — за сколько продали. */
let rcnData = null, rcnLoading = null;
/* report.json — то, что нужно только отчёту: числа «Торга» сверх карточки и расходы на покупку
 * (0.common/trade.py, ownership.py) */
let rpData = null, rpLoading = null;
function loadReportData() {
  rpLoading ||= getJSON(`data/report.json?v=${BUILD}`)
    .then((d) => (rpData = d)).catch(() => { rpLoading = null; });
  return rpLoading;
}

function loadRcn() {
  rcnLoading ||= getJSON(`data/rcn.json?v=${BUILD}`)
    .then((d) => (rcnData = d)).catch(() => { rcnLoading = null; });
  return rcnLoading;
}

/* «В этом доме по годам» — медиана zł/м² сделок в доме за все годы реестра
 * (2006+). Одна величина по годам: тонкая полоса той же шкалы + подпись
 * значения, легенды нет — её называет заголовок. */
function rcnYearsHtml(v, mt) {
  const ys = v.y;
  if (!ys || ys.length < 2) return null;
  const max = Math.max(...ys.map((y) => y[1]));
  // рост — между крайними годами, где сделок хотя бы две: одна продажа — не цена дома
  const solid = ys.filter((y) => y[2] >= 2);
  const first = solid[0], last = solid[solid.length - 1];
  const growth = solid.length >= 2 ? Math.round((last[1] - first[1]) / first[1] * 100) : null;
  const rows = ys.map(([y, m, n]) => `<div class="ry-row"><span class="ry-y">${y}</span>
      <span class="ry-bar"><span style="width:${Math.max(4, m / max * 100).toFixed(1)}%"></span></span>
      <span class="ry-v">${nf.format(m)}</span><span class="ry-n">${n}</span></div>`).join("");
  return `<div class="rcn-years">${growth ? `<p class="pt-note">${tr("rcn_growth")(first[0], growth)}</p>` : ""}<div class="ds-note">${
    tr("rcn_years_mk")(tr("mkt_full")[mt] || "")}</div>${rows}</div>`;
}

/* Разрыв со сделками — 0.common/trade.py: одна цифра на строку раздела, «Торг» и блок сделок, от той же
 * опоры, что старт и цель; рядом сказано, с чем сравнили. */
const SAME_GAP = 1;      // trade.SAME_GAP: ближе — «как у проданных», gap приходит нулём
const ABOUT_GAP = 5;     // trade.ABOUT_GAP: меньше — «примерно», это в пределах обычной ошибки расчёта
const about = (g) => Math.abs(g) < ABOUT_GAP;
function gapText(a, short = false) {
  const g = a.tr?.g;
  return g == null ? "" : !g ? tr("rcn_same")(dealsW(a)) : tr(g > 0 ? "trade_gap" : "trade_cheap")(Math.abs(g), dealsW(a), !short && about(g));
}
function gapHtml(a) {
  const g = a.tr?.g;
  return g == null ? "" : `<b class="${g > 0 ? "bad" : g < 0 ? "good" : ""}">${gapText(a)}</b>`;
}

/* «Прошлая продажа» — сделка с этой же квартирой (rcn.own_sales: площадь до сотых и этаж в доме у метки).
 * Разницу с нынешней ценой (tr.o) считает trade.bought — только если прошло до 5 лет. */
function ownSale(a) {
  const o = rcnData?.[a.id]?.o;
  if (!o) return null;
  const [d, p, ppm, mk] = o;
  return { d, p, ppm, mk, pct: a.tr?.o ?? null, more: a.p ? a.p - p : null };
}
function ownSaleNote(a, o) {
  const dev = o.mk === "p", gap = o.pct == null || !o.pct ? "" : o.pct > 0 ? tr("own_more")(nf.format(o.more), o.pct, !dev, dev) : tr("own_less")(nf.format(-o.more), -o.pct);
  return `${gap ? `<p class="pt-note">${gap}</p>` : ""}
    <div class="ds-note">${tr("own_src")(a.a.toLocaleString(LANG === "pl" ? "pl-PL" : "ru-RU"))}</div>`;
}

/** «Сравнение со сделками» для блока «Цена и торг»: sum — «на 4% дороже проданных в похожих домах», body — эта квартира,
 *  сделки и разница столбиком; список сделок и дом по годам свёрнуты. Нет данных — null. */
function rcnParts(a) {
  const v = rcnData?.[a.id], kind = dealKind(a);
  const main = a.dlm != null ? a.dlm : v?.m;
  if (main == null) return null;
  const mk = (LABEL.mt[a.mt] || "").toLowerCase();   // сделки — только того же рынка, что квартира
  const ry = v ? rcnYearsHtml(v, a.mt) : null;
  const d = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(2, 4)}`;
  const area = (x) => x.toLocaleString(LANG === "pl" ? "pl-PL" : "ru-RU", { maximumFractionDigits: 2 });
  // «Дом» — год дома сделки
  const cols = tr("rcn_cols");
  const rows = (v?.s || []).map(([iso, ar, ppm, hy, floor, dist]) =>
    `<tr><td>${d(iso)}</td><td>${area(ar)} ${tr("m2")}</td><td>${hy === 0 ? tr("rcn_old") : hy ?? "—"}</td><td>${floor ?? "—"}</td>` +
    `<td><b>${nf.format(ppm)}</b></td><td>${dist} ${tr("m_u")}</td></tr>`).join("");
  const what = a.dlm == null ? tr("rcn_med")(v.n, v.r, mk) : kind === "h" ? tr("rcn_sim_h")(a.dln, mk)
    : tr(a.dk === "a" ? "rcn_similar" : "rcn_sim_y")(a.dln, mk);
  const gap = a.tr?.g, cls = gap >= 1 ? "bad" : gap <= -1 ? "good" : "", flat = a.p && a.a ? Math.round((a.p - main * a.a) / 1000) * 1000 : 0;
  const line = (name, val, c = "") => `<div><dt>${name}</dt><dd class="${c}">${val}</dd></div>`;
  const n = v?.s?.length, all = v?.sc ? a.dln ?? n : v?.n;
  // сделки и дом по годам — под кнопками; что открыто, помним, как у строк карточки
  const more = [
    rows ? ["deals", n < all ? tr("pt_list")(n, all) : tr("pt_list_all")(n),
      `<table><thead><tr>${cols.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table>`] : null,
    ry ? ["years", tr("rcn_years"), ry] : null,
  ].filter(Boolean);
  const body = `<dl class="pt-cmp">
      ${a.ppm ? line(tr("rcn_this"), `${nf.format(Math.round(a.ppm))} ${tr("ppm_u")}`) : ""}
      ${line(tr("pt_deals")[kind], `${nf.format(main)} ${tr("ppm_u")}`)}
      ${gap == null ? "" : line(tr("pt_diff"), !gap ? tr("pt_same")(SAME_GAP) : `${about(gap) ? tr("pt_about")(`${signed(gap, String)}%`) : `${signed(gap, String)}%`}${flat ? `<small>${tr("pt_flat")(nf.format(Math.abs(flat)))}</small>` : ""}`, cls)}
    </dl>
    <div class="ds-note">${esc(what)}</div>
    ${gap == null && a.p ? `<p class="pt-note">${tr("pt_noarea")}</p>` : ""}
    ${gap != null && a.mt === "secondary" && tr("pt_raw")[a.cs] ? `<p class="pt-note">${tr("pt_raw")[a.cs]}</p>` : ""}
    ${more.length ? `<div class="pt-btns">${more.map(([k, label]) => `<button type="button" class="ds-btn ds-btn--sm" data-more="${k}" aria-controls="pt-${k}" aria-expanded="${foldOpen(k)}">${label}</button>`).join("")}</div>${
      more.map(([k, , html]) => `<div class="rcn-list" id="pt-${k}"${foldOpen(k) ? "" : " hidden"}>${html}</div>`).join("")}` : ""}
    <div class="ds-note">${tr("rcn_src")}</div>`;
  return { sum: gapHtml(a), body };
}

/* Кнопка «На карте» на строке адреса (aroundOnMap) — нет точки, нет и кнопки */
const aroundBtnHtml = (a) => a.lat == null ? ""
  : `<button type="button" class="ds-btn ds-btn--sm sh-map" id="around-btn" aria-pressed="${aroundOn}" title="${esc(tr("sh_map_t"))}"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.1-7-11.2a7 7 0 0 1 14 0C19 14.9 12 21 12 21Z"/><circle cx="12" cy="9.8" r="2.5"/></svg>${esc(tr("sh_map"))}</button>`;

/* Кнопка «Street View» в шапке карточки — у продающейся и у снятой одна */
const streetViewHtml = (a) =>
  `<a class="ds-btn ds-btn--head" href="https://www.google.com/maps?layer=c&cbll=${a.lat},${a.lon}" target="_blank" rel="noopener">${tr("street")}</a>`;

/* Пометка «Снято …» (ds-tag + значок архива) — шторка и карточка в списке */
function archTagHtml(text) {
  return `<span class="ds-tag arch-tag"><svg width="12" height="12" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect
    x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4"/></svg>${esc(text)}</span>`;
}

/* «20.07 → 24.07.2026 · 4 дн.» — сколько снятая провисела в продаже */
function archPeriod(a) {
  const off = fmtDate(a.off);
  if (!a.on) return off ?? "—";
  const days = daysBetween(a.on, a.off);
  return `${fmtDate(a.on).slice(0, 5)} → ${off}${days != null ? ` · ${days} ${tr("days_u")}` : ""}`;
}

// Тема из прошлого визита — до первой отрисовки, чтобы не мигало
try {
  const t = localStorage.getItem("wf_theme");
  if (t) document.documentElement.setAttribute("data-theme", t);
} catch {}

/* ── Свежесть данных ─────────────────────────────────────────────────────────
 * Вкладка живёт открытой сутками, а пайплайн пересобирает данные несколько раз
 * в день. Раз в 5 минут спрашиваем meta.json (4 КБ) и сравниваем поле generated.
 *
 * Страницу НЕ перезагружаем сами: человек мог отфильтровать выдачу и изучать
 * конкретную квартиру — выдёргивать её из-под него грубо. Показываем плашку,
 * решает он.
 *
 * Анти-кеш в запросе обязателен: GitHub Pages держит ассеты 10 минут, без
 * него опрос возвращал бы ту же копию и обновление заметилось бы с опозданием. */
const FRESH_EVERY_MS = 5 * 60 * 1000;

function watchFreshness() {
  // сравниваем отпечаток квартир (data_hash), а не время выгрузки: прогон без изменений не
  // показывает «Данные устарели»
  const mine = state.meta?.data_hash || state.meta?.generated;
  if (!mine) return;
  setInterval(async () => {
    try {
      const r = await fetch(`data/meta.json?_=${Date.now()}`, { cache: "no-store" });
      if (!r.ok) return;
      const m = await r.json();
      const theirs = m.data_hash || m.generated;
      if (theirs && theirs !== mine) showFresh();
    } catch { /* сеть моргнула — молча ждём следующей попытки */ }
  }, FRESH_EVERY_MS);
}

function showFresh() {
  if ($("#fresh")) return;              // плашка уже висит — не плодим
  const box = document.createElement("div");
  box.id = "fresh";
  box.className = "fresh";
  box.innerHTML = `<span>${tr("fresh")}</span>
                   <button type="button" class="ds-btn ds-btn--sm">${tr("fresh_btn")}</button>`;
  box.querySelector("button").onclick = () => {
    // Просто reload() отдал бы страницу и скрипты из кеша — те самые 10 минут.
    // Меняем параметр v, и браузер вынужден сходить на сервер.
    const q = new URLSearchParams(location.search);
    q.set("v", String(Date.now()));
    location.replace(`${location.pathname}?${q}`);
  };
  document.body.appendChild(box);
}

/* Высота шапки и полосы фильтров — в CSS-переменную, от неё считается верх
 * шторки. Хардкодить нельзя: полоса фильтров переносится на второй ряд при
 * узком окне и на польском (подписи длиннее), и карточка накрыла бы её. */
/* ── Ширина списка ───────────────────────────────────────────────────────────
 * Тянем разделитель — меняется колонка списка. По умолчанию LIST_DEFAULT (на широком мониторе
 * половина экрана — много). Значение — в localStorage, пределы — 340 px (уже цена от миллиона
 * обрезалась бы) и 60% ширины окна. */
const LIST_MIN = 340;
const LIST_DEFAULT = 540;   // карточка с фото (редизайн 02.12.2026)
const listMax = () => Math.max(LIST_MIN, window.innerWidth * 0.6);

function setListWidth(px, save = true) {
  const w = Math.round(Math.min(listMax(), Math.max(LIST_MIN, px)));
  document.documentElement.style.setProperty("--list-w", `${w}px`);
  // role="separator" — значения обязаны отражать реальные пределы и текущую
  // ширину, раз она меняется стрелками и перетаскиванием (a11y)
  const g = $("#gutter");
  if (g) {
    g.setAttribute("aria-valuenow", String(w));
    g.setAttribute("aria-valuemin", String(LIST_MIN));
    g.setAttribute("aria-valuemax", String(Math.round(listMax())));
  }
  if (save) { try { localStorage.setItem("wf_listw2", String(w)); } catch {} }
  map?.resize();
}

function initGutter() {
  const g = $("#gutter");
  if (!g) return;
  // setListWidth() вызываем ВСЕГДА, не только при сохранённой ширине — иначе
  // role="separator" остаётся без aria-valuenow/min/max до первого перетаскивания
  let saved = 0;
  try { saved = +localStorage.getItem("wf_listw2") || 0; } catch {}
  const initial = saved || LIST_DEFAULT;
  setListWidth(initial, false);

  const move = (e) => setListWidth(e.clientX ?? e.touches?.[0]?.clientX ?? 0, false);
  const stop = () => {
    document.body.classList.remove("dragging");
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    // сохраняем один раз в конце, а не на каждый пиксель движения
    const cur = parseInt(getComputedStyle(document.documentElement)
      .getPropertyValue("--list-w"), 10);
    if (cur) setListWidth(cur);
  };
  g.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    document.body.classList.add("dragging");
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  });
  // Клавиатура: разделитель — тоже управляющий элемент
  g.addEventListener("keydown", (e) => {
    const cur = parseInt(getComputedStyle(document.documentElement)
      .getPropertyValue("--list-w"), 10) || LIST_MIN;
    if (e.key === "ArrowLeft") setListWidth(cur - 32);
    else if (e.key === "ArrowRight") setListWidth(cur + 32);
  });
}

function measureChrome() {
  const top = document.querySelector(".top");
  const flt = document.querySelector(".filters");
  if (!top || !flt) return;
  const h = top.getBoundingClientRect().height + flt.getBoundingClientRect().height;
  // Разумные пределы: одна строка фильтров ~80 px, три ряда ~200. Значение вне
  // диапазона означает, что померили не то (скрытый элемент, не догрузился
  // шрифт) — тогда лучше оставить запасное из CSS, чем увести шторку за экран.
  if (h >= 40 && h <= 320) {
    document.documentElement.style.setProperty("--chrome-h", `${Math.round(h)}px`);
  }
  // отдельно высота ТОЛЬКО шапки: от неё начинается панель фильтров на телефоне
  const th = top.getBoundingClientRect().height;
  if (th >= 30 && th <= 120) {
    document.documentElement.style.setProperty("--head-h", `${Math.round(th)}px`);
  }
}

window.addEventListener("resize", measureChrome);
// --list-w посчитан на текущую ширину окна: при УМЕНЬШЕНИИ окна сохранённое
// с широкого монитора значение (например 1800px) не переклампливалось само
// собой — колонка списка оставалась шире вьюпорта, карта получала 0 ширины
window.addEventListener("resize", debounce(() => {
  const cur = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--list-w"), 10);
  if (cur) setListWidth(cur, false);   // та же listMax(), не переписываем сохранённое пользователем значение
}, 120));
// Формат счётчика («N» / «N из M») завязан на innerWidth в момент apply() —
// поворот экрана или ресайз БЕЗ смены фильтров не пересчитывал его сам
window.addEventListener("resize", debounce(refreshCount, 120));

/* Tab не уходит из окна, которое закрывает собой экран (шторка карточки на телефоне, «Ещё
 * фильтры», «Сохранить поиск»): иначе фокус уезжал бы на невидимый список под ним. */
function trapTab(e) {
  if (e.key !== "Tab") return;
  const phone = isPhone();
  const box = (!$("#sheet").hidden && phone && $("#sheet"))
    || ["#notify-pop", "#flt-panel"].map($).find((x) => x && !x.hidden);
  if (!box) return;
  const items = [...box.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if (!box.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

document.addEventListener("keydown", (e) => {
  trapTab(e);
  galleryKeys?.(e);
  // Esc в окне «Как считается рейтинг» закрывает только его, не карточку под ним
  if (e.key === "Escape" && document.getElementById("rh-dlg")?.open) return;
  if (e.key === "Escape" && !$("#sheet").hidden) closeSheet();
  if (e.key === "Escape") {
    // фокус был внутри окна фильтра — возвращаем на его кнопку
    const at = document.activeElement;
    const back = ["price", "rooms", "district", "work"].find((k) => $(`#pop-${k}-box`)?.contains(at));
    const inPanel = $("#flt-panel")?.contains(at);
    closeAllFilterUI();
    if (back) $(`#pill-${back}`)?.focus();
    else if (inPanel) $("#btn-more")?.focus();
  }
});

/* Данные не загрузились (чаще всего вкладка, перезагруженная после сна Mac раньше, чем
 * поднялась сеть): понятный текст и повтор сам — когда вернулась сеть, когда вкладку снова
 * открыли, и раз в 30 с. Адрес с фильтрами не трогаем. */
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
/* Запрос после сна может не упасть, а повиснуть — страница застревала на
 * «загрузка…» с пустыми фильтрами. Не пришло за LOAD_TIMEOUT_MS — тот же экран. */
const LOAD_TIMEOUT_MS = 20000;
let loaded = false;
Promise.race([
  // догрузилось после экрана ошибки — перерисовываем список поверх него
  load().then(() => { loaded = true; if ($("#err-retry")) apply(false); }),
  new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), LOAD_TIMEOUT_MS)),
]).catch((e) => {
  if (loaded) return;
  $("#count").textContent = "";       // не «загрузка…» — загрузка уже не идёт
  if (LOCAL) {
    $("#list").innerHTML = `<p class="empty">${tr("err")}<br>${esc(e.message)}<br><br>
      ${tr("err_h")}</p>`;
    return;
  }
  $("#list").innerHTML = `<div class="empty"><p>${tr("err_net")}</p>
    <button type="button" class="ds-btn" id="err-retry">${tr("err_btn")}</button></div>`;
  const retry = () => { if (!loaded) location.reload(); };
  $("#err-retry").onclick = retry;
  window.addEventListener("online", retry);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && navigator.onLine) retry(); });
  setInterval(() => { if (navigator.onLine) retry(); }, 30000);
});

/* ── Отчёт по квартире ──────────────────────────────────────────────────────────
 * app.html?report=<id> — отдельный вид поверх тех же данных, что карточка. Только факты из
 * данных: без слов владельцев и личных заметок; чего нет в объявлении — в «Спросить продавца».
 * Расходы при покупке — тарифы 2026 года (PCC, нотариус по максимальной таксе + VAT, суд,
 * банк). Печать = «Сохранить PDF». */
const START_REPORT = new URLSearchParams(location.search).get("report");
/* Тексты отчёта — в общем словаре с приставкой rp_ (0.common/texts.json) */
const rt = (k) => tr("rp_" + k);

/* Слои dist.json по смыслу (индексы — порядок layers в export.py, см. «Что рядом») */
// минуты пешком строки dist.json; до далёкого метро маршрута нет — по расстоянию, как export._metro_min
const metroMinOf = (d) => d[4] ?? (d[0] === RL.metro ? Math.round(d[1] * 1.3 / 80) : null);
const RL = { metro: 0, stop: 1, train: 2, park: 4, play: 6, kinder: 10, school: 11, nursery: 13, shop: 15 };
// «Промышленные здания» → «промышленные здания», но «ЛЭП …» остаётся ЛЭП
const lc1 = (t) => (t && t[1] && t[1] === t[1].toLowerCase() ? t[0].toLowerCase() + t.slice(1) : t);

function reportData(a) {
  const m = state.meta.mortgage;
  const k = (v) => nf.format(Math.round(v));
  const rc = rcnData?.[a.id];
  // числа — 0.common/trade.py (a.tr)
  const t = { ...a.tr, ...rpData?.[a.id]?.tr };
  const anchor = t.an ?? null;
  const tradeOk = anchor != null && t.st != null;
  const start = tradeOk ? t.st : null, target = tradeOk ? t.tg : null;
  const dist = distData?.apts?.[a.id] || [];
  const layers = distData?.layers || [];
  const nearest = (li) => dist.filter((d) => d[0] === li).sort((x, y) => x[1] - y[1])[0];
  // выводы отчёта — готовые коды, по порядку (0.common/verdicts.py::report_points)
  const points = rpData?.[a.id]?.pt || {};
  // только помехи: nearCounts верно и для удобств рядом
  const neg = a.ap ? [] : dist.filter((d) => !layers[d[0]]?.[1] && nearCounts(d, layers)).sort((x, y) => x[1] - y[1]);
  // дальше получаса пешком — расстоянием («3.6 км»), а не «74 мин пешком» (кроме метро); минуты — всегда
  // с «пешком»
  const walkTxt = (d) => d ? (metroMinOf(d) != null && (metroMinOf(d) <= 30 || d[0] === RL.metro) ? `${metroMinOf(d)} ${tr("min")} ${rt("on_foot")}` : fmtM(d[1])) : null;
  // Расходы на покупку — 0.common/ownership.py (report.json): по цене объявления (l) и целевой (t).
  // Здесь только переключатели отчёта: «первое жильё» — без PCC, «комиссии нет» — без комиссии.
  // Необязательные и «по-хитрому» паркинг и кладовка — в цене покупки, пока не отмечено «не беру»
  // (как «Комиссии нет»); расходы под каждый выбор — report.json (ownership.report_buy: суффиксы
  // o — оба, p / s — одно; общая сумма из объявления — один переключатель на оба)
  const xo = xOpts(a), inP = !!xo.p && !noXFor(a.id, "p"), inS = !!xo.s && !noXFor(a.id, "s");
  const xAdd = (inP ? xo.p : 0) + (inS ? xo.s : 0);
  const xSuf = xo.split ? (inP && inS ? "o" : inP ? "p" : inS ? "s" : "") : inP || inS ? "o" : "";
  const costs = (which) => {
    const c = rpData?.[a.id]?.[which + xSuf];
    if (!c) return null;
    const [pcc0, notary, comm0, r10, r20] = c, { bank } = state.meta.buy, court = state.meta.buy[a.mt === "primary" ? "court_new" : "court"];
    // цена покупки — с прямо обязательными паркингом и кладовкой (xr) и выбранными необязательными
    const flat = which === "t" ? target : a.p, price = flat + (a.xr || 0) + xAdd;
    const pcc = pccFirstHome() ? 0 : pcc0, comm = noCommFor(a.id) ? 0 : comm0;
    return { flat, price, pcc, notary, court, bank, comm, r10, r20, total: price + pcc + notary + court + bank + comm };
  };
  return { t, m, k, rc, anchor, own: ownSale(a), tradeOk, start, target, dist, layers, nearest, points, neg, walkTxt, costs, xo, inP, inS,
           trade: tradeInfo(a), gap: t.g ?? null, heatSep: !!a.ow?.s };
}

function reportHtml(a) {
  const D = reportData(a), { k } = D;
  const facts = (rows) => `<dl class="rp-facts rp-panel">${rows.filter(Boolean).map(([t, v, sub]) =>
    `<dt>${esc(t)}</dt><dd>${v}${sub ? `<span class="rp-sub">${esc(sub)}</span>` : ""}</dd>`).join("")}</dl>`;
  const card = (title, dot, items) => `<div class="rp-card"><h3><span class="rp-dot rp-dot--${dot}"></span>${esc(title)}</h3>
    <ul>${items.length ? items.map((i) => Array.isArray(i) ? `<li>${esc(i[0])}<span class="rp-sub">${esc(i[1])}</span></li>` : `<li>${esc(i)}</li>`).join("")
      : `<li class="rp-empty">${rt("none_here")}</li>`}</ul></div>`;
  const pct = (v) => Math.abs(Math.round(v));
  const gap = D.gap;
  const pts = histPtsOf(a), days = D.t.dy || 0, drops = D.t.dr || 0, net = D.t.nt || 0;
  const noiseSrc = a.ns ? tr("ns_" + a.ns) : "";
  // «промышленные здания в 183 м, шумозащитный экран в 212 м и производство в 260 м»
  const negWords = (xs) => { const l = xs.slice(0, 3).map((d) => `${lc1(distName(D.layers[d[0]][0]))} ${rt("in_m")(fmtM(d[1]))}`);
    return l.length > 1 ? `${l.slice(0, -1).join(", ")}${rt("and")}${l[l.length - 1]}` : l[0] || ""; };
  // минусы — те же, что в рейтинге; для торга и «проверить на месте» — только у самого дома
  const negTxt = negWords(D.neg), negClose = D.neg.filter((d) => d[1] <= state.meta.verdict.close), negCloseTxt = negWords(negClose);
  const metro = D.nearest(RL.metro);
  const metroTxt = metro ? D.walkTxt(metro) : null;
  const metroMin = metro?.[4];
  const hasEx = (c) => a.ex?.includes(c);

  // ── шапка
  const chips = [...(a.ex || []).filter((c) => tr("wa")[c]).map((c) => `<span class="ds-tag ds-tag--yes">${esc(tr("wa")[c])}</span>`),
    rt("heat")[a.ht] ? `<span class="ds-tag ${D.heatSep ? "ds-tag--no" : "ds-tag--yes"}">${esc(rt("heat")[a.ht])}</span>` : ""].join("");
  const today = new Date();
  const dd = `${String(today.getDate()).padStart(2, "0")}.${String(today.getMonth() + 1).padStart(2, "0")}.${today.getFullYear()}`;
  const line = [a.a ? `${a.a.toLocaleString(LANG === "pl" ? "pl-PL" : "ru-RU", { maximumFractionDigits: 2 })} ${tr("m2")}` : "", a.r ? rt("rooms")(a.r) : "", a.fl != null ? rt("floor")(floorNo(a), a.tf) : "",
    a.by ? rt("house")(a.by) : "", LABEL.cs[a.cs] ? LABEL.cs[a.cs].toLowerCase() : "", LABEL.ut[a.ut] || "", unkText(a)].filter(Boolean).join(" · ");
  const { all: axIdx, best, worst, weak } = axisEnds(a);
  const head = `
    <section class="rp-hero">
      ${a.img ? `<img src="${esc(a.img)}" alt="">` : ""}
      <div class="rp-hero-txt">
        <div class="rp-hero-meta">${a.u ? `<a class="ds-btn ds-btn--sm" href="${esc(safeUrl(a.u))}" target="_blank" rel="noopener">${rt("open")}</a>` : ""}
          <span>${rt("from")(dd)}${isVisited(a) ? ` · ${rt("visited")}` : ""}</span></div>
        <h1>${esc([a.d, [a.sd, a.st].filter(Boolean).join(", ")].filter(Boolean).join(" · ") || "—")}</h1>
        <div class="rp-pricerow">${a.p ? `<span class="rp-price">${k(a.p)} zł</span>${a.ppm ? `<span class="rp-ppm">${k(a.ppm)} ${tr("ppm_u")}</span>` : ""}` : ""}
          ${scoreHtml(a)}</div>
        <span class="rp-line">${esc(line)}</span>
        ${chips ? `<div class="ds-chips">${chips}</div>` : ""}
      </div>
    </section>
    <section class="rp-grid rp-grid--3 rp-boxes">
      <div class="ds-box"><span class="ds-section-label">${rt("b_price")}</span>
        <b class="${gap == null ? "" : gap >= 1 ? "bad" : gap <= -1 ? "good" : ""}">${gap == null ? "—" : Math.abs(gap) < 1 ? rt("deals_same")(dealsW(a)) : rt(gap > 0 ? "deals_more" : "deals_less")(pct(gap), dealsW(a), about(gap))}</b>
        <span>${esc(rt("comps")(a.fp != null ? Math.round(a.fp) : null))}</span></div>
      <div class="ds-box"><span class="ds-section-label">${rt("b_trade")}</span>
        <b class="${a.p ? D.trade?.cls || "" : ""}">${a.p && D.trade?.verdict ? esc(D.trade.verdict) : "—"}</b>
        <span>${a.p ? esc((D.trade?.args || []).slice(0, 2).join(" · ")) : ""}</span></div>
      <div class="ds-box"><span class="ds-section-label">${rt("b_rate")}</span>
        <b>${a.sc != null ? rt("rate_of")(Math.round(a.sc)) : "—"}</b>
        <span>${weak.length ? esc(rt("rate_weak")(axisName(weak[0][1]).toLowerCase(), weak[1] ? axisName(weak[1][1]).toLowerCase() : "")) : ""}</span></div>
    </section>`;

  // ── цена
  const dk = dealKind(a);
  const thisGap = (g) => { return g == null ? "—" : Math.abs(g) < 1 ? rt("this_same") : rt(g > 0 ? "this_more" : "this_less")(Math.abs(g), about(g)); };
  const compsPpm = a.fp != null && a.ppm ? a.ppm / (1 + a.fp / 100) : null;
  const market = facts([
    a.p ? [rt("f_price"), `${k(a.p)} zł · ${k(a.ppm)} ${tr("ppm_u")}`] : null,
    // отчёт по адресу без площади или сделок с похожей площадью нет — сделки за м², без пересчёта на квартиру
    !D.anchor && D.rc?.h ? [rt("f_house"), `${k(D.rc.h[1])} ${tr("ppm_u")} — ${rt("deals_n")(D.rc.h[0])}`] : null,
    !D.anchor && D.rc?.m ? [rt("f_near"), `${k(D.rc.m)} ${tr("ppm_u")} — ${rt("deals_n")(D.rc.n)}`] : null,
    D.anchor ? [rt({ h: "f_house_near", s: "f_similar", n: "f_near" }[dk]), `${k(a.dlm)} ${tr("ppm_u")} — ${rt("deals_n")(a.dln)}${a.p ? `, ${thisGap(D.t.g)}` : ""}`,
      dk === "h" ? rt("per_flat")(k(ROUNDH(D.anchor, 1000))) : rt("near_sub")] : null,
    D.own ? [rt("f_own"), `${k(D.own.p)} zł · ${D.own.d.slice(8, 10)}.${D.own.d.slice(5, 7)}.${D.own.d.slice(0, 4)}`,
      [`${k(D.own.ppm)} ${tr("ppm_u")}, ${tr("own_mk")[D.own.mk]}`, D.own.pct ? (D.own.pct > 0 ? tr("own_more")(k(D.own.more), D.own.pct) : tr("own_less")(k(-D.own.more), -D.own.pct)) : ""].filter(Boolean).join(". ")] : null,
    compsPpm ? [rt("f_comps"), `≈\u00a0${k(compsPpm)} ${tr("ppm_u")}, ${Math.abs(a.fp) < 1 ? rt("this_same") : rt(a.fp > 0 ? "this_more" : "this_less")(pct(a.fp))}`, rt("comps_sub")] : null,
    pts.length > 1 ? [rt("f_hist"), pts.map((p) => k(p[1])).join(" → "),
      `${pts.map((p) => `${p[0].slice(8, 10)}.${p[0].slice(5, 7)}`).join(" → ")}${tradeHas(a, "drops") ? ` · ${rt("hist_sub")(drops, k(net), pctOf(net, pts[0][1]))}`
        : net < 0 ? ` · ${rt("hist_up")(k(-net), pctOf(-net, pts[0][1]))}` : ""}`] : null,
    a.rl ? [rt("f_relist"), esc(rt("relisted")(a.rl + 1))] : null,
  ]);
  const cL = D.costs("l"), cT = cL && D.target ? D.costs("t") : null;
  const col = (fn) => `<td>${fn(cL)}</td>${cT ? `<td>${fn(cT)}</td>` : ""}`;
  const head2 = `<thead><tr><th></th><th>${rt("col_list")}</th>${cT ? `<th>${esc(rt("col_target")(k(D.target)))}</th>` : ""}</tr></thead>`;
  const tr2 = (label, sub, fn) => `<tr><td>${esc(label)}${sub ? `<span class="rp-sub">${esc(sub)}</span>` : ""}</td>${col(fn)}</tr>`;
  const agency = a.ut === "agency";
  // паркинг и кладовка строками, как комиссия (costs.parse_extras: pst/sst): прямо обязательное —
  // в итоге без выбора; по желанию и «по-хитрому» — в итоге, пока не отмечено «не беру» (тогда
  // налог, нотариус и комиссия пересчитаны); в цене или нет данных — словом
  const xRow = (label, st, price, n, sw, on) => {
    const w = tr("xst")[st || "none"], name = `${label}${n ? ` · ${tr("park_n")(n)}` : ""}`;
    if (!st || st === "incl" || !price) return tr2(name, "", () => capFirst(w));
    if (!sw) return tr2(name, w, () => k(price));
    return `<tr><td>${esc(name)}<span class="rp-sub">${esc(w)}</span><label class="rp-sw"><input type="checkbox" class="rp-nox"`
      + ` data-id="${esc(a.id)}" data-x="${sw}"${on ? "" : " checked"}> ${esc(rt("x_no_" + sw))}</label></td>${col(() => on ? k(price) : "0")}</tr>`;
  };
  // переключатель — у той строки, чья сумма необязательна (общая сумма без разбивки — у одной)
  const xSw = (which) => D.xo[which] ? which : null;
  const total = !cL ? "" : `<div class="rp-panel"><table class="rp-table">${head2}<tbody>
    ${tr2(rt("r_flat"), "", (c) => k(c.flat))}
    ${xRow(tr("f_xpark"), a.pst, D.xo.p && !D.xo.split ? a.xo : a.ps || a.pk, a.pn || (a.ps || a.pk ? 1 : null), xSw("p"), D.inP)}
    ${xRow(tr("f_stor"), a.sst, D.xo.s && !D.xo.split ? a.xo : D.xo.p && !D.xo.split && ["opt", "ask"].includes(a.sst) ? null : a.sp, null, xSw("s"), D.inS)}
    ${a.np !== "cession" && a.mt === "primary" && a.ut !== "private" ? tr2(rt("r_pcc"), rt("r_pcc_prim"), () => rt("r_none"))
      : a.np ? tr2(rt("r_pcc"), rt("r_pcc_np")[a.np], () => rt(a.np === "ad" ? "r_none" : "r_pcc_ask"))
      : `<tr><td>${esc(rt("r_pcc"))}<label class="rp-sw"><input type="checkbox" id="rp-pcc"${pccFirstHome() ? " checked" : ""}> ${esc(rt("r_pcc_first"))}</label></td>${col((c) => c.pcc ? k(c.pcc) : rt("r_none"))}</tr>`}
    ${tr2(rt("r_not"), rt("r_not_s"), (c) => `≈\u00a0${k(ROUNDH(c.notary))}`)}
    ${tr2(rt("r_court"), rt("r_court_s"), (c) => `≈\u00a0${k(c.court)}`)}
    ${tr2(rt("r_bank"), rt("r_bank_s"), (c) => `≈\u00a0${k(c.bank)}`)}
    ${a.cms && a.cm ? `<tr><td>${esc(`${rt("r_agency")} ${String(a.cm).replace(".", ",")}%`)}<span class="rp-sub">${esc(rt("r_agency_s")[a.cms])}</span>`
        + `<label class="rp-sw"><input type="checkbox" id="rp-comm" data-id="${esc(a.id)}"${noCommFor(a.id) ? " checked" : ""}> ${esc(rt("r_comm_none"))}</label></td>`
        + `${col((c) => c.comm ? `≈\u00a0${k(ROUNDH(c.comm))}` : rt("r_none"))}</tr>`
      : a.cms ? tr2(rt("r_agency"), rt("r_agency_s")[a.cms], () => rt("r_none"))
      : tr2(rt("r_agency"), "", () => agency ? rt("r_agency_ask") : rt("r_none"))}
    <tr class="rp-total"><td>${rt("r_total")}${agency && !a.cms ? `<span class="rp-sub">${rt("r_total_s")}</span>` : ""}</td>${col((c) => `≈\u00a0${k(ROUNDH(c.total))}`)}</tr>

  </tbody></table></div>`;
  // платёж банку и czynsz — отдельными разделами, без общей суммы
  const czCell = a.czs === "none" ? rt("r_none") : a.cz != null ? k(a.cz) : rt("r_cz_ask");
  const cash = (c, down) => c.price * down + c.pcc + c.notary + c.court + c.bank + c.comm;
  const monthly = !cL ? "" : `<div class="rp-panel"><table class="rp-table">${head2}<tbody>
    ${tr2(rt("r_cash")(10), rt(cL.comm ? "r_cash_s_c" : "r_cash_s"), (c) => `≈\u00a0${k(ROUNDH(cash(c, 0.1)))}`)}
    ${tr2(rt("r_cash")(20), "", (c) => `≈\u00a0${k(ROUNDH(cash(c, 0.2)))}`)}
    <tr class="rp-subh"><td colspan="${cT ? 3 : 2}">${esc(rt("r_sub_bank"))}</td></tr>
    ${tr2(rt("r_loan")(10), rt("r_loan_sp")(90), (c) => k(c.r10))}
    ${tr2(rt("r_loan")(20), rt("r_loan_sp")(80), (c) => k(c.r20))}
    <tr class="rp-subh"><td colspan="${cT ? 3 : 2}">${esc(rt("r_sub_other"))}</td></tr>
    ${tr2(rt("r_cz"), a.czs === "none" ? rt("r_cz_none") : a.czs === "desc" ? rt("r_cz_desc") : a.cz != null ? rt("r_cz_ad") : "", () => czCell)}
    ${tr2(rt("r_util"), rt("r_util_s"), () => rt("r_util_v"))}
  </tbody></table></div>
  <p class="rp-foot">${esc(rt("foot_loan")((D.m.rate * 100).toFixed(1).replace(/\.0$/, "").replace(".", LANG === "pl" ? "," : ","), D.m.years))}${D.heatSep && a.ht ? " " + esc(rt("foot_heat")((tr("ht")[a.ht] || ""))) : ""}</p>`;

  // ── торг: какие доводы и чьи сильные стороны — решает verdicts.report_points, здесь слова
  const say = (group, words) => (D.points[group] || []).map((code) => words[code]?.()).filter(Boolean);
  const farMin = metroMin != null;   // метро — всегда минутами
  const args = say("ta", {
    bought: () => D.own && rt("a_bought")(monthIn(D.own.d), k(D.own.p), D.own.pct),
    house: () => D.tradeOk && rt("a_house")(k(ROUNDH(D.anchor, 1000))),
    near: () => rt("a_near")(gap, dealsW(a)), days: () => rt("a_days")(days, a.tr?.ud), drops: () => rt("a_drops")(drops, k(net)),
    relist: () => rt("a_relist")(a.rl + 1), noise: () => rt("a_noise")(a.nl, noiseSrc),
    neg: () => negCloseTxt && rt("a_neg")(negCloseTxt), metro: () => metro && rt("a_metro")(metroTxt, farMin),
    lift: () => rt("a_lift")(a.fl) });
  const selS = say("ss", { garden: () => rt("sel_garden"), terrace: () => rt("sel_terrace"), new: () => rt("sel_new")(a.by),
    ready: () => rt("sel_ready"), comps: () => rt("sel_comps"), quiet: () => rt("sel_quiet"), metro: () => metro && rt("sel_metro")(metroTxt) });
  const selW = say("sw", { days: () => rt("sel_days")(days), drops: () => rt("sel_drops"),
    deals: () => rt("sel_deals")(dealsW(a)), relist: () => rt("sel_relist") });
  const buyS = say("bs", { date: () => rt("buy_date"), fast: () => rt("buy_fast"), data: () => D.anchor && rt("buy_data") });
  const buyW = say("bw", { rare: () => rt("buy_rare"), cheap: () => rt("buy_cheap") });
  const trade = `
    <div class="rp-three">
      <div><span>${esc(rt("t3_list"))}</span><b>${k(a.p)}</b><small>${esc([days ? rt("t3_days")(days, a.tr?.ud) : "", drops ? rt("t3_drops")(drops) : ""].filter(Boolean).join(", "))}</small></div>
      ${D.anchor ? `<div><span>${esc(rt({ h: "t3_house", s: "t3_similar", n: "t3_near" }[dk]))}</span><b>≈\u00a0${k(ROUNDH(D.anchor, 1000))}</b><small>${esc(rt("deals_n")(a.dln))}${esc(rt("t3_area"))}</small></div>` : ""}
      <div class="acc"><span>${esc(rt(D.tradeOk ? "t3_start" : "t3_goal"))}</span><b>${D.tradeOk ? k(D.start) : (D.t.gl != null ? `≈\u00a0${k(D.t.gl)}` : "—")}</b><small>${esc(D.tradeOk ? rt("t3_target")(k(D.target)) : `${rt("t3_goal_s")} · ${rt(D.t.bl ? "t3_room_below" : "t3_room_s")}`)}</small></div>
    </div>
    ${args.length ? `<div class="rp-blk"><h3 class="rp-label">${rt("l_args")}</h3>
      <div class="rp-chips">${args.map(([b, t]) => `<span>${esc(b.replace(/:$/, ""))} — ${esc(t.replace(/\.$/, ""))}</span>`).join("")}</div></div>` : ""}
    <div class="rp-panel rp-sides">
      ${[[rt("c_sel_s"), selS], [rt("c_sel_w"), selW], [rt("c_buy_s"), buyS], [rt("c_buy_w"), buyW.length ? buyW : [rt("buy_none")]]]
        .map(([h, xs]) => `<div><h4>${esc(h)}</h4><p>${xs.length ? xs.map((x) => esc(String(x).replace(/\.$/, ""))).join(" · ") : "—"}</p></div>`).join("")}
    </div>`;

  // ── плюсы и минусы
  const park = D.nearest(RL.park), kinder = D.nearest(RL.kinder), school = D.nearest(RL.school);
  const amen = (a.ex || []).filter((c) => ["g", "t", "b", "l", "gr", "ac", "u"].includes(c)).map((c) => tr("wa")[c]);
  const kid = (d) => `${lc1(distName(D.layers[d[0]][0]))} ${d[4]} ${tr("min")}`;
  // «В планах рядом»: трамвай в 106 м (стройка 2027–2030)
  const futItem = (v) => [rt("fut"), a.fu.filter((x) => x[3] === v).map((x) => `${futShort(x)} (${futWhen(x)})`).join(", ")];
  const pros = say("p", {
    amen: () => [rt("p_amen"), amen.map((x, i) => (i ? x.toLowerCase() : x)).join(", ")], new: () => rt("p_new")(a.by),
    metro: () => metro && rt("p_metro")(metroTxt, metro[2]), quiet: () => rt("p_quiet")(a.nl),
    park: () => park && rt("p_park")(park[2], D.walkTxt(park)),
    kids: () => kinder && school && rt("p_kids")(`${kid(kinder)}, ${kid(school)} ${rt("on_foot")}`),
    school: () => rt("p_school")(Math.round(a.se)), cheap: () => rt("p_cheap")(-gap, dealsW(a)), fut: () => futItem(1) });
  const mid = say("m", { metro: () => metro && rt("n_metro")(metroTxt), approx: () => tr("why_approx") });
  const cons = say("c", { metro: () => metro && rt("m_metro")(metroTxt, farMin), noise: () => rt("m_noise")(a.nl, noiseSrc),
    more: () => rt("m_more")(gap, dealsW(a)), neg: () => negTxt && rt("m_neg")(negTxt), lift: () => rt("m_lift")(a.fl), fut: () => futItem(-1) });
  state.places.forEach((pl, i) => { const t = state.placeTimes[i]?.[a.id]; if (t != null) mid.push(rt("n_place")(pl.name, t)); });
  const prosHtml = `<div class="rp-grid rp-grid--3">${card(rt("c_pros"), "good", pros.map(([t, s]) => s ? [t, s] : t))}${card(rt("c_mid"), "mid", mid)}${card(rt("c_cons"), "bad", cons)}</div>`;

  // ── фото
  const pics = photoData?.[a.id] || [];
  const photos = pics.length > 1 ? `<div class="rp-photos">${pics.slice(0, 9).map(([full]) => `<img src="${esc(full)}" alt="">`).join("")}</div>` : "";
  // планировка — после фото, крупно (у Otodom — отдельное поле объявления, в галерею не входит)
  const planUrls = planData?.[a.id] || [];
  const plans = planUrls.length ? `<div class="rp-plans">${planUrls.map((u) => `<img src="${esc(u)}" alt="${esc(rt("s_plan"))}">`).join("")}</div>` : "";

  // ── рейтинг и окружение: крупный общий балл + пять плиток «балл и главная причина»
  const whyLine = (i) => {
    const w = axisItems(a, i);
    if (!w) return "";
    const top = (kind) => w.find(([k]) => k === kind)?.[2], b = top("bad");
    const g = top("good") || (i === 3 && !b ? tr("why_none") : null);   // Соседство: помех нет — это и есть плюс
    // ни плюса, ни минуса — то же, что в строке карточки: «слабее всего — …», «адрес неточный»
    if (a.ap && i < state.meta.axes.length - 1 || !g && !b) return `<small>${esc(noMinus(a, i, a.ax[i], w))}</small>`;
    return [g && `↑ ${g}`, b && `↓ ${b}`].filter(Boolean).map((x) => `<small>${esc(x)}</small>`).join("");
  };
  const bars = axIdx.length ? `${a.sc != null ? `<div class="rp-total-sc"><b>${Math.round(a.sc)}<small> ${esc(rt("sc_of"))}</small></b>
      <span>${esc(rt("sc_sum")(axisName(best[1]), axisName(worst[1])))}</span></div>` : ""}
    <div class="rp-tiles">${axIdx.map(([v, i]) => `<div class="rp-tile rp-tile--${scoreCls(v, a.off)}"><span>${esc(axisName(i))}</span><b>${v}</b>${whyLine(i)}</div>`).join("")}</div>` : "";
  const placesRows = state.places.map((pl, i) => {
    const t = state.placeTimes[i]?.[a.id];
    if (t == null) return null;
    const w = state.placeWalk[i]?.[a.id], alt = state.placeAlt[i]?.[a.id];
    return [pl.name, `${t} ${tr("min")} · ${modeWords(placeModes(i, a.id))}`,
      [w != null && w >= 1 ? tr("walk_to_stop")(w) : "", alt != null ? tr("alt_bus")(alt) : ""].filter(Boolean).join(" · ")];
  });
  // окружение — строками «название · вид — расстояние», по одной на объект
  const kv = (d) => {
    const kind = distName(D.layers[d[0]][0]);
    return `<div class="rp-kv"><span>${esc(d[2] || kind)}${d[2] ? ` <i>${esc(lc1(kind))}</i>` : ""}</span><b>${esc(D.walkTxt(d))}</b></div>`;
  };
  const kvs = (lis) => lis.map((li) => D.nearest(li)).filter(Boolean).map(kv).join("");
  const tRow = kvs([RL.metro, RL.stop, RL.train]), kRow = kvs([RL.play, RL.school, RL.kinder, RL.nursery]);
  const negRows = D.neg.slice(0, 5).map((d) => `<div class="rp-kv"><span>${esc(distName(D.layers[d[0]][0]))}${d[2] ? ` <i>${esc(d[2])}</i>` : ""}</span><b>${esc(fmtM(d[1]))}</b></div>`).join("");
  // группы с заголовком и линией, как в сравнении; у транспорта подписи нет — её заменяет
  // заголовок группы; данные в две колонки: название — расстояние
  const fh = (title, v) => `<p class="rp-fg">${esc(title)}</p><dl class="rp-facts"><dd class="rp-wide">${v}</dd></dl>`;
  const env = `${bars}<div class="rp-panel rp-env">${(() => { const pr = placesRows.filter(Boolean); return pr.length ? fh(rt("rg_way"), pr.map(([n, v, sub]) =>
    `<div class="rp-kv"><span>${esc(n)}${sub ? ` <i>${esc(sub)}</i>` : ""}</span><b>${esc(v)}</b></div>`).join("")) : ""; })()}${[
    tRow && fh(rt("rf_transport"), tRow),
    kRow && fh(rt("rf_kids"), kRow),
    D.nearest(RL.shop) && fh(rt("rf_shop"), kvs([RL.shop])),
    D.nearest(RL.park) && fh(rt("rf_park"), kvs([RL.park])),
    fh(rt("rf_noise"), esc(a.nl == null ? "—" : a.nl === 0 ? rt("noise_low") : rt("noise_v")(a.nl, noiseSrc))),
    negRows && fh(rt("rf_neg"), negRows),
    a.fu?.length && fh(rt("fut"), a.fu.map((x) => `<div class="rp-kv"><span>${esc(futName(x))} <i>${esc(futSub(x))}</i></span><b>${esc(fmtM(x[2]))}</b></div>`).join("")),
  ].filter(Boolean).join("")}</div>`;

  // ── вопросы и проверка
  const ask = [rt("q_cz")(a.cz != null ? k(a.cz) : null), D.heatSep && rt("q_heat"), (agency || a.cms === "addr") && (!a.cms || a.cms === "est" || a.cms === "yes" || a.cms === "addr") && rt("q_agency"),
    hasEx("gr") && rt("q_garage"), a.cs && a.cs !== "ready_to_use" && rt("q_repair"),
    a.un?.includes("cs") && rt("q_state"), a.un?.includes("by") && rt("q_year"), a.un?.includes("l") && rt("q_lift"),
    a.ut === "developer" ? rt("q_dev") : rt("q_kw"), a.ut !== "developer" && rt("q_why")].filter(Boolean);
  const firstNeg = negClose[0];
  const check = [state.places.length && rt("k_stop"), a.nl >= QUIET_DB && noiseSrc && rt("k_noise")(noiseSrc),
    firstNeg && rt("k_neg")(`${lc1(distName(D.layers[firstNeg[0]][0]))} ${rt("in_m")(fmtM(firstNeg[1]))}`),
    a.fl != null && a.fl <= 1 && rt("k_light"), hasEx("g") && rt("k_garden"), a.fl != null && a.tf && a.fl === a.tf && rt("k_roof"),
    rt("k_damp"), rt("k_common"),
    // Что построят рядом: своих данных нет — только напоминание и ссылки: Geoportal на месте
    // квартиры (план MPZP — «Raport o działce» по соседнему участку) и реестр разрешений GUNB
    a.lat != null && (a.blur || 0) < 100 && { html: esc(rt("k_build")) + ` <a href="${esc(geoportalUrl(a))}" target="_blank" rel="noopener">Geoportal\u00a0↗</a> · <a href="https://wyszukiwarka.gunb.gov.pl/" target="_blank" rel="noopener">${esc(rt("k_build_gunb"))}\u00a0↗</a>` },
    a.ut !== "developer" && { html: esc(rt("k_kw")) + ` <a href="https://ekw.ms.gov.pl/" target="_blank" rel="noopener">ekw.ms.gov.pl\u00a0↗</a>` },
  ].filter(Boolean);

  // «Правда об объявлении» — обещания продавца о месте против данных (в карточке — та же разметка).
  // Перевыставления — уже в «Рынке», czynsz/комиссия — в «Вопросах»: здесь только повторы объявления
  const TP = truthParts(a), trFacts = TP.copies;
  const truthBody = TP.claims.length || trFacts.length ? `<div class="rp-panel"><ul class="tru-list">${TP.claims.join("")}${
    trFacts.map((f) => `<li>${TP.mark(null).replace("≈", "•")}<span>${esc(f)}</span></li>`).join("")}</ul></div>` : "";
  const sec = (title, body, lead = "") => `<section class="rp-sec"><div class="rp-head"><h2 class="rp-h2">${esc(title)}</h2>${lead ? `<p class="rp-lead">${esc(lead)}</p>` : ""}</div>${body}</section>`;
  // отчёт вне базы (id «x…»): пометка, что известно; по адресу — поля, чем больше, тем полнее
  const ext = a.id?.startsWith("x") && EXT ? (EXT.kind === "addr"
    ? `<div class="rp-note">ⓘ <span>${rt("ext_addr")}</span></div>${extFormHtml()}`
    : `<div class="rp-note">ⓘ <span>${rt("ext_link")(a.seen ? fmtDate(a.seen) : "")}</span></div>`) : "";
  const truth = truthBody ? sec(tr("tru_t"), truthBody, TP.bad ? tr("tru_bad")(TP.bad) : TP.ok ? tr("tru_ok") : "") : "";
  return `${head}${ext}
    ${sec(rt("s_price"), `<div class="rp-blk"><h3 class="rp-label">${rt("l_market")}</h3>${market}</div>
      ${a.p ? `<div class="rp-blk"><h3 class="rp-label">${rt("l_total")}</h3>${total}</div>
      <div class="rp-blk"><h3 class="rp-label">${rt("l_month")}</h3>${monthly}</div>` : `<p class="rp-lead">${esc(rt(EXT?.kind === "addr" ? "no_price" : "no_price_ad"))}</p>`}`)}
    ${truth}
    ${a.p ? sec(rt("s_trade"), trade) : ""}
    ${sec(rt("s_pros"), prosHtml)}
    ${photos ? sec(rt("s_photos"), photos) : ""}
    ${plans ? sec(rt("s_plan"), plans) : ""}
    ${sec(rt("s_rate"), env)}
    <section class="rp-sec rp-two">
      <div class="rp-blk"><div class="rp-head"><h2 class="rp-h2">${rt("s_ask")}</h2><p class="rp-lead">${rt("s_ask_lead")}</p></div>
        <ol class="rp-ol rp-panel">${ask.map((q) => `<li>${esc(q)}</li>`).join("")}</ol></div>
      <div class="rp-blk"><div class="rp-head"><h2 class="rp-h2">${rt("s_check")}</h2><p class="rp-lead">${rt("s_check_lead")}</p></div>
        <div class="rp-panel rp-checks">${check.map((c) => `<label class="ds-check"><input type="checkbox"> <span>${typeof c === "object" ? c.html : esc(c)}</span></label>`).join("")}</div></div>
    </section>
    <footer class="rp-footer"><span>${esc(rt("sources"))}</span><span>${esc(rt("disclaimer"))}</span></footer>`;
}
const ROUNDH = (v, step = 100) => Math.round(v / step) * step;

/* Отчёт вне базы: id «x<код>» — данные с сервера (6.valuate /report/ext/<код>): объявление
 * Otodom не из базы (kind=link) или адрес (kind=addr) — та же запись, что у квартиры сайта,
 * плюс сделки, «Что рядом» и фото; подмешиваются в общие словари отчёта. */
let EXT = null;
async function loadExt(id) {
  try {
    const r = await fetch(`${API_BASE}/report/ext/${encodeURIComponent(id.slice(1))}`);
    EXT = r.ok ? await r.json() : null;
  } catch (e) { EXT = null; }
}
function extInject(id) {
  if (!EXT) return;
  rcnData = rcnData || {}; if (EXT.rcn) rcnData[id] = EXT.rcn;
  rpData = rpData || {}; if (EXT.report) rpData[id] = EXT.report;
  if (distData) { distData.apts = distData.apts || {}; distData.apts[id] = EXT.dist || []; }
  photoData = photoData || {}; photoData[id] = (EXT.photos || []).map((u) => [u, u]);
  planData = planData || {}; planData[id] = EXT.plans || [];
}
function extFormHtml() {
  const f = EXT?.fields || {};
  const inp = (key, label, step = "1") => `<label>${esc(rt(label))}<input class="ds-input" type="number" inputmode="decimal" step="${step}" min="0" name="${key}" value="${f[key] ?? ""}"></label>`;
  return `<form class="rp-ext-form rp-panel" id="rp-ext-form">${inp("area", "ef_area", "0.01")}${inp("price", "ef_price")}${inp("rooms", "ef_rooms")}
    ${inp("floor", "ef_floor")}${inp("total_floors", "ef_tf")}${inp("build_year", "ef_year")}
    <label>${esc(rt("ef_market"))}<select class="ds-input" name="market"><option value="secondary"${f.market !== "primary" ? " selected" : ""}>${esc(rt("ef_sec"))}</option><option value="primary"${f.market === "primary" ? " selected" : ""}>${esc(rt("ef_prim"))}</option></select></label>
    <button type="submit" class="ds-btn ds-btn--primary">${esc(rt("ef_go"))}</button><span class="rp-ext-msg" aria-live="polite"></span></form>`;
}
function bindExtForm() {
  const form = $("#rp-ext-form");
  if (!form || !EXT) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    const msg = form.querySelector(".rp-ext-msg");
    msg.textContent = rt("ef_wait");
    const body = { lat: EXT.apt.lat, lon: EXT.apt.lon, address: EXT.apt.st };
    new FormData(form).forEach((v, k) => { if (v !== "") body[k] = v; });
    try {
      const r = await fetch(`${API_BASE}/report/ext`, { method: "POST", headers: { "Content-Type": "application/json", ...(profileToken() ? { "X-Profile-Token": profileToken() } : {}) }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok || !j.code) throw new Error(j.error || "");
      location.replace(`?report=x${encodeURIComponent(j.code)}&lang=${LANG}`);
    } catch (err) { msg.textContent = srvMsg(err.message, rt("ef_err")); }
  };
}

async function openReport(id) {
  document.body.classList.add("report-mode");
  let host = $("#report");
  if (!host) { host = document.createElement("div"); host.id = "report"; document.body.appendChild(host); }
  const isExt = id.startsWith("x");
  if (isExt) await loadExt(id);
  const flatOf = () => state.all.find((x) => x.id === id) || state.all.find((x) => altKeys(x).includes(id) || x.g === id);
  const render = () => {
    if (isExt) extInject(id);
    // по любому номеру квартиры: ссылка из бота могла быть от повтора у другого продавца (B-1664)
    const a = flatOf() || (isExt && EXT ? EXT.apt : null);
    const title = isExt && EXT?.kind === "addr" ? rt("addr_title") : rt("title");
    const bar = `<header class="rp-top"><div class="rp-brand"><a href="homepage.html?lang=${LANG}"><svg class="brand-logo" viewBox="0 0 32 32" aria-hidden="true"><rect width="32" height="32" rx="9" fill="var(--accent-fill)"/><path d="M6 13 11 23.5l5-8.5 5 8.5 5-10.5" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 10.8 16 7.4l4 3.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Warsaw Flats</a><span>${title}</span></div>
      <div class="rp-actions"><button type="button" class="ds-btn ds-btn--head" id="rp-share" aria-label="${rt("share")}">${SHARE_SVG}<span>${rt("share")}</span></button>
        <button type="button" class="ds-btn ds-btn--head" id="rp-tg" aria-label="${rt("tg")}">${SHARE_SVG}<span class="rp-l">${rt("tg")}</span><span class="rp-s">Telegram</span></button>
        <button type="button" class="ds-btn ds-btn--primary ds-btn--head" id="rp-pdf" aria-label="${rt("pdf")}"><span class="rp-l">${rt("pdf")}</span><span class="rp-s">PDF</span></button></div></header>`;
    // телефон: «Поделиться» — значком, «Открыть в Telegram» → «Telegram», «Сохранить PDF» → «PDF»
    // (CSS .rp-l/.rp-s); квартиры нет (сняли) — без кнопок «поделиться», зато путь к списку
    const notFound = `<p class="rp-lead">${rt("notfound")}</p><p><a class="ds-btn" href="${location.pathname}?lang=${LANG}">${rt("back")}</a></p>`;
    host.innerHTML = (a ? bar : bar.replace(/<div class="rp-actions">[\s\S]*<\/div><\/header>/, "</header>"))
      + `<main class="rp">${a ? reportHtml(a) : notFound}</main>`;
    document.title = [rt("title"), a && (a.st || a.d)].filter(Boolean).join(" — ");
    if (!a) return;
    $("#rp-pdf").onclick = () => window.print();
    // «Открыть в Telegram»: бот пришлёт этот отчёт в чат
    $("#rp-tg").onclick = () => {
      toast(rt("tg_toast"));
      setTimeout(() => { location.href = `https://t.me/Flats_Warsaw_Bot?start=r_${encodeURIComponent(id)}`; }, 600);
    };
    bindExtForm();
    $("#rp-share").onclick = async () => shareOut(await shortUrl(new URLSearchParams({ report: id, lang: LANG })),
      a ? `${rt("title")}: ${[a.d, a.st].filter(Boolean).join(", ")}` : rt("title"));
  };
  render();
  // сбой одного загрузчика не ломает отчёт: без try reportRerender остался бы null, и
  // галочки «первое жильё»/«комиссии нет» перестали бы работать
  await Promise.allSettled([loadRcn(), loadHist(), loadReportData(), loadHeavy(), loadPhotos(flatOf()?.id || id), loadPlans()]);
  if (!distData || !isExt && !(rcnData && histData && rpData)) {      // неполный отчёт врёт: «минусов рядом нет» (B-1648)
    host.querySelector("main").innerHTML = `<p class="rp-lead">${esc(tr("load_fail_rep"))}</p><p><button type="button" class="ds-btn" id="rp-retry">${tr("err_btn")}</button></p>`;
    host.querySelector(".rp-actions")?.remove();
    $("#rp-retry").onclick = () => location.reload();
    return;
  }
  render();
  reportRerender = render;
}
let reportRerender = null;

/* «Это моё первое жильё» в отчёте: PCC 2% не платится — убираем налог из полной стоимости и
 * первого взноса. Выбор помнит браузер, для всех отчётов сразу. */
const PCC_KEY = "wf_pcc_first";
function pccFirstHome() { try { return localStorage.getItem(PCC_KEY) === "1"; } catch { return false; } }
/* «Для меня комиссии нет»: комиссию агентства продавца платит не покупатель — отмечается по
 * каждой квартире отдельно. */
const NOCOMM_KEY = "wf_nocomm";
function noCommSet() { try { return new Set(JSON.parse(localStorage.getItem(NOCOMM_KEY) || "[]")); } catch { return new Set(); } }
function noCommFor(id) { return noCommSet().has(id); }
/* «Паркинг / кладовку не беру»: необязательные убираются из цены покупки — по каждой квартире */
const NOX_KEY = "wf_nox";
function noXSet() { try { return new Set(JSON.parse(localStorage.getItem(NOX_KEY) || "[]")); } catch { return new Set(); } }
function noXFor(id, x) { return noXSet().has(`${id}:${x}`); }
/* Необязательные паркинг и кладовка (zł): p, s; split — xo из них складывается (иначе общая
 * сумма объявления: один переключатель «p» на оба). Как ownership.opt_parts. */
// Необязательная часть xo: split — паркинг и кладовка по отдельности (два переключателя);
// иначе вся сумма у одного: у паркинга, если он необязателен, иначе у кладовки (B-1437)
function xOpts(a) {
  const pa = ["opt", "ask"].includes(a.pst) ? a.ps || a.pk || 0 : 0, sa = ["opt", "ask"].includes(a.sst) ? a.sp || 0 : 0;
  if (!a.xo) return { p: 0, s: 0, split: false };
  if (pa && sa && pa + sa === a.xo) return { p: pa, s: sa, split: true };
  return pa || !sa ? { p: a.xo, s: 0, split: false } : { p: 0, s: a.xo, split: false };
}
document.addEventListener("change", (e) => {
  if (e.target?.classList?.contains("rp-nox")) {
    try {
      const s = noXSet(), key = `${e.target.dataset.id}:${e.target.dataset.x}`;
      e.target.checked ? s.add(key) : s.delete(key);
      localStorage.setItem(NOX_KEY, JSON.stringify([...s].slice(-400)));
    } catch { /* приватный режим */ }
    const y = window.scrollY;
    reportRerender?.();
    window.scrollTo(0, y);
    return;
  }
  const id = e.target?.id;
  if (id !== "rp-pcc" && id !== "rp-comm") return;
  try {
    if (id === "rp-pcc") localStorage.setItem(PCC_KEY, e.target.checked ? "1" : "0");
    else {
      const s = noCommSet(), aid = e.target.dataset.id;
      e.target.checked ? s.add(aid) : s.delete(aid);
      localStorage.setItem(NOCOMM_KEY, JSON.stringify([...s].slice(-200)));
    }
  } catch { /* приватный режим */ }
  const y = window.scrollY;
  reportRerender?.();
  window.scrollTo(0, y);
});
