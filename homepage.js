// homepage.html — главная (редизайн 03.12.2026): тёмный первый экран с проверкой
// квартиры по ссылке Otodom или адресу, «чего не покажет портал», три шага,
// сравнение. Тема/язык/профиль — общий site-ui.js. Внешний модуль, не инлайн:
// CSP страницы (script-src 'self') инлайн-скрипт не пустит.

import { initTheme, initLang, initProfile, srvMsg } from "./site-ui.js?v=202612061848";
import { API_BASE } from "./api-base.js?v=202612061848";

const T = {
  ru: {
    theme_t: "Светлая / тёмная тема",
    eyebrow: "● Бесплатно · без регистрации · Варшава",
    hero_h1: "Узнайте правду о квартире до звонка продавцу",
    hero_p: "Проверяем каждое объявление по открытым данным: цены реальных сделок рядом, шум, метро, "
      + "копии у других агентств и обещания, которые не подтверждаются.",
    check_ph: "Ссылка на Otodom или адрес в Варшаве", check_btn: "Проверить",
    hint_or: "или", hint_all: (n) => `смотрите все ${n} квартир на карте →`, hint_all0: "смотреть все квартиры на карте →",
    busy: "Собираем отчёт — до минуты…", empty: "Вставьте ссылку на объявление Otodom или адрес квартиры",
    err: "Не получилось сделать отчёт. Попробуйте ещё раз или откройте базу квартир.",
    stat_count: "квартир в базе", stat_free: "без регистрации и оплаты", stat_criteria: "критериев в рейтинге", m0_h: "База квартир", m0_p: "Все квартиры в продаже с рейтингом — на карте и списком, с фильтрами и уведомлениями в Telegram.", m0_a: "Открыть базу →",
    f_h2: "Чего не покажет портал",
    f_sub: "Объявление пишет продавец. Мы сверяем его с картами города, реестром сделок и историей самого объявления.",
    f1_h: "Правда об объявлении", f1_p: "«Blisko metra», «cicha okolica» — проверяем каждое обещание по карте и шумовой карте.",
    f1_ex: "✗ «Blisko metra» — пешком 31 мин",
    f2_h: "Цена против сделок", f2_p: "Сравниваем с реальными продажами в доме и вокруг, а не только с другими объявлениями.",
    f2_ex: "▼ 12% дешевле сделок рядом",
    f3_h: "Копии и перевыставления", f3_p: "Та же квартира у нескольких агентств по разной цене и «новое» объявление, которое висит полгода.",
    f3_ex: "в продаже 184 дня, а не 12",
    s_h2: "Как это работает", s_sub: "Три шага — и вы приходите на просмотр с цифрами.",
    s1_h: "Найдите квартиру", s1_p: "В нашей базе с рейтингом или вставьте ссылку с Otodom.", s1_a: "Открыть базу →",
    s2_h: "Прочитайте отчёт", s2_p: "Полная стоимость, ежемесячный платёж, плюсы и минусы, что не так в объявлении.", s2_a: "Пример отчёта →",
    s3_h: "Торгуйтесь", s3_p: "С какой суммы начать и какие доводы назвать продавцу.",
    c_h2: "Сравните", c_sub: "Что вы узнаете здесь бесплатно.", c_portal: "Портал объявлений", c_map: "Карта локации",
    c_r1: "Цены реальных сделок рядом", c_r2: "Проверка обещаний продавца", c_r3: "Копии у других агентств",
    c_r4: "Шум, метро, зелень", c_r5: "Полная стоимость и торг", c_paid: "платно", c_part: "частично",
    m1_h: "Оценить свою квартиру", m1_p: "Рейтинг по тем же 45 критериям со своими весами — по ссылке или по параметрам.", m1_a: "Оценить →",
    m2_h: "Продаёте квартиру?", m2_p: "Оставьте заявку — свяжемся вручную по указанному контакту.", m2_a: "Оставить заявку →",
    foot_p: "Честный анализ квартир в Варшаве по открытым данным. Бесплатно, без регистрации.",
    foot_svc: "Сервис", foot_contact: "Связь", contacts_bot: "Telegram-бот", contacts_chat: "Чат пользователей",
  },
  pl: {
    theme_t: "Jasny / ciemny motyw",
    eyebrow: "● Bezpłatnie · bez rejestracji · Warszawa",
    hero_h1: "Poznaj prawdę o mieszkaniu, zanim zadzwonisz do sprzedającego",
    hero_p: "Sprawdzamy każde ogłoszenie na podstawie otwartych danych: ceny prawdziwych transakcji w okolicy, hałas, metro, "
      + "kopie u innych agencji i obietnice, które się nie potwierdzają.",
    check_ph: "Link do Otodom albo adres w Warszawie", check_btn: "Sprawdź",
    hint_or: "albo", hint_all: (n) => `zobacz wszystkie ${n} mieszkań na mapie →`, hint_all0: "zobacz wszystkie mieszkania na mapie →",
    busy: "Przygotowujemy raport — do minuty…", empty: "Wklej link do ogłoszenia Otodom albo adres mieszkania",
    err: "Nie udało się przygotować raportu. Spróbuj ponownie albo otwórz bazę mieszkań.",
    stat_count: "mieszkań w bazie", stat_free: "bez rejestracji i opłat", stat_criteria: "kryteriów w rankingu", m0_h: "Baza mieszkań", m0_p: "Wszystkie mieszkania na sprzedaż z oceną — na mapie i w liście, z filtrami i powiadomieniami w Telegramie.", m0_a: "Otwórz bazę →",
    f_h2: "Czego nie pokaże portal",
    f_sub: "Ogłoszenie pisze sprzedający. Porównujemy je z mapami miasta, rejestrem transakcji i historią samego ogłoszenia.",
    f1_h: "Prawda o ogłoszeniu", f1_p: "„Blisko metra”, „cicha okolica” — sprawdzamy każdą obietnicę na mapie i mapie hałasu.",
    f1_ex: "✗ „Blisko metra” — pieszo 31 min",
    f2_h: "Cena a transakcje", f2_p: "Porównujemy z prawdziwymi sprzedażami w budynku i okolicy, nie tylko z innymi ogłoszeniami.",
    f2_ex: "▼ 12% taniej niż transakcje w okolicy",
    f3_h: "Kopie i ponowne wystawienia", f3_p: "To samo mieszkanie u kilku agencji w różnych cenach i „nowe” ogłoszenie, które wisi pół roku.",
    f3_ex: "w sprzedaży 184 dni, a nie 12",
    s_h2: "Jak to działa", s_sub: "Trzy kroki — i przychodzisz na oglądanie z liczbami.",
    s1_h: "Znajdź mieszkanie", s1_p: "W naszej bazie z rankingiem albo wklej link z Otodom.", s1_a: "Otwórz bazę →",
    s2_h: "Przeczytaj raport", s2_p: "Pełny koszt, miesięczna rata, plusy i minusy, co jest nie tak w ogłoszeniu.", s2_a: "Przykładowy raport →",
    s3_h: "Negocjuj", s3_p: "Od jakiej kwoty zacząć i jakie argumenty podać sprzedającemu.",
    c_h2: "Porównaj", c_sub: "Czego dowiesz się tu za darmo.", c_portal: "Portal ogłoszeń", c_map: "Mapa lokalizacji",
    c_r1: "Ceny prawdziwych transakcji w okolicy", c_r2: "Sprawdzenie obietnic sprzedającego", c_r3: "Kopie u innych agencji",
    c_r4: "Hałas, metro, zieleń", c_r5: "Pełny koszt i negocjacje", c_paid: "płatnie", c_part: "częściowo",
    m1_h: "Wyceń swoje mieszkanie", m1_p: "Ranking według tych samych 45 kryteriów z własnymi wagami — z linku albo parametrów.", m1_a: "Wyceń →",
    m2_h: "Sprzedajesz mieszkanie?", m2_p: "Zostaw zgłoszenie — skontaktujemy się ręcznie podanym kontaktem.", m2_a: "Zostaw zgłoszenie →",
    foot_p: "Uczciwa analiza mieszkań w Warszawie na podstawie otwartych danych. Bezpłatnie, bez rejestracji.",
    foot_svc: "Serwis", foot_contact: "Kontakt", contacts_bot: "Bot w Telegramie", contacts_chat: "Czat użytkowników",
  },
};

