/* valuate.js — форма ручного ввода → POST 6.valuate/api.py → рендер результата. Своя
 * независимая форма (без общего state с app.js); тема, язык и профиль — общий site-ui.js. */

import { initTheme, initLang, initProfile, rateHelpBtn, srvMsg, profileToken } from "./site-ui.js?v=d2e1f3f8f1b0";
import { pageDict } from "./lib/tr.js?v=d2e1f3f8f1b0";
// Адрес бэкенда: localhost в исходниках, живой адрес туннеля в опубликованной
// копии — см. api-base.js.
import { API_BASE } from "./api-base.js?v=d2e1f3f8f1b0";
import { esc } from "./lib/format.js?v=d2e1f3f8f1b0";

const $ = (s) => document.querySelector(s);

// Те же районы, что в config_scoring.DISTRICT_SCORES (2.scoring/config_scoring.py) —
// список не приходит с бэкенда специально: страница должна показать варианты
// ДО первого запроса к /valuate, а не после. Названия районов — официальные
// польские топонимы, не переводятся при смене языка (как и на app.html).
const DISTRICTS = [
  "Śródmieście", "Mokotów", "Żoliborz", "Ochota", "Ursynów", "Wola", "Wilanów",
  "Bielany", "Bemowo", "Praga-Południe", "Praga-Północ", "Targówek", "Włochy",
  "Ursus", "Białołęka", "Wawer", "Rembertów", "Wesoła",
];

// Языконезависимые ключи (те же значения, что принимает 6.valuate/api.py и
// что использует LABEL.mt/ut/cs в app.js) — отображаемые подписи берутся из
// T[lang].market/seller/cond ниже, сам ключ в payload не переводится.
const MARKET_VALUES = ["primary", "secondary"];
const SELLER_VALUES = ["private", "developer", "agency"];
// condition принимается бэкендом и эхо, но пока НЕ участвует в скоринге
// (в LISTING_RULES нет отдельной шкалы состояния — см. докстринг api.py).
const COND_VALUES = ["ready_to_use", "to_completion", "to_renovation"];

// Канонические ключи осей — ТЕ ЖЕ строки, что ключи SCORE_AXES
// (2.scoring/config_scoring.py), backend ждёт axis_weights именно с такими
// ключами независимо от языка интерфейса. Отображаемая подпись — отдельно,
// через T[lang].axes[i] (тот же порядок) — переключение языка НЕ должно
// стирать выставленные пользователем веса осей.
const AXIS_IDS = ["Транспорт", "Инфраструктура", "Зелень и тишина", "Соседство", "Квартира и дом"];

const T = pageDict("val_");   // тексты — 0.common/texts.json, ключи val_…

let tr = (k) => T.ru[k] ?? k;   // заменится реальным tr() из initLang() ниже

const state = {
  locMode: "address",
  market: null, seller: null, cond: null,
  axisWeights: Object.fromEntries(AXIS_IDS.map((a) => [a, 1.0])),
};

let lastResultData = null;   // последний успешный ответ — для перерисовки при смене языка

// ── Район (select) ───────────────────────────────────────────────────────────
function buildDistrictSelect() {
  const sel = $("#v-district");
  const blank = document.createElement("option");
  blank.value = ""; blank.dataset.blank = "1";
  sel.appendChild(blank);
  DISTRICTS.forEach((d) => {
    const opt = document.createElement("option");
    opt.value = d; opt.textContent = d;
    sel.appendChild(opt);
  });
  relabelDistrictBlank();
}

function relabelDistrictBlank() {
  const blank = $("#v-district").querySelector('option[data-blank="1"]');
  if (blank) blank.textContent = tr("district_blank");
}

