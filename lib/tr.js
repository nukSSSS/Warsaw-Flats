/* tr(ключ) для страниц сайта: тексты — из общего словаря (0.common/texts.json → lib/texts.js),
 * здесь только логика подписей — какие значения подставить и какой вариант текста выбрать.
 *
 *   tr(k)          — строка, список или словарь из словаря; у шаблона с "args" — функция:
 *                    tr("flt_show")(n) подставляет позиционные значения под имена args;
 *   ARGS[k](…)     — для текстов с выбором: возвращает {значения}, [другой ключ, {значения}]
 *                    или готовую строку.
 */
import { TEXTS } from "./texts.js?v=d2e1f3f8f1b0";
import { fmt, raw } from "./i18n.js?v=d2e1f3f8f1b0";
import { QUIET_DB, noiseBand } from "./format.js?v=d2e1f3f8f1b0";

const ARGS = {
  // пешком — когда минуты есть; расстояние — в скобках после минут или само по себе
  tru_near: (l, w, d, n) => ({ l, n, w, d, hw: w != null, dw: d != null && w != null, dn: d != null && w == null }),
  tru_quiet: (db, src) => (db ? ["tru_quiet", { band: noiseBand(db), src }] : ["tru_quiet_0", {}]),
  rcn_growth: (y, p) => ({ y, p: Math.abs(p), up: p > 0, down: p < 0 }),
  rp_comps: (p) => (p == null ? "" : Math.abs(p) < 1 ? ["rp_comps_same", {}]
    : p > 0 ? ["rp_comps_more", { p }] : ["rp_comps_less", { p: -p }]),
  rp_sc_sum: (b, w) => ({ b: b.toLowerCase(), w: w.toLowerCase() }),
  rp_a_noise: (v, s) => ({ band: noiseBand(v), s }),
  rp_noise_v: (v, s) => ({ v: noiseBand(v), s }),
  rp_m_noise: (v, s) => ({ band: noiseBand(v), s }),
  rp_p_quiet: (v) => (v ? ["rp_p_quiet", { band: noiseBand(v) }] : ["rp_p_quiet_0", {}]),
  rp_q_cz: (v) => (v ? ["rp_q_cz", { v }] : ["rp_q_cz_0", {}]),
  // «Оценить» (valuate.js)
  val_noise_val: (v) => (v ? [v >= QUIET_DB ? "val_noise_val_loud" : "val_noise_val_quiet", { v: noiseBand(v) }] : ["val_noise_val_low", {}]),
  val_deal_val: (p, n, w) => (Math.abs(p) < 1 ? ["val_deal_val_same", { n, w }]
    : [p > 0 ? "val_deal_val_more" : "val_deal_val_less", { p: Math.round(Math.abs(p)), n, w }]),
  val_gaps_val: (n) => (n === 0 ? ["val_gaps_val_0", {}] : { n }),
};

function render(lang, key, vars) {
  const v = raw(lang, key);
  if (Array.isArray(v)) return v.map((s) => fmt(s, lang, vars));
  return typeof v === "string" ? fmt(v, lang, vars) : v;
}

/** Словарь страницы {ru: {…}, pl: {…}} — ключи общего словаря с приставкой prefix (без неё):
 *  строки, списки и словари как есть, шаблоны — функциями. Страницы с initLang(T, …) работают с
 *  ним как со своим прежним словарём. */
export function pageDict(prefix) {
  const keys = [...new Set([...Object.keys(TEXTS), ...Object.keys(ARGS)])].filter((k) => k.startsWith(prefix));
  const out = {};
  for (const lang of ["ru", "pl"]) {
    const tr = makeTr(() => lang);
    out[lang] = Object.fromEntries(keys.map((k) => [k.slice(prefix.length), tr(k)]));
  }
  return out;
}

/** tr для языка, который возвращает lang() (меняется без перезагрузки — переключатель языка). */
export function makeTr(lang) {
  return (k) => {
    const ad = ARGS[k];
    if (ad) {
      return (...a) => {
        const r = ad(...a);
        if (typeof r === "string") return r;
        const [key, vars] = Array.isArray(r) ? r : [k, r];
        return render(lang(), key, vars);
      };
    }
    const names = TEXTS[k]?.args;
    if (names) return (...a) => render(lang(), k, Object.fromEntries(names.map((n, i) => [n, a[i]])));
    return raw(lang(), k);
  };
}
