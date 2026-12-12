/* list-apartment.js — форма заявки «разместить объявление» → POST
 * 6.valuate/api.py::/submit-listing. Автономная страница, тот же дух, что
 * valuate.js: без общего state с app.js, но переиспользует общий site-ui.js
 * для темы/языка/профиля (решение юзера 2026-09-23).
 *
 * Заявка НЕ хранится в БД (осознанное решение MVP, см. докстринг api.py) —
 * уходит одним сообщением в Telegram админу для ручной обработки. Честная
 * форма — риск злоупотребления ниже, чем у автозаполнения по ссылке
 * (valuate.js), но бэкенд всё равно проверяет honeypot (_hp) и дневной
 * лимит по IP — эта страница со своей стороны просто держит _hp реально
 * пустым для людей (см. CSS в list-apartment.html) и ничего с ним не делает
 * до отправки, кроме как включает его значение в payload как есть.
 */

import { initTheme, initLang, initProfile, srvMsg } from "./site-ui.js?v=d71407608d5f";
// Адрес бэкенда: localhost в исходниках, живой адрес туннеля в опубликованной
// копии — см. api-base.js.
import { API_BASE } from "./api-base.js?v=d71407608d5f";

const $ = (s) => document.querySelector(s);

const T = {
  ru: {
    page_title: "Warsaw Flats — продать квартиру",
    la_header_label: "Разместить объявление",
    theme_t: "Светлая / тёмная тема",
    hero_h1: "Продать квартиру",
    hero_p: "Заполните форму — заявку получит владелец сервиса и свяжется с вами. Объявление на сайте автоматически не публикуется.",
    next_t: "Что дальше", next_1: "Свяжемся с вами по указанному контакту.", next_2: "А пока посмотрите, сколько стоит ваша квартира по реальным сделкам рядом, — бесплатный отчёт:", next_btn: "Оценить квартиру",
    floor_label: "Этаж", year_label: "Год постройки",
    apt_title: "Квартира",
    address_label: "Адрес квартиры", address_ph: "например, ul. Puławska 10",
    params_title: "Параметры — не обязательно",
    price_label: "Цена, zł", rooms_label: "Комнаты", area_label: "Площадь, м²", hp_label: "Оставьте это поле пустым",
    desc_label: "Описание",
    desc_ph: "Кратко: состояние, условия продажи, что важно знать",
    contacts_title: "Контакты",
    name_label: "Как к вам обращаться", name_ph: "Имя",
    phone_label: "Телефон", email_label: "Email",
    contact_hint: "Нужен хотя бы один способ связи — телефон, Telegram или email.",
    consent: 'Отправляя заявку, вы соглашаетесь, что владелец сервиса получит ваши контакты в Telegram и свяжется с вами. Заявка не сохраняется в базе. <a href="privacy.html">Конфиденциальность</a>',
    submit_btn: "Отправить заявку", submit_busy: "Отправляю…",
    back_link: "← Ко всем квартирам в базе",
    err_name: "Укажите, как к вам обращаться.",
    err_contact: "Укажите хотя бы один способ связи: телефон, Telegram или email.",
    err_address: "Укажите адрес квартиры.", err_email: "Проверьте email.",
    err_range: { price: "Цена должна быть больше нуля.", rooms: "Комнаты: от 1 до 20.", area_m2: "Площадь: от 5 до 1000 м².",
                 floor: "Этаж: от −2 до 100.", build_year: "Год постройки: от 1800 до 2030." },
    err_generic: (status) => `Не удалось отправить заявку (${status}). Попробуйте ещё раз.`,
    err_network: () => "Сервер сейчас недоступен — попробуйте ещё раз через несколько минут.",
    ok_sent: "Заявка отправлена, мы свяжемся с вами.",
  },
  pl: {
    page_title: "Warsaw Flats — sprzedaj mieszkanie",
    la_header_label: "Dodaj ogłoszenie",
    theme_t: "Jasny / ciemny motyw",
    hero_h1: "Sprzedaj mieszkanie",
    hero_p: "Wypełnij formularz — zgłoszenie otrzyma właściciel serwisu i skontaktuje się z Tobą. Ogłoszenie nie jest publikowane na stronie automatycznie.",
    next_t: "Co dalej", next_1: "Skontaktujemy się z Tobą podanym sposobem.", next_2: "W międzyczasie sprawdź, ile jest warte Twoje mieszkanie według prawdziwych transakcji w okolicy — bezpłatny raport:", next_btn: "Wyceń mieszkanie",
    floor_label: "Piętro", year_label: "Rok budowy",
    apt_title: "Mieszkanie",
    address_label: "Adres mieszkania", address_ph: "np. ul. Puławska 10",
    params_title: "Parametry — opcjonalnie",
    price_label: "Cena, zł", rooms_label: "Pokoje", area_label: "Powierzchnia, m²", hp_label: "Zostaw to pole puste",
    desc_label: "Opis",
    desc_ph: "Krótko: stan, warunki sprzedaży, co warto wiedzieć",
    contacts_title: "Kontakt",
    name_label: "Jak się do Ciebie zwracać", name_ph: "Imię",
    phone_label: "Telefon", email_label: "Email",
    contact_hint: "Potrzebny jest przynajmniej jeden sposób kontaktu — telefon, Telegram lub email.",
    consent: 'Wysyłając zgłoszenie, zgadzasz się, że właściciel serwisu otrzyma Twoje dane kontaktowe na Telegramie i skontaktuje się z Tobą. Zgłoszenie nie jest zapisywane w bazie. <a href="privacy.html">Prywatność</a>',
    submit_btn: "Wyślij zgłoszenie", submit_busy: "Wysyłam…",
    back_link: "← Do wszystkich mieszkań w bazie",
    err_name: "Podaj, jak się do Ciebie zwracać.",
    err_contact: "Podaj przynajmniej jeden sposób kontaktu: telefon, Telegram lub email.",
    err_address: "Podaj adres mieszkania.", err_email: "Sprawdź adres e-mail.",
    err_range: { price: "Cena musi być większa od zera.", rooms: "Pokoje: od 1 do 20.", area_m2: "Powierzchnia: od 5 do 1000 m².",
                 floor: "Piętro: od −2 do 100.", build_year: "Rok budowy: od 1800 do 2030." },
    err_generic: (status) => `Nie udało się wysłać zgłoszenia (${status}). Spróbuj ponownie.`,
    err_network: () => "Serwer jest teraz niedostępny — spróbuj ponownie za kilka minut.",
    ok_sent: "Zgłoszenie wysłane, skontaktujemy się z Tobą.",
  },
};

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

// Диапазоны — как _RANGES в 6.valuate/api.py (06.12.2026: раньше сервер отвечал
// «area_m2=3.0 вне разумного диапазона»); ошибка подсвечивает поле и ставит в него фокус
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
