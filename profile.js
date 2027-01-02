/* profile.js — «Мой профиль». Без входа — всё из localStorage этого браузера (избранное
 * wf_fav, скрытые wf_hidden, места wf_places, «Важно для меня» wf_want). Вход по личной ссылке
 * из бота — site-ui.js::syncProfile(): места из профиля на сервере, избранное/скрытые объединены
 * с ботом, плюс поиск (один на сайте и в боте — блок «Мой поиск»; менять — «Сохранить поиск»
 * на сайте или в боте). */
import { initTheme, initLang, initProfile, profileToken, forgetProfileToken, syncProfile, liveCount, srvMsg } from "./site-ui.js?v=920a2bb26b23";
import { pageDict } from "./lib/tr.js?v=920a2bb26b23";
import { saveLocal, turnOn } from "./lib/saved.js?v=920a2bb26b23";
import { API_BASE } from "./api-base.js?v=920a2bb26b23";

const T = pageDict("prof_");   // тексты — 0.common/texts.json, ключи prof_…

const state = { prof: null };
let tr = (k) => T.ru[k] ?? k;

function stored(key) {
  try { const v = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(v) ? v : []; }
  catch { return []; }
}

const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

/* «4–5+ комн. · от 60 м² · до 900 тыс. zł · все районы» из фильтров бота
 * (settings.json → filters[chat_id], те же ключи, что читает notifier.py). */
function searchSummary(f) {
  const bits = [];
  const rooms = asList(f.rooms).map(String).sort();
  if (rooms.length) {
    const lab = (r) => (r === "5" ? "5+" : r);
    const consecutive = rooms.every((r, i) => i === 0 || +r === +rooms[i - 1] + 1);
    bits.push(tr("rooms")(rooms.length > 1 && consecutive
      ? `${lab(rooms[0])}–${lab(rooms[rooms.length - 1])}` : rooms.map(lab).join(", ")));
  }
  if (f.area_min) bits.push(tr("area")(f.area_min));
  if (f.area_max != null) bits.push(tr("area_max")(f.area_max));
  const k = (v) => Math.round(v / 1000).toLocaleString("ru-RU");
  if (f.price_min != null) bits.push(tr("price_min")(k(f.price_min)));
  if (f.price_max) bits.push(tr("price")(k(f.price_max)));
  if (f.year_min != null || f.year_max != null) bits.push(tr("year")(
    f.year_min != null && f.year_max != null ? `${f.year_min}–${f.year_max}` : f.year_min != null ? `≥ ${f.year_min}` : `≤ ${f.year_max}`));
  if (f.commute_max != null) bits.push(tr("commute")(f.commute_max));
  const nAx = Object.keys(f.axes_min || {}).length;
  if (nAx) bits.push(tr("axes")(nAx));
  if (f.score != null) bits.push(tr("score")(f.score));
  if (f.score_max != null) bits.push(tr("score_max")(f.score_max));
  asList(f.user_type).forEach((v) => bits.push(tr("ut")[v] ?? v));
  asList(f.market_type).forEach((v) => bits.push(tr("mt")[v] ?? v));
  asList(f.construction_status).forEach((v) => bits.push(tr("cs")[v] ?? v));
  // микрорайон «Białołęka:Tarchomin» — по имени; районы и микрорайоны вместе (B-1671)
  const d = [...asList(f.district), ...asList(f.subdistrict).map((x) => String(x).split(":").pop())];
  bits.push(!d.length ? tr("all_d") : d.length <= 2 ? d.join(", ") : tr("districts")(d.length));
  return Object.keys(f).some((key) => key !== "addr") ? bits.join(" · ") : tr("pf_no_filters");
}

/* Поиск сайта (параметры адреса app.html) → поля бота — зеркало
 * bot_filters.from_query, только для подписи и сравнения (без проверок). */
const Q_NUM = { price_min: ["price_min", 1000], price: ["price_max", 1000], area: ["area_min", 1],
  area_max: ["area_max", 1], score: ["score", 1], score_max: ["score_max", 1], year: ["year_min", 1],
  year_max: ["year_max", 1], commute: ["commute_max", 1] };
