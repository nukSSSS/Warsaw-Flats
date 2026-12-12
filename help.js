/* help.js — «Вопросы и ответы» (06.12.2026): справка для пользователей вместо
 * Notion-гида и страницы «Обучение». Тексты описывают ТЕКУЩЕЕ состояние сайта и
 * бота — при новых функциях дополнять здесь (Notion больше не основной источник).
 * Разделы → вопросы (раскрываются) → ответ: абзацы или список. Поиск фильтрует
 * вопросы по тексту вопроса и ответа и раскрывает найденные. */

import { initTheme, initLang, initProfile } from "./site-ui.js?v=d71407608d5f";

const $ = (s) => document.querySelector(s);
const BOT = '<a href="https://t.me/Flats_Warsaw_Bot" target="_blank" rel="noopener">@Flats_Warsaw_Bot</a>';
const A = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text} ↗</a>`;

const T = {
  ru: {
    pv_header: "Вопросы и ответы", pv_h1: "Вопросы и ответы", theme_t: "Светлая / тёмная тема",
    hl_lead: "Как пользоваться ботом и сайтом, как читать рейтинг и отчёт, как самому проверить район.",
    hl_ph: "Поиск по вопросам", hl_empty: "Ничего не нашлось. Напишите вопрос боту — ответим.",
    sections: [
      ["start", "С чего начать", [
        ["Что такое Warsaw Flats?", [
          "Сервис помогает найти и купить квартиру в Варшаве. Он собирает объявления о продаже, оценивает каждую квартиру, сравнивает цену с реальными сделками и присылает подходящие квартиры в Telegram. На сайте те же квартиры — списком и на карте, и по любой можно открыть подробный отчёт. Всё бесплатно и без регистрации."]],
        ["Как подписаться на новые квартиры?", [
          `Откройте бота ${BOT}, отправьте /start, выберите язык и ответьте на несколько коротких вопросов: минимальный рейтинг, цена, площадь, комнаты, районы, продавец, рынок, состояние, ваш адрес. Что не важно — «Любой». Закончить можно на любом шаге кнопкой «Сохранить и выйти».`,
          "Ещё проще — подобрать фильтры на сайте и нажать «Сохранить поиск»: поиск один на сайте и в боте."]],
        ["Когда приходят квартиры?", [
          "Новые объявления проверяются несколько раз в день, с 8 утра до 10 вечера; ночная проверка приходит без звука. По понедельникам приходят итоги недели: сколько квартир появилось и снято с продажи, как изменились цены, самые большие снижения."]],
      ]],
      ["bot", "Бот и уведомления", [
        ["Что умеет меню бота?", [
          "Всё управление — одним сообщением-меню (кнопка ☰ → «Меню» или /menu):",
          ["Подборка — квартиры, которые подходят вам сейчас", "Сайт — открыть сайт с вашими фильтрами", "Фильтры и Уведомления",
           "Избранное и Скрытые", "Отчёты — последние отчёты и «Отчёт по адресу»",
           "Профиль — вход на сайт, статистика цен по районам, «О проекте», «Конфиденциальность», «Удалить мои данные»", "Polski — переключить язык"]]],
        ["Что приходит в уведомлениях?", [
          ["Новые квартиры по вашим фильтрам: фото, цена, площадь, рейтинг, время в пути до ваших мест, «Важно для меня» и владение в месяц",
           "Изменения цены у подходящих квартир", "Избранное: изменилась цена, сняли с продажи или вернули",
           "Перевыставлены дешевле — с прежней ценой", "Появились снова после долгого перерыва"],
          "Одну квартиру у нескольких агентств бот пришлёт один раз. Если объявление просто перевыставили той же ценой — сообщения не будет, а избранное, заметки и скрытие сохранятся."]],
        ["Как задать вопрос или сообщить об ошибке?", [`Напишите боту ${BOT} обычным сообщением — его прочитает владелец сервиса и ответит.`]],
      ]],
      ["rating", "Рейтинг", [
        ["Как считается рейтинг 0–100?", [
          "Каждая квартира получает пять оценок от 0 до 100, всего по 38 критериям:",
          ["Транспорт — метро, трамвай, автобус, электричка, велодорожки", "Инфраструктура — магазины, детские сады, ясли, школы, больницы, спортзалы",
           "Зелень и тишина — парки от 2 га, скверы, детские и спортивные площадки, лес, шум", "Соседство — крупные дороги, эстакады, мосты, тоннели, шумозащитные экраны, железная дорога и депо, автовокзалы, промзоны и промздания, промотходы, ЛЭП",
           "Квартира и дом — цена за м² против сделок рядом, этаж, год постройки, удобства"],
          "Каждая оценка показывает, лучше скольких квартир в базе эта квартира по своей теме: 70 — лучше 70%. Общий рейтинг — их среднее: четыре оценки места весят по 22,5%, «Квартира и дом» — 10%. Район, бюджет, площадь, комнаты и тип продавца в рейтинг не входят — это ваши фильтры. Расстояния — пешком по улицам, лестница без пандуса или лифта считается втрое дольше; балл меняется с расстоянием плавно, без скачков."]],
        ["Как считаются расстояния?", [
          "Как время пешком по улицам, а не по прямой. Берётся то, до чего быстрее дойти: ближайшая по карте остановка может оказаться дальше пешком."]],
        ["Что рейтинг не учитывает?", ["Ремонт, вид из окна и планировку — их видно только на просмотре."]],
        ["Что значат цвета рейтинга?", ["Зелёный — 65 и выше, оранжевый — от 55 до 64, ниже — серый. Снятые с продажи видны на карте, только если включить слой «Снятые с продажи», — это мелкие серые точки с обводкой."]],
      ]],
      ["report", "Отчёт по квартире", [
        ["Как получить отчёт?", [
          ["На сайте — «Отчёт по квартире» в карточке",
           "В боте — пришлите ссылку на объявление с otodom.pl. Квартиры нет в базе — отчёт всё равно будет через 10–20 секунд, только без истории цены",
           "По адресу, без объявления: в боте «Отчёты» → «Отчёт по адресу», на сайте «Оценить квартиру» → «Открыть отчёт»"],
          "Отчёт можно сохранить в PDF, отправить короткой ссылкой и открыть в Telegram."]],
        ["Что в отчёте?", [
          ["Цена против сделок рядом и в этом доме, похожие объявления, история цены",
           "Полная стоимость: налог 2% у вторички, нотариус, суд, банк, комиссия агентства, место для машины",
           "Первый взнос и платёж в месяц при взносе 10% и 20%",
           "Торг — с какой суммы начать, доводы, сильные и слабые стороны",
           "Правда об объявлении — подтверждаются ли обещания продавца",
           "Плюсы и минусы, окружение, вопросы продавцу и что проверить на просмотре"]]],
        ["Почему комиссия 2% «уточнить»?", [
          "Если в объявлении агентства о комиссии ничего не сказано, считаем обычные 2% и помечаем «уточнить». У хозяина, застройщика и в объявлениях «bez prowizji» комиссии нет."]],
        ["Что считается тихим местом?", ["Шум ниже 55 дБ за сутки (Lden) по официальной шумовой карте города. Карта размечает полосы от 45 дБ; место без разметки — тише 45 дБ. Если данных о шуме нет, ставим «—» и средний балл, а не «тихо»."]],
      ]],
      ["site", "Сайт", [
        ["Как пользоваться списком и картой?", [
          "Слева квартиры, справа карта (на телефоне — вкладки «Список» и «Карта»). Фильтры сохраняются в ссылке, «Поделиться» копирует короткую ссылку без ваших личных данных. Кнопка слоёв на карте показывает шум, трамвай, метро и электрички, строящееся продолжение M2, метро M3 и M4 в планах, воздух и снятые с продажи квартиры. Слой «Доступность» (по личной ссылке из бота) — зоны, куда от вашего адреса доезжаете за 15, 30, 45 и 60 минут; цвета — в легенде на карте."]],
        ["Что такое «Важно для меня»?", [
          "Отметьте, что нужно (сад, лифт, балкон, терраса…) или чего не хотите (два уровня, мансарда). Такие квартиры поднимутся выше или опустятся ниже в списке."]],
        ["Что в карточке квартиры?", [
          ["Цены сделок рядом — по нотариальным актам, а не по объявлениям", "Торг и правда об объявлении", "Рейтинг — общий балл и пять оценок",
           "Моя заметка — видна только вам", "Параметры по группам: цена, квартира, расположение, объявление",
           "Что рядом, копии у других агентств, прежние объявления этой квартиры"]]],
        ["Как сравнить две квартиры?", ["Нажмите «Сравнить» у одной квартиры, затем у второй. Лучшее значение в строке отмечено звёздочкой, одинаковые строки приглушены."]],
      ]],
      ["profile", "Профиль и данные", [
        ["Зачем входить в профиль?", [
          "Вход по личной ссылке из бота (кнопка «Профиль») делает избранное, скрытые, заметки, «Посещённая», «Важно для меня» и «Мои места» одинаковыми на телефоне, компьютере и в боте."]],
        ["Что такое «Мои места»?", [
          "Добавьте работу, школу ребёнка, спортзал — в карточках и уведомлениях появится время в пути от двери до двери: пешком до остановки, метро, трамвай, электричка, автобус. Сколько готовы идти до остановки — 10, 15 или 20 минут — выбирается там же."]],
        ["Я переслал личную ссылку. Что делать?", ["Отправьте боту /profile_reset — старые ссылки перестанут работать. Для друзей пользуйтесь кнопкой «Поделиться»: в её ссылке ваших данных нет."]],
        ["Как удалить свои данные?", [`В боте «Профиль» → «Удалить мои данные». Что хранится и зачем — на странице <a href="privacy.html">«Конфиденциальность»</a>.`]],
      ]],
      ["district", "Как самому проверить район", [
        ["Что могут построить рядом?", [
          `Смотрите планы застройки (MPZP): ${A("https://mapy.geoportal.gov.pl", "Geoportal")} — слой «Plany zagospodarowania przestrzennego», клик по участку даёт его назначение; ${A("https://mapa.um.warszawa.pl", "карта Варшавы")}; ${A("https://architektura.um.warszawa.pl/-/miejscowe-plany-zagospodarowania-przestrzennego", "список планов Варшавы")}. Разрешения на стройку — в реестре ${A("https://wyszukiwarka.gunb.gov.pl", "GUNB")}.`,
          "Обозначения: MW — многоквартирные дома, MN — односемейные, U — услуги (магазины, офисы), MW/U — жильё с услугами."]],
        ["Почему план есть не везде?", [
          "Покрытие планами по районам — от четверти до почти всей площади. Где плана нет, застройку решают разрешениями (WZ), и заранее это не узнать. План говорит, что разрешено, а не что построят: участок может пустовать годами. Общий план Варшавы (plan ogólny) пока не принят."]],
        ["Как проверить интернет в доме?", ["В карточке квартиры, в «Параметрах», есть ссылка «Проверить операторов в доме» — она открывает государственную карту операторов по координатам дома."]],
      ]],
      ["data", "Откуда данные", [
        ["Какие источники используются?", [
          ["Объявления — публичные объявления о продаже со ссылкой на оригинал", "Цены сделок — Rejestr Cen Nieruchomości m.st. Warszawy",
           "Шум — официальная шумовая карта (END): дороги, железная дорога, самолёты, трамвай, промышленность",
           "Воздух — станции GIOŚ и датчики Airly, снимок на текущий момент", "Школы — результаты экзамена E8 ближайшей начальной школы (OKE)",
           "Карта и пешие маршруты — OpenStreetMap; транспорт — расписание ZTM (GTFS)"]]],
      ]],
    ],
  },
  pl: {
    pv_header: "Pytania i odpowiedzi", pv_h1: "Pytania i odpowiedzi", theme_t: "Jasny / ciemny motyw",
    hl_lead: "Jak korzystać z bota i strony, jak czytać ocenę i raport, jak samemu sprawdzić okolicę.",
    hl_ph: "Szukaj w pytaniach", hl_empty: "Nic nie znaleziono. Napisz pytanie do bota — odpowiemy.",
    sections: [
      ["start", "Od czego zacząć", [
        ["Czym jest Warsaw Flats?", [
          "Serwis pomaga znaleźć i kupić mieszkanie w Warszawie. Zbiera ogłoszenia sprzedaży, ocenia każde mieszkanie, porównuje cenę z prawdziwymi transakcjami i wysyła pasujące mieszkania na Telegramie. Na stronie są te same mieszkania — jako lista i na mapie, a dla każdego można otworzyć szczegółowy raport. Wszystko za darmo i bez rejestracji."]],
        ["Jak zapisać się na nowe mieszkania?", [
          `Otwórz bota ${BOT}, wyślij /start, wybierz język i odpowiedz na kilka krótkich pytań: minimalna ocena, cena, powierzchnia, pokoje, dzielnice, sprzedający, rynek, stan, Twój adres. Co nie ma znaczenia — „Dowolny”. Możesz skończyć na dowolnym kroku przyciskiem „Zapisz i wyjdź”.`,
          "Jeszcze prościej — ustaw filtry na stronie i kliknij „Zapisz wyszukiwanie”: wyszukiwanie jest jedno na stronie i w bocie."]],
        ["Kiedy przychodzą mieszkania?", [
          "Nowe ogłoszenia sprawdzamy kilka razy dziennie, od 8 do 22; nocne sprawdzenie przychodzi bez dźwięku. W poniedziałki przychodzi podsumowanie tygodnia: ile mieszkań pojawiło się i zostało zdjętych ze sprzedaży, jak zmieniły się ceny, największe obniżki."]],
      ]],
      ["bot", "Bot i powiadomienia", [
        ["Co potrafi menu bota?", [
          "Całe sterowanie to jedna wiadomość-menu (przycisk ☰ → „Menu” albo /menu):",
          ["Wybór — mieszkania, które pasują teraz", "Strona — otworzyć stronę z Twoimi filtrami", "Filtry i Powiadomienia",
           "Ulubione i Ukryte", "Raporty — ostatnie raporty i „Raport po adresie”",
           "Profil — logowanie na stronie, statystyki cen w dzielnicach, „O projekcie”, „Prywatność”, „Usuń moje dane”", "Русский — zmiana języka"]]],
        ["Co przychodzi w powiadomieniach?", [
          ["Nowe mieszkania według Twoich filtrów: zdjęcie, cena, powierzchnia, ocena, czas dojazdu do Twoich miejsc, „Ważne dla mnie” i utrzymanie miesięcznie",
           "Zmiany ceny pasujących mieszkań", "Ulubione: zmiana ceny, zdjęcie ze sprzedaży albo powrót",
           "Wystawione ponownie taniej — z poprzednią ceną", "Wróciły do sprzedaży po dłuższej przerwie"],
          "Mieszkanie sprzedawane przez kilka biur przyjdzie raz. Jeśli ogłoszenie wystawiono ponownie w tej samej cenie — wiadomości nie będzie, a ulubione, notatki i ukrycie zostaną."]],
        ["Jak zadać pytanie lub zgłosić błąd?", [`Napisz do bota ${BOT} zwykłą wiadomość — przeczyta ją właściciel serwisu i odpowie.`]],
      ]],
      ["rating", "Ocena", [
        ["Jak liczona jest ocena 0–100?", [
          "Każde mieszkanie dostaje pięć ocen od 0 do 100, łącznie według 38 kryteriów:",
          ["Transport — metro, tramwaj, autobus, kolej, ścieżki rowerowe", "Infrastruktura — sklepy, przedszkola, żłobki, szkoły, szpitale, siłownie",
           "Zieleń i cisza — parki od 2 ha, skwery, place zabaw i boiska, las, hałas", "Sąsiedztwo — duże drogi, estakady, mosty, tunele, ekrany akustyczne, kolej i zajezdnie, dworce autobusowe, tereny i budynki przemysłowe, odpady przemysłowe, linie energetyczne",
           "Mieszkanie i budynek — cena za m² na tle transakcji w okolicy, piętro, rok budowy, udogodnienia"],
          "Każda ocena pokazuje, od ilu mieszkań w bazie to mieszkanie jest lepsze w danym obszarze: 70 — lepsze niż 70%. Ocena łączna to ich średnia: cztery oceny lokalizacji ważą po 22,5%, „Mieszkanie i budynek” — 10%. Dzielnica, budżet, powierzchnia, pokoje i typ sprzedającego nie wchodzą do oceny — to Twoje filtry. Odległości — pieszo ulicami, schody bez rampy czy windy liczą się trzy razy dłużej; punkty zmieniają się z odległością płynnie, bez skoków."]],
        ["Jak liczone są odległości?", [
          "Jako czas dojścia pieszo ulicami, a nie w linii prostej. Wybierane jest to, do czego najszybciej dojść: najbliższy na mapie przystanek może być dalej pieszo."]],
        ["Czego ocena nie uwzględnia?", ["Wykończenia, widoku z okna i układu — to widać dopiero podczas oglądania."]],
        ["Co oznaczają kolory oceny?", ["Zielony — 65 i więcej, pomarańczowy — od 55 do 64, niżej — szary. Zdjęte ze sprzedaży widać na mapie tylko po włączeniu warstwy „Zdjęte ze sprzedaży” — to małe szare punkty z obwódką."]],
      ]],
      ["report", "Raport o mieszkaniu", [
        ["Jak dostać raport?", [
          ["Na stronie — „Raport o mieszkaniu” w karcie",
           "W bocie — wyślij link do ogłoszenia z otodom.pl. Mieszkania nie ma w bazie — raport i tak będzie po 10–20 sekundach, tylko bez historii ceny",
           "Po adresie, bez ogłoszenia: w bocie „Raporty” → „Raport po adresie”, na stronie „Wyceń mieszkanie” → „Otwórz raport”"],
          "Raport można zapisać jako PDF, wysłać krótkim linkiem i otworzyć w Telegramie."]],
        ["Co jest w raporcie?", [
          ["Cena a transakcje w okolicy i w tym budynku, podobne ogłoszenia, historia ceny",
           "Pełny koszt: podatek 2% na rynku wtórnym, notariusz, sąd, bank, prowizja biura, miejsce dla samochodu",
           "Wkład własny i rata miesięczna przy wkładzie 10% i 20%",
           "Negocjacje — od jakiej kwoty zacząć, argumenty, mocne i słabe strony",
           "Prawda o ogłoszeniu — czy obietnice sprzedającego się potwierdzają",
           "Plusy i minusy, otoczenie, pytania do sprzedającego i co sprawdzić podczas oglądania"]]],
        ["Dlaczego prowizja 2% „do ustalenia”?", [
          "Jeśli w ogłoszeniu biura nic nie napisano o prowizji, liczymy zwykłe 2% z dopiskiem „do ustalenia”. U właściciela, dewelopera i w ogłoszeniach „bez prowizji” prowizji nie ma."]],
        ["Co uznajemy za ciche miejsce?", ["Hałas poniżej 55 dB w ciągu doby (Lden) według oficjalnej mapy akustycznej miasta. Mapa zaznacza pasma od 45 dB; miejsce bez oznaczenia — ciszej niż 45 dB. Gdy brak danych o hałasie, pokazujemy „—” i średnią ocenę, a nie „cicho”."]],
      ]],
      ["site", "Strona", [
        ["Jak korzystać z listy i mapy?", [
          "Po lewej mieszkania, po prawej mapa (na telefonie — zakładki „Lista” i „Mapa”). Filtry zapisują się w linku, „Udostępnij” kopiuje krótki link bez Twoich danych osobistych. Przycisk warstw pokazuje hałas, tramwaj, metro i kolej, budowaną kontynuację M2, planowane metro M3 i M4, powietrze i mieszkania zdjęte ze sprzedaży. Warstwa „Dojazd” (z osobistego linku z bota) — strefy, do których od Twojego adresu dojedziesz w 15, 30, 45 i 60 minut; kolory — w legendzie na mapie."]],
        ["Czym jest „Ważne dla mnie”?", [
          "Zaznacz, czego potrzebujesz (ogród, winda, balkon, taras…) albo czego nie chcesz (dwa poziomy, poddasze). Takie mieszkania przesuną się wyżej lub niżej na liście."]],
        ["Co jest w karcie mieszkania?", [
          ["Ceny transakcji w pobliżu — według aktów notarialnych, nie ogłoszeń", "Negocjacje i prawda o ogłoszeniu", "Ocena — łączna i pięć cząstkowych",
           "Moja notatka — widoczna tylko dla Ciebie", "Parametry w grupach: cena, mieszkanie, lokalizacja, ogłoszenie",
           "Co w okolicy, kopie w innych biurach, wcześniejsze ogłoszenia tego mieszkania"]]],
        ["Jak porównać dwa mieszkania?", ["Kliknij „Porównaj” przy jednym mieszkaniu, potem przy drugim. Lepsza wartość w wierszu ma gwiazdkę, jednakowe wiersze są wyszarzone."]],
      ]],
      ["profile", "Profil i dane", [
        ["Po co logować się do profilu?", [
          "Logowanie osobistym linkiem z bota (przycisk „Profil”) sprawia, że ulubione, ukryte, notatki, „Odwiedzone”, „Ważne dla mnie” i „Moje miejsca” są takie same na telefonie, komputerze i w bocie."]],
        ["Czym są „Moje miejsca”?", [
          "Dodaj pracę, szkołę dziecka, siłownię — w kartach i powiadomieniach pojawi się czas dojazdu od drzwi do drzwi: pieszo do przystanku, metro, tramwaj, kolej, autobus. Ile chcesz iść do przystanku — 10, 15 czy 20 minut — ustawisz w tym samym miejscu."]],
        ["Przesłałem osobisty link. Co robić?", ["Wyślij do bota /profile_reset — stare linki przestaną działać. Znajomym wysyłaj link z przycisku „Udostępnij”: nie ma w nim Twoich danych."]],
        ["Jak usunąć swoje dane?", [`W bocie „Profil” → „Usuń moje dane”. Co przechowujemy i po co — na stronie <a href="privacy.html">„Prywatność”</a>.`]],
      ]],
      ["district", "Jak samemu sprawdzić okolicę", [
        ["Co mogą zbudować obok?", [
          `Sprawdź plany zagospodarowania (MPZP): ${A("https://mapy.geoportal.gov.pl", "Geoportal")} — warstwa „Plany zagospodarowania przestrzennego”, kliknięcie działki pokazuje przeznaczenie; ${A("https://mapa.um.warszawa.pl", "mapa Warszawy")}; ${A("https://architektura.um.warszawa.pl/-/miejscowe-plany-zagospodarowania-przestrzennego", "lista planów Warszawy")}. Pozwolenia na budowę — w rejestrze ${A("https://wyszukiwarka.gunb.gov.pl", "GUNB")}.`,
          "Oznaczenia: MW — zabudowa wielorodzinna, MN — jednorodzinna, U — usługi (sklepy, biura), MW/U — mieszkania z usługami."]],
        ["Dlaczego plan nie wszędzie jest?", [
          "Pokrycie planami w dzielnicach — od jednej czwartej do prawie całej powierzchni. Gdzie planu nie ma, o zabudowie decydują warunki zabudowy (WZ) i nie da się tego przewidzieć. Plan mówi, co wolno, a nie co powstanie: działka może stać pusta latami. Plan ogólny Warszawy nie jest jeszcze przyjęty."]],
        ["Jak sprawdzić internet w budynku?", ["W karcie mieszkania, w „Parametrach”, jest link „Sprawdź operatorów w budynku” — otwiera państwową mapę operatorów według współrzędnych budynku."]],
      ]],
      ["data", "Skąd dane", [
        ["Z jakich źródeł korzystamy?", [
          ["Ogłoszenia — publiczne ogłoszenia sprzedaży z linkiem do oryginału", "Ceny transakcji — Rejestr Cen Nieruchomości m.st. Warszawy",
           "Hałas — oficjalna mapa akustyczna (END): drogi, kolej, samoloty, tramwaj, przemysł",
           "Powietrze — stacje GIOŚ i czujniki Airly, stan na teraz", "Szkoły — wyniki egzaminu E8 najbliższej szkoły podstawowej (OKE)",
           "Mapa i trasy piesze — OpenStreetMap; komunikacja — rozkład ZTM (GTFS)"]]],
      ]],
    ],
  },
};

const para = (x) => Array.isArray(x) ? `<ul>${x.map((li) => `<li>${li}</li>`).join("")}</ul>` : `<p>${x}</p>`;
const plain = (s) => s.replace(/<[^>]+>/g, " ").toLowerCase();

function render(tr, lang) {
  const secs = T[lang].sections;
  $("#hl-toc").innerHTML = secs.map(([id, h]) => `<a href="#hl-${id}">${h}</a>`).join("");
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