// ── Группы чипов с single-select (клик по выбранному — снимает выбор) ───────
// Строим из языконезависимых значений (MARKET_VALUES/…) — подпись кладём
// отдельно через relabelChipGroup(), чтобы смена языка не пересоздавала
// кнопки (и не теряла обработчики/выбранное состояние).
function buildChipGroup(hostId, values, stateKey) {
  const host = $(hostId);
  values.forEach((value) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip ds-chip";
    b.dataset.value = value;
    b.setAttribute("aria-pressed", "false");
    b.onclick = () => {
      const wasOn = b.getAttribute("aria-pressed") === "true";
      host.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", "false"));
      state[stateKey] = wasOn ? null : value;
      if (!wasOn) b.setAttribute("aria-pressed", "true");
    };
    host.appendChild(b);
  });
}

function relabelChipGroup(hostId, labels) {
  $(hostId).querySelectorAll(".chip").forEach((b) => {
    b.textContent = labels[b.dataset.value] ?? b.dataset.value;
  });
}

// Программно выставляет чип по значению (или снимает выбор, если value == null) —
// переиспользует click() существующего чипа вместо дублирования его логики.
function setChipState(hostId, stateKey, value) {
  const host = $(hostId);
  const chips = Array.from(host.querySelectorAll(".chip"));
  chips.forEach((c) => c.setAttribute("aria-pressed", "false"));
  state[stateKey] = null;
  if (value == null) return;
  const target = chips.find((c) => c.dataset.value === value);
  if (target) target.click();
}

// ── Переключатель адрес / координаты / ссылка на Otodom ─────────────────────
// Три режима местоположения (см. valuate.html #loc-mode): "address", "coords",
// "link". В режиме "link" разделы «Квартира» и «Район/рынок/продавец/состояние»
// скрыты — их значения придут со страницы объявления, дублировать поля не нужно.
function setLocMode(mode) {
  const host = $("#loc-mode");
  host.querySelectorAll(".chip").forEach((c) => {
    c.setAttribute("aria-pressed", c.dataset.mode === mode ? "true" : "false");
  });
  state.locMode = mode;
  $("#loc-address").hidden = mode !== "address";
  $("#loc-coords").hidden = mode !== "coords";
  $("#loc-link").hidden = mode !== "link";
  $("#fgrp-apartment").hidden = mode === "link";
  $("#fgrp-categories").hidden = mode === "link";
  updateSubmitLabel();
}

function updateSubmitLabel() {
  $("#v-submit").textContent = state.locMode === "link" ? tr("submit_link") : tr("submit_default");
}

function buildLocModeToggle() {
  $("#loc-mode").querySelectorAll(".chip").forEach((b) => {
    b.onclick = () => { clearError(); setLocMode(b.dataset.mode); };   // «Введите адрес» под «Координатами» ни к чему
  });
}

// ── Ползунки важности осей ──────────────────────────────────────────────────
// row.dataset.axisId хранит канонический (русский, для backend) ключ оси —
// отображаемая подпись меняется языком отдельно, см. relabelAxisRows().
function buildAxisSliders() {
  const host = $("#v-axes");
  if (!host) return;   // ползунки убраны 06.12.2026: веса всегда 1, шкала как у базы
  AXIS_IDS.forEach((axisId) => {
    const row = document.createElement("div");
    row.className = "ds-range-row";
    row.dataset.axisId = axisId;
    const name = document.createElement("span");
    name.id = "v-ax-" + AXIS_IDS.indexOf(axisId);
    const input = document.createElement("input");
    input.type = "range"; input.className = "ds-range";
    input.setAttribute("aria-labelledby", name.id);      // подпись ползунка (аудит 04.12.2026)
    input.setAttribute("aria-valuetext", "1.0×");
    input.min = "0"; input.max = "2"; input.step = "0.1"; input.value = "1";
    const val = document.createElement("span");
    val.textContent = "1.0×";
    input.oninput = () => {
      const v = parseFloat(input.value);
      state.axisWeights[axisId] = v;
      val.textContent = v.toFixed(1) + "×";
      input.setAttribute("aria-valuetext", val.textContent);
    };
    row.append(name, input, val);
    host.appendChild(row);
  });
  relabelAxisRows();
}