const Q_SET = { rooms: "rooms", district: "district", sub: "subdistrict", mt: "market_type", ut: "user_type", cs: "construction_status" };
function queryToFilters(q) {
  const f = {};
  Object.entries(Q_NUM).forEach(([k, [field, mult]]) => { if (q[k] != null && q[k] !== "") f[field] = +q[k] * mult; });
  Object.entries(Q_SET).forEach(([k, field]) => {
    const v = String(q[k] || "").split(",").filter(Boolean);
    if (v.length) f[field] = v;
  });
  const ax = {};
  Object.keys(q).filter((k) => /^ax\d+$/.test(k)).forEach((k) => { ax[k.slice(2)] = +q[k]; });
  if (Object.keys(ax).length) f.axes_min = ax;
  return f;
}

/* Сравнимый вид поиска — как app.js::normQuery (списки отсортированы, числа числами) */
const LIST_KEYS = new Set(Object.keys(Q_SET));
function normQuery(q) {
  const out = {};
  Object.entries(q || {}).forEach(([k, v]) => {
    if (v == null || v === "" || !(k in Q_NUM || LIST_KEYS.has(k) || /^ax\d+$/.test(k))) return;
    out[k] = LIST_KEYS.has(k) ? String(v).split(",").filter(Boolean).sort().join(",") : +v;
  });
  return JSON.stringify(Object.keys(out).sort().map((k) => [k, out[k]]));
}

/* Поиск, открытый на сайте в этом браузере (app.js пишет его в wf_last_q);
 * null — сайт здесь ещё не открывали. */
function siteQuery() {
  let raw = null;
  try { raw = localStorage.getItem("wf_last_q"); } catch {}
  return raw == null ? null : Object.fromEntries(new URLSearchParams(raw));
}

/* Та же ссылка, что шлёт бот: параметры сайта сервер собрал из фильтров бота
 * (bot_filters.to_query) — сайт откроется уже с этим поиском. */
function searchUrl(query) {
  const q = new URLSearchParams(query || {}).toString();
  return "app.html" + (q ? `?${q}` : "");
}

