// report-example.html — лендинг «зачем»: отчёт по квартире на обезличенном примере.
// Тема и язык — общий site-ui.js, как на остальных страницах.

import { initTheme, initLang, initProfile } from "./site-ui.js?v=150c1c340e12";
import { pageDict } from "./lib/tr.js?v=150c1c340e12";

const T = pageDict("rex_");   // тексты — 0.common/texts.json, ключи rex_…

initTheme();
initProfile();      // меню профиля — как на остальных страницах
initLang(T);