function relabelAxisRows() {
  $("#v-axes")?.querySelectorAll(".ds-range-row").forEach((row) => {
    row.firstElementChild.textContent = axisLabel(row.dataset.axisId);
  });
}

function axisLabel(axisId) {
  const i = AXIS_IDS.indexOf(axisId);
  const lang = document.documentElement.lang === "pl" ? "pl" : "ru";
  return T[lang].axes[i] ?? axisId;
}

// ── Сбор payload и его минимальная фронтовая валидация ──────────────────────
function numOrNull(id) {
  const v = $(id).value;
  return v === "" ? null : Number(v);
}

function buildPayload() {
  const payload = {
    area_m2: numOrNull("#v-area"),
    rooms: numOrNull("#v-rooms"),
    floor: numOrNull("#v-floor"),
    total_floors: numOrNull("#v-total-floors"),
    build_year: numOrNull("#v-year"),
    price: numOrNull("#v-price"),
    district: $("#v-district").value || null,
    market_type: state.market,
    user_type: state.seller,
    condition: state.cond,
    axis_weights: state.axisWeights,
  };
  if (state.locMode === "address") {
    payload.address = $("#v-address").value.trim();
  } else {
    payload.lat = numOrNull("#v-lat");
    payload.lon = numOrNull("#v-lon");
  }
  return payload;
}

function validateFront(payload) {
  if (state.locMode === "address") {
    if (!payload.address) return ["#v-address", () => tr("err_no_address")];
  } else {
    if (payload.lat == null || payload.lon == null) return [payload.lat == null ? "#v-lat" : "#v-lon", () => tr("err_no_coords")];
  }
  return null;
}

// ── Рендер результата ────────────────────────────────────────────────────────
function bar(name, value, i = null) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return `<span${i != null ? ` data-rh-axis="${i}" role="button" tabindex="0"` : ""}>${esc(name)}</span>
    <span class="ds-bars__track"><span class="ds-bars__fill" style="width:${v}%"></span></span>
    <span class="ds-bars__val">${v}</span>`;
}

/* Короткий адрес для результата: что ввёл человек + район из ответа
 * геокодера. Полная строка Nominatim («Skyliner, 67, Prosta, Czyste, Wola,
 * Warszawa, województwo…, 00-838, Polska») нечитаема; она остаётся в title. */
function shortAddress(typed, resolved, district) {
  const d = district || DISTRICTS.find((x) => (resolved || "").includes(x));
  const base = (typed || "").trim() || (resolved || "").split(",").slice(0, 2).join(",").trim();
  return [base, d, "Warszawa"].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(", ");
}