function render() {
  const prof = state.prof;
  const logged = !!prof;
  const status = document.getElementById("pf-status");
  // токен есть, а сервер не ответил — не «без входа»
  status.textContent = tr(logged ? "profile_in" : state.offline ? "pf_offline" : "profile_device");

  // только квартиры, которые сейчас в продаже (снятые список всё равно не покажет)
  liveCount("wf_fav").then((n) => { document.getElementById("pf-fav").textContent = String(n); });
  liveCount("wf_hidden").then((n) => { document.getElementById("pf-hidden").textContent = String(n); });
  document.getElementById("pf-fav-note").textContent = tr(logged ? "pf_fav_in" : "pf_local");
  document.getElementById("pf-hidden-note").textContent = tr(logged ? "pf_hidden_in" : "pf_hidden_out");

  const places = (logged && Array.isArray(prof.prefs.places) ? prof.prefs.places : stored("wf_places")).slice(0, 3);
  const host = document.getElementById("pf-places");
  host.textContent = "";
  places.forEach((pl) => {
    const row = document.createElement("span");
    const b = document.createElement("b");
    b.textContent = pl.name || "";
    row.append(b, pl.q ? ` · ${pl.q}` : "", ` · ${tr("pf_transit")}`);
    host.appendChild(row);
  });
  host.hidden = !places.length;
  document.getElementById("pf-places-note").textContent =
    places.length ? tr("pf_places_note")(places[0].name || "") : tr("pf_places_none");

  // Заметки: при входе — из профиля (prefs.notes), иначе wf_notes этого браузера
  let notes = logged && prof.prefs && prof.prefs.notes ? prof.prefs.notes : null;
  if (!notes) { try { notes = JSON.parse(localStorage.getItem("wf_notes") || "{}"); } catch { notes = {}; } }
  const nl = Object.values(notes || {}).filter((n) => n && n.t).sort((x, y) => (y.at || 0) - (x.at || 0));
  document.getElementById("pf-notes").textContent = String(nl.length);
  const nh = document.getElementById("pf-notes-list");
  nh.replaceChildren(...nl.slice(0, 2).map((n) => { const e = document.createElement("span"); e.textContent = `«${n.t.length > 60 ? n.t.slice(0, 60) + "…" : n.t}»`; return e; }));
  if (nl.length > 2) { const more = document.createElement("span"); more.className = "ds-note"; more.textContent = tr("pf_notes_more")(nl.length - 2); nh.appendChild(more); }
  nh.hidden = !nl.length;
  document.getElementById("pf-notes-note").textContent = tr(nl.length ? "pf_notes_note" : "pf_notes_none");

  const want = stored("wf_want").filter((c) => c in T.ru.wa);
  const wantHost = document.getElementById("pf-want");
  wantHost.textContent = "";
  want.forEach((c, i) => {
    const tag = document.createElement("span");
    tag.className = "ds-tag ds-tag--yes";
    tag.textContent = `${i + 1}. ${tr("wa")[c]}`;
    wantHost.appendChild(tag);
  });
  document.getElementById("pf-want-note").hidden = !want.length;   // без выбора пример уже в «Ничего не выбрано»
  if (!want.length) {
    const none = document.createElement("span");
    none.className = "ds-note";
    none.textContent = tr("pf_want_none");
    wantHost.appendChild(none);
  }

  document.getElementById("pf-search-box").hidden = !logged;
  document.getElementById("pf-tg").hidden = !logged;
  document.getElementById("pf-login").hidden = logged;
  document.getElementById("pf-login-text").innerHTML = tr(state.offline ? "pf_offline_text" : "pf_login_text");   // свой текст словаря
  const list = logged ? prof.bot.searches : null, many = !!list?.length;
  document.getElementById("pf-searches").hidden = !many;
  for (const id of ["pf-search", "pf-notify", "pf-ntf", "pf-search-open"]) document.getElementById(id).hidden = many;
  document.querySelector("#pf-search-box [data-i18n='pf_search_t']").textContent = tr(many ? "pf_searches_t" : "pf_search_t");
  if (many) renderSearches(list);
  if (logged) {
    const f = prof.bot.filters || {};
    document.getElementById("pf-search").textContent = searchSummary(f);
    document.getElementById("pf-notify").textContent = tr(prof.bot.subscribed ? "pf_notify_on" : "pf_notify_off");
    const ntf = document.getElementById("pf-ntf");
    ntf.textContent = tr(prof.bot.subscribed ? "pf_ntf_on" : "pf_ntf_off");
    ntf.classList.toggle("ds-tag--yes", !!prof.bot.subscribed);
    document.getElementById("pf-search-open").href = searchUrl(prof.bot.query);
    // На сайте открыт другой поиск — предложить сделать его своим (несколько поисков —
    // сохранить новым, если такого среди сохранённых нет и их меньше 5)
    const site = siteQuery();
    const diff = site != null && (list && list.length
      ? !list.some((x) => normQuery(x.query || {}) === normQuery(site)) && list.length < 5
      : normQuery(site) !== normQuery(prof.bot.query || {}));
    if (list && list.length) document.getElementById("pf-diff-save").textContent = tr("pf_diff_new");
    document.getElementById("pf-diff").hidden = !diff;
    document.getElementById("pf-search-open").classList.toggle("ds-btn--primary", !diff);
    if (diff) {
      const text = document.getElementById("pf-diff-text");
      const b = document.createElement("b");
      b.textContent = searchSummary(queryToFilters(site));
      text.replaceChildren(`${tr("pf_diff")} `, b, `. ${tr("pf_diff_tail")}`);
      document.getElementById("pf-diff-open").href = searchUrl(site);
    }
  }
}

const NAME_MAX = 40;   // как в 0.common/searches.py
/* Что сейчас правят в «Моих поисках»: {sid, mode: "rename" | "del" | "notify", text, err}. Лежит в
 * модуле, а не в разметке: render() (синхронизация, язык) не сбрасывает набранное имя. */
let edit = null;

/* «Мои поиски» (до 5): имя, сводка, «Показать», уведомления, переименовать, удалить.
 * Имя и подтверждение удаления — на месте кнопок поиска, ошибка — под ними.
 * Правки — POST /profile/search/edit, бот применяет их в течение минуты. */