const lang = () => (document.documentElement.lang === "pl" ? "pl" : "ru");
const tr = (k) => T[lang()][k];
// Число квартир на главной не показываем (макет 06.12: «хвастаться особо нечем»)
const paintAll = () => {
  const a = document.getElementById("hp-all");
  if (a) a.textContent = tr("hint_all0");
  // снимок карточки на языке страницы (06.12: на польской стояла русская картинка)
  const ph = document.getElementById("hp-phone");
  if (ph) ph.src = `img/home-phone-${lang()}.jpg`;
};

initTheme();
initProfile();
initLang(T, paintAll);
paintAll();


/* Проверка: ссылка → отчёт по объявлению (есть в базе — обычный отчёт, нет — вне базы),
 * иначе — отчёт по адресу. Тот же POST /report/ext, что у кнопки на valuate.html. */
const form = document.getElementById("hp-check");
const hint = document.getElementById("hp-hint");
const hintHtml = hint.innerHTML;
const say = (text, err) => { hint.textContent = text; hint.classList.toggle("err", !!err); };
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = document.getElementById("hp-q").value.trim();
  const btn = document.getElementById("hp-go");
  if (!q) { say(tr("empty"), true); document.getElementById("hp-q").focus(); return; }
  const isUrl = /^https?:\/\/|otodom\.pl/i.test(q);
  const body = isUrl ? { otodom_url: /^https?:/i.test(q) ? q : "https://" + q } : { address: q };
  btn.disabled = true;
  say(tr("busy"));
  try {
    const r = await fetch(`${API_BASE}/report/ext`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));   // туннель при сбое отдаёт HTML
    if (j.base_id) { location.href = `app.html?report=${encodeURIComponent(j.base_id)}&lang=${lang()}`; return; }
    if (!r.ok || !j.code) throw new Error(j.error || "");
    location.href = `app.html?report=x${j.code}&lang=${lang()}`;
  } catch (err) {
    say(srvMsg(err.message, tr("err")), true);
    btn.disabled = false;
  }
});
document.getElementById("hp-q").addEventListener("input", () => {
  if (hint.classList.contains("err")) { hint.innerHTML = hintHtml; hint.classList.remove("err"); paintAll(); }
});