function renderResult(data) {
  lastResultData = data;
  const host = $("#v-result");
  host.hidden = false;

  const scoreRow = data.score != null
    ? `<div class="ds-score"><span class="ds-score__num">${Math.round(data.score)}</span><span class="ds-score__label">${esc(tr("score_label"))}${rateHelpBtn()}</span></div>`
    // B-801: без сравнения с базой сырая сумма баллов (тысячи) — не оценка; показываем «—»
    : `<div class="ds-score"><span class="ds-score__num">—</span><span class="ds-score__label">${esc(tr("raw_score_label"))}</span></div>`;

  const axesRows = AXIS_IDS.map((axisId) => {
    const a = data.axes && data.axes[axisId];
    // percentile — балл оси, как в карточках сайта (место среди квартир или сам балл, config_scoring);
    // pct_of_max (доля от максимума оси) — только если сервер без распределений
    const v = a?.percentile ?? a?.pct_of_max;
    if (v == null) return "";
    return bar(axisLabel(axisId), v, AXIS_IDS.indexOf(axisId));
  }).join("");

  const facts = [];
  const fact = (k, v, title) => facts.push(
    `<dt>${esc(k)}</dt><dd${title ? ` title="${esc(title)}"` : ""}>${esc(v)}</dd>`);
  if (data.parsed_from) {
    // Эхо того, что распознали на странице объявления (api.py: /valuate/from-link, "parsed_from")
    const p = data.parsed_from;
    const bits = [];
    if (p.rooms != null) bits.push(`${p.rooms}${tr("rooms_suffix")}`);
    if (p.area_m2 != null) bits.push(`${p.area_m2} ${tr("m2")}`);
    if (p.floor != null) bits.push(`${tr("floor_prefix")}${p.floor}${p.total_floors != null ? `/${p.total_floors}` : ""}`);
    if (p.district) bits.push(p.district);
    fact(tr("f_link"), [p.title, bits.join(", ")].filter(Boolean).join(" — "));
    if (p.price != null) fact(tr("f_price_page"), `${Math.round(p.price).toLocaleString("ru-RU")} zł`);
  }
  if (data.location && data.location.resolved_address) {
    const typed = state.locMode === "address" ? $("#v-address").value : "";
    fact(tr("f_addr"), shortAddress(typed, data.location.resolved_address, data.location.district),
         data.location.resolved_address);
  }
  if (data.location) {
    fact(tr("f_coords"), `${data.location.lat.toFixed(5)}, ${data.location.lon.toFixed(5)}`);
  }
  if (data.deal) fact(tr("f_deal"), tr("deal_val")(data.deal.pct, data.deal.n, tr({ h: "deal_w_house", s: "deal_w_similar" }[data.deal.kind] || "deal_w_near")));
  const emptyAx = AXIS_IDS.find((id) => data.axes?.[id]?.empty);
  if (emptyAx) fact(axisLabel(emptyAx), tr("ax_empty"));
  if (data.noise_lden != null) fact(tr("f_noise"), tr("noise_val")(data.noise_lden));
  if (data.gaps != null) {
    // удобства в пробелы рейтинга не входят (без них — нейтрально), но сказать о них надо
    const known = data.amenities_known !== false;
    fact(tr("f_gaps"), [known || data.gaps ? tr("gaps_val")(data.gaps) : "", known ? "" : tr("gaps_amen")].filter(Boolean).join("; "));
  }

  host.innerHTML = `
    <h2 class="val-result-title">${esc(tr("result_title"))}</h2>
    ${scoreRow}
    ${!data.norm_available ? `<p class="ds-note val-warn">${esc(tr("norm_unavailable_default"))}</p>` : ""}
    <div class="ds-bars">${axesRows}</div>
    <dl class="ds-facts">${facts.join("")}</dl>
    ${reportCta(data)}
  `;
  bindExtReport(data);
}

/* «Полный отчёт» под результатом: квартира по ссылке есть на сайте (api.py → base_id) —
 * кнопка на app.html?report=<id>; по ссылке не из базы и по адресу — отчёт вне базы
 * (POST /report/ext). */
function reportCta(data) {
  if (data.base_id) {
    const lang = document.documentElement.lang === "pl" ? "pl" : "ru";
    return `<div class="val-report">
      <h3>${esc(tr("rep_t"))}</h3>
      <ul>${tr("rep_items").map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      <div class="val-report-btns"><a class="ds-btn ds-btn--primary" href="app.html?report=${encodeURIComponent(data.base_id)}&lang=${lang}">${esc(tr("rep_btn"))}</a>
        <span class="ds-note">${esc(tr("rep_free"))}</span></div></div>`;
  }
  // вне базы: по ссылке Otodom — тот же отчёт без истории цены; по адресу — «дом и район»
  if (!data.location) return "";
  const link = !!data.parsed_from;
  return `<div class="val-report">
      <h3>${esc(tr(link ? "rep_t" : "rep_addr_t"))}</h3>
      <p class="ds-note">${esc(tr(link ? "rep_ext_note" : "rep_addr_note"))}</p>
      <div class="val-report-btns"><button type="button" class="ds-btn ds-btn--primary" id="v-ext-report">${esc(tr("rep_btn"))}</button>
        <span class="ds-note" id="v-ext-msg">${esc(tr("rep_free"))}</span></div></div>`;
}