function renderSearches(list) {
  const ul = document.getElementById("pf-searches");
  ul.replaceChildren(...list.map((x) => {
    const li = document.createElement("li");
    const name = document.createElement("div");
    name.className = "pf-s-name";
    name.append(x.name);
    const tag = document.createElement("span");
    const on = x.notify && state.prof.bot.subscribed;   // выключены целиком — не приходят ни по одному
    tag.className = `ds-tag${on ? " ds-tag--yes" : ""}`;
    tag.textContent = tr(on ? "pf_s_on" : "pf_s_off");
    name.append(tag);
    const sum = document.createElement("div");
    sum.className = "pf-s-sum";
    sum.textContent = searchSummary(queryToFilters(x.query || {}));
    const my = edit?.sid === x.id ? edit : null;
    let act = document.createElement("div");
    act.className = "pf-s-act";
    const show = document.createElement("a");
    show.className = "ds-btn";
    show.href = searchUrl(x.query);
    show.textContent = tr("pf_s_show");
    const btn = (label, fn) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "ds-btn"; b.textContent = label; b.onclick = fn;
      return b;
    };
    const ntf = btn(tr(on ? "pf_s_mute" : "pf_s_unmute"), () => editSearch({ sid: x.id, op: "notify", on: !on }, () => {
      if (on) x.notify = false; else turnOn(state.prof.bot, x);
    }));
    ntf.id = `pf-notify-${x.id}`;
    act.append(show, ntf);
    // Редкие действия — значками справа от имени, подальше от «Показать»
    const ico = (label, svg, op) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "ds-icon-btn"; b.title = label;
      b.id = `pf-${op}-${x.id}`;
      b.setAttribute("aria-expanded", String(my?.mode === op));
      b.setAttribute("aria-label", `${label}: ${x.name}`);
      b.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svg}</svg>`;
      b.onclick = () => (my?.mode === op ? closeEdit() : openEdit(x, op));
      return b;
    };
    const tools = document.createElement("div");
    tools.className = "pf-s-tools";
    tools.append(
      ico(tr("pf_s_rename"), '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>', "rename"),
      ico(tr("pf_s_del"), '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/>', "del"));
    if (my?.mode === "rename") act = renameForm(x);
    if (my?.mode === "del") {
      act.classList.add("pf-s-ask");
      act.setAttribute("role", "group");
      const q = document.createElement("p");
      q.id = "pf-s-q"; q.textContent = `${tr("pf_s_del_q")} «${x.name}»?`;
      act.setAttribute("aria-labelledby", q.id);
      const why = list.length === 1 ? (state.prof.bot.subscribed || state.prof.bot.fav_only ? "pf_s_del_last" : "")
        : on && !list.some((y) => y !== x && y.notify) ? "pf_s_del_muted" : "";
      if (why) {
        const warn = document.createElement("span");
        warn.className = "pf-s-warn"; warn.textContent = tr(why);
        q.append(warn);
      }
      const del = btn(tr("pf_s_del"), () => editSearch({ sid: x.id, op: "delete" }, () => {
        list.splice(list.indexOf(x), 1);
        // удалён последний — бот выключает уведомления (bot.py _remove_search)
        if (!list.length) Object.assign(state.prof.bot, { filters: {}, query: {}, subscribed: false });
      }));
      del.classList.add("pf-s-del");
      const no = btn(tr("pf_s_cancel"), closeEdit);
      no.id = "pf-s-focus";
      act.onkeydown = (e) => { if (e.key === "Escape") closeEdit(); };
      act.replaceChildren(q, del, no);
    }
    const head = document.createElement("div");
    head.className = "pf-s-head";
    head.append(name, tools);
    li.append(head, sum, act);
    if (my?.err) {
      const err = document.createElement("p");
      err.className = "ds-note pf-err"; err.setAttribute("role", "alert"); err.textContent = my.err;
      li.append(err);
    }
    return li;
  }));
  const note = document.createElement("li");
  note.className = "ds-note";
  note.textContent = tr("pf_s_note");
  ul.append(note);
}

function openEdit(x, mode) {
  edit = { sid: x.id, mode, text: x.name };
  render();
  const el = document.getElementById("pf-s-focus");
  el?.focus();
  el?.select?.();
}

/* Закрыть и вернуть фокус на кнопку, которой открывали (поиск удалён — на первую в списке) */
function closeEdit() {
  const id = edit && `pf-${edit.mode}-${edit.sid}`;
  edit = null;
  render();
  (document.getElementById(id) || document.querySelector("#pf-searches button"))?.focus();
}

function renameForm(x) {
  const f = document.createElement("form");
  f.className = "pf-s-act";
  const inp = document.createElement("input");
  inp.className = "ds-input"; inp.id = "pf-s-focus"; inp.maxLength = NAME_MAX; inp.value = edit.text;
  inp.setAttribute("aria-label", tr("pf_s_rename_q"));
  inp.oninput = () => { edit.text = inp.value; };
  const ok = document.createElement("button");
  ok.type = "submit"; ok.className = "ds-btn ds-btn--primary"; ok.textContent = tr("pf_s_save");
  const no = document.createElement("button");
  no.type = "button"; no.className = "ds-btn"; no.textContent = tr("pf_s_cancel"); no.onclick = closeEdit;
  f.onkeydown = (e) => { if (e.key === "Escape") closeEdit(); };
  f.onsubmit = (e) => {
    e.preventDefault();
    const n = edit.text.split(/\s+/).filter(Boolean).join(" ").slice(0, NAME_MAX);
    if (!n || n === x.name) return closeEdit();
    editSearch({ sid: x.id, op: "rename", name: n }, () => { x.name = n; });
  };
  f.append(inp, ok, no);
  return f;
}

async function editSearch(body, after) {
  const mine = edit?.sid === body.sid ? edit : (edit = { sid: body.sid, mode: "notify" });
  document.querySelectorAll("#pf-searches button, #pf-searches input").forEach((b) => { b.disabled = true; });
  try {
    const r = await fetch(`${API_BASE}/profile/search/edit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Profile-Token": profileToken() },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ok) throw new Error(data.error || "");
    after();
    if (edit === mine) closeEdit(); else render();
  } catch (e) {
    mine.err = srvMsg(e.message, tr("pf_save_err"));
    render();
    if (edit === mine) document.getElementById("pf-s-focus")?.focus();
  }
}

