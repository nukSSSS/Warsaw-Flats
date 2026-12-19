/* list-apartment.js — форма заявки «разместить объявление» → POST
 * 6.valuate/api.py::/submit-listing. Своя форма, тема/язык/профиль — site-ui.js. Заявка не
 * хранится в базе — уходит одним сообщением админу. Бэкенд проверяет honeypot (_hp) и дневной
 * лимит по IP; страница держит _hp пустым для людей (CSS в list-apartment.html) и отправляет
 * его как есть. */

import { initTheme, initLang, initProfile, srvMsg } from "./site-ui.js?v=150c1c340e12";
import { pageDict } from "./lib/tr.js?v=150c1c340e12";
// Адрес бэкенда: localhost в исходниках, живой адрес туннеля в опубликованной
// копии — см. api-base.js.
import { API_BASE } from "./api-base.js?v=150c1c340e12";

const $ = (s) => document.querySelector(s);

const T = pageDict("la_");   // тексты — 0.common/texts.json, ключи la_…

let tr = (k) => T.ru[k] ?? k;   // заменится реальным tr() из initLang() ниже

// Только продажа: «Сдать» убрано 06.12.2026
const state = { listingType: "sell" };

function strOrEmpty(id) {
  return $(id).value.trim();
}

function numOrNull(id) {
  const v = $(id).value;
  return v === "" ? null : Number(v);
}

function buildPayload() {
  return {
    contact_name: strOrEmpty("#la-name"),
    contact_phone: strOrEmpty("#la-phone"),
    contact_telegram: strOrEmpty("#la-telegram"),
    contact_email: strOrEmpty("#la-email"),
    listing_type: state.listingType,
    address: strOrEmpty("#la-address"),
    price: numOrNull("#la-price"),
    rooms: numOrNull("#la-rooms"),
    area_m2: numOrNull("#la-area"),
    floor: numOrNull("#la-floor"),
    build_year: numOrNull("#la-year"),
    description: strOrEmpty("#la-description"),
    // Honeypot: реальный человек это поле не видит и не заполняет (см. CSS).
    // Значение просто прокидывается на бэкенд — решение (тихий псевдо-успех
    // без отправки в Telegram) принимает 6.valuate/api.py.
    _hp: strOrEmpty("#la-hp"),
  };
}

// Диапазоны — как _RANGES в 6.valuate/api.py; ошибка подсвечивает поле и ставит в него фокус
const LIMITS = [["price", "#la-price", 0.01, 1e8], ["rooms", "#la-rooms", 1, 20], ["area_m2", "#la-area", 5, 1000],
                ["floor", "#la-floor", -2, 100], ["build_year", "#la-year", 1800, 2030]];
function validateFront(p) {
  if (!p.address) return ["#la-address", tr("err_address")];
  for (const [k, sel, lo, hi] of LIMITS) {
    const v = p[k];
    if (v != null && !(Number.isFinite(v) && v >= lo && v <= hi)) return [sel, tr("err_range")[k]];
  }
  if (!p.contact_name) return ["#la-name", tr("err_name")];
  if (!p.contact_phone && !p.contact_telegram && !p.contact_email) return ["#la-phone", tr("err_contact")];
  if (p.contact_email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.contact_email)) return ["#la-email", tr("err_email")];
  return null;
}

function showMsg(text, kind) {
  const el = $("#la-msg");
  el.hidden = false;
  el.textContent = text;
  el.className = "la-msg " + kind;
}

function clearForm() {
  const form = $("#la-form");
  form.reset();
}

async function submit(ev) {
  ev.preventDefault();
  const msg = $("#la-msg");
  msg.hidden = true;

  const payload = buildPayload();
  document.querySelectorAll("#la-form [aria-invalid]").forEach((el) => el.removeAttribute("aria-invalid"));
  const frontError = validateFront(payload);
  if (frontError) {
    const field = $(frontError[0]);
    field.setAttribute("aria-invalid", "true");
    field.focus();
    field.scrollIntoView({ block: "center", behavior: "smooth" });
    return showMsg(frontError[1], "err");
  }

  const btn = $("#la-submit");
  btn.disabled = true;
  const prevLabel = btn.textContent;
  btn.textContent = tr("submit_busy");
  try {
    const resp = await fetch(`${API_BASE}/submit-listing`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await resp.json().catch(() => null);
    if (!resp.ok || !data || !data.ok) {
      showMsg(srvMsg(data && data.error, tr("err_generic")(resp.status)), "err");
      return;
    }
    showMsg(tr("ok_sent"), "ok");
    clearForm();
  } catch (e) {
    showMsg(tr("err_network")(API_BASE), "err");
  } finally {
    btn.disabled = false;
    btn.textContent = prevLabel;
  }
}

function init() {
  $("#la-form").addEventListener("submit", submit);

  initTheme();
  initProfile();
  // текст согласия со ссылкой — innerHTML (data-i18n ставит только textContent)
  const langApi = initLang(T, (_l, tr_) => { $("#la-consent").innerHTML = tr_("consent"); });
  tr = langApi.tr;
}

init();