let lastExtBody = null;
// «70B, Myśliborska, Piekiełko, Żerań, …, Polska» (Nominatim) → «Myśliborska 70B»
function shortAddr(full) {
  if (!full) return null;
  const parts = String(full).split(",").map((x) => x.trim());
  return /^\d/.test(parts[0]) && parts[1] ? `${parts[1]} ${parts[0]}` : parts[0];
}
function bindExtReport(data) {
  const btn = $("#v-ext-report");
  if (!btn) return;
  const lang = document.documentElement.lang === "pl" ? "pl" : "ru";
  const body = data.parsed_from ? { otodom_url: data.parsed_from.url } : {
    ...(lastExtBody || {}), lat: data.location.lat, lon: data.location.lon,
    address: (lastExtBody && lastExtBody.address) || shortAddr(data.location.resolved_address) };
  btn.onclick = async () => {
    btn.disabled = true;
    const msg = $("#v-ext-msg");
    msg.textContent = tr("rep_busy");
    try {
      const r = await fetch(`${API_BASE}/report/ext`, { method: "POST", headers: { "Content-Type": "application/json", ...(profileToken() ? { "X-Profile-Token": profileToken() } : {}) }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));   // туннель отдаёт HTML при сбое
      if (j.base_id) { location.href = `app.html?report=${encodeURIComponent(j.base_id)}&lang=${lang}`; return; }
      if (!r.ok || !j.code) throw new Error(j.error || "");
      location.href = `app.html?report=x${encodeURIComponent(j.code)}&lang=${lang}`;
    } catch (e) {
      msg.textContent = srvMsg(e.message, tr("rep_err"));
      btn.disabled = false;
    }
  };
}

/* Ошибка под формой. text — строка или функция (перепишется при смене языка); field — поле, из-за
 * которого не вышло: помечаем и ставим в него фокус, как в «Продать». */
let lastError = null;
function clearError() {
  lastError = null;
  const err = $("#v-err");
  err.hidden = true; err.textContent = "";
  document.querySelectorAll("#v-form [aria-invalid]").forEach((el) => {
    el.removeAttribute("aria-invalid"); el.removeAttribute("aria-describedby");
  });
}

function renderError(text, field = null) {
  // прежний результат не оставляем под новой ошибкой
  const res = $("#v-result");
  if (res) res.hidden = true;
  lastResultData = null;          // и при смене языка он не вернётся
  clearError();
  lastError = typeof text === "function" ? text : () => text;
  const err = $("#v-err");
  err.hidden = false;
  err.textContent = lastError();
  if (!field) return;
  const el = $(field);
  el.setAttribute("aria-invalid", "true");
  el.setAttribute("aria-describedby", "v-err");
  el.focus();
}