/* «Сохранить как мой поиск» — то же, что «Сохранить поиск» над списком
 * (POST /profile/search): поиск сайта становится поиском бота. */
async function saveSiteSearch() {
  const btn = document.getElementById("pf-diff-save"), err = document.getElementById("pf-diff-err");
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = tr("pf_saving"); err.hidden = true;
  try {
    const r = await fetch(`${API_BASE}/profile/search`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Profile-Token": profileToken() },
      body: JSON.stringify({ query: siteQuery() || {}, ...(state.prof.bot.searches?.length ? { new: true } : {}) }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok || !data.ok) throw new Error(data.error || "");
    saveLocal(state.prof.bot, { query: data.query, isNew: true, name: searchSummary(queryToFilters(data.query)) });
    const addr = state.prof.bot.filters?.addr;
    state.prof.bot = { ...state.prof.bot, query: data.query, subscribed: true,
                       filters: { ...queryToFilters(data.query), ...(addr ? { addr } : {}) } };
    render();
  } catch (e) {
    err.textContent = srvMsg(e.message, tr("pf_save_err"));
    err.hidden = false;
  } finally {
    btn.disabled = false; btn.textContent = label;
  }
}

initTheme();
initProfile();
const langApi = initLang(T, (_lang, t) => { tr = t; render(); });
tr = langApi.tr;
render();

document.getElementById("pf-diff-save").onclick = saveSiteSearch;

document.getElementById("pf-logout").onclick = () => {
  forgetProfileToken();
  location.reload();
};

if (profileToken()) {
  syncProfile().then((prof) => {
    state.prof = prof;
    state.offline = !prof && !!profileToken();   // 401 токен уже стёр — тогда это не «нет связи»
    render();
  });
}