// ── Отправка ──────────────────────────────────────────────────────────────────
async function submit() {
  clearError();
  const payload = buildPayload();
  const frontError = validateFront(payload);
  if (frontError) return renderError(frontError[1], frontError[0]);
  lastExtBody = { address: payload.address || null, area: payload.area_m2, price: payload.price, rooms: payload.rooms,
    floor: payload.floor, total_floors: payload.total_floors, build_year: payload.build_year,
    market: payload.market_type || null };

  const btn = $("#v-submit");
  btn.disabled = true;
  const prevLabel = btn.textContent;
  btn.textContent = tr("submit_busy_manual");
  try {
    const resp = await fetch(`${API_BASE}/valuate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      renderError(() => srvMsg(data && data.error, tr("err_server")(resp.status)));
      return;
    }
    renderResult(data);
  } catch (e) {
    renderError(() => tr("err_backend")());
  } finally {
    btn.disabled = false;
    btn.textContent = prevLabel;
  }
}

// ── Отправка по ссылке на Otodom ─────────────────────────────────────────────
// Один запрос к 6.valuate/api.py::POST /valuate/from-link даёт СРАЗУ и
// найденные поля, и результат оценки (см. докстринг api.py) — не два
// отдельных шага. Бэкенд сам следит за безопасностью (лок скрапера/дневной
// бюджет/kill switch на антибот) — фронт просто показывает то, что пришло,
// и на "недоступно сейчас" (HTTP 409, fallback:"manual") не ломает страницу,
// а предлагает переключиться на ручной ввод.
async function submitFromLink() {
  clearError();
  const url = $("#v-otodom-url").value.trim();
  if (!url) return renderError(() => tr("err_no_link"), "#v-otodom-url");

  const btn = $("#v-submit");
  btn.disabled = true;
  const prevLabel = btn.textContent;
  btn.textContent = tr("submit_busy_link");
  try {
    const resp = await fetch(`${API_BASE}/valuate/from-link`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ otodom_url: url, axis_weights: state.axisWeights }),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok) {
      const manual = resp.status === 409 && data && data.fallback === "manual";
      renderError(() => srvMsg(data && data.error, tr("err_server")(resp.status)) + (manual ? tr("err_manual_hint") : ""));
      return;
    }
    renderResult(data);
    applyParsedFromToManualFields(data);
  } catch (e) {
    renderError(() => tr("err_backend")());
  } finally {
    btn.disabled = false;
    btn.textContent = prevLabel;
  }
}

// После успешного автозаполнения по ссылке переносим найденные значения в
// обычные ручные поля и переключаемся на режим «Координаты вручную» — все
// ДАЛЬНЕЙШИЕ пересчёты (подвинуть ползунок оси → «Оценить» ещё раз) идут
// через локальный /valuate (GIS с диска + БД для нормализации), БЕЗ повторного
// запроса к Otodom. Это единственный сетевой поход за весь сеанс правок.
function applyParsedFromToManualFields(data) {
  const p = data.parsed_from;
  if (!p || !data.location) return;

  $("#v-lat").value = data.location.lat;
  $("#v-lon").value = data.location.lon;
  if (p.area_m2 != null) $("#v-area").value = p.area_m2;
  if (p.rooms != null) $("#v-rooms").value = p.rooms;
  if (p.floor != null) $("#v-floor").value = p.floor;
  if (p.total_floors != null) $("#v-total-floors").value = p.total_floors;
  if (p.build_year != null) $("#v-year").value = p.build_year;
  if (p.price != null) $("#v-price").value = p.price;
  if (p.district_recognized && p.district) $("#v-district").value = p.district;

  setChipState("#v-market", "market", p.market_type || null);
  setChipState("#v-seller", "seller", p.user_type_recognized ? p.user_type : null);

  setLocMode("coords");
}

function onLangChange() {
  document.title = tr("page_title");      // вкладка — тоже на языке страницы (проверка 10.10.2026)
  relabelDistrictBlank();
  relabelChipGroup("#v-market", tr("market"));
  relabelChipGroup("#v-seller", tr("seller"));
  relabelChipGroup("#v-cond", tr("cond"));
  relabelAxisRows();
  updateSubmitLabel();
  // Результат уже посчитан — перерисовываем теми же данными, чтобы подписи
  // (не только форма) тоже переключились на новый язык, без повторного запроса.
  if (lastResultData) renderResult(lastResultData);
  if (lastError) $("#v-err").textContent = lastError();
}

function init() {
  buildDistrictSelect();
  buildChipGroup("#v-market", MARKET_VALUES, "market");
  buildChipGroup("#v-seller", SELLER_VALUES, "seller");
  buildChipGroup("#v-cond", COND_VALUES, "cond");
  buildLocModeToggle();
  buildAxisSliders();
  // Enter в любом поле — как кнопка «Оценить»
  $("#v-form").onsubmit = (e) => {
    e.preventDefault();
    if ($("#v-submit").disabled) return;
    if (state.locMode === "link") submitFromLink();
    else submit();
  };

  initTheme();
  initProfile();
  const langApi = initLang(T, () => onLangChange());
  tr = langApi.tr;
  onLangChange();   // подписи чипов/осей выставлены выше на RU-заглушках — сразу подгоняем под сохранённый язык
}

init();
