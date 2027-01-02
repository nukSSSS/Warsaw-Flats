/* Поиск квартир: параметры адресной строки → фильтр → подходит ли квартира.
 *
 * Тот же поиск проверяет бот для уведомлений: 0.common/bot_filters.py (from_query — те же
 * имена полей и единицы) и 4.bot/notifier.py::_passes. Правила обязаны совпадать — это
 * сверяет tests/5.web/test_search_parity.py на одних и тех же квартирах и поисках.
 *
 * Правило для всех полей: активный фильтр не пропускает квартиру без значения этого поля
 * (фильтруешь по году — квартиры без года скрываются). 0 — тоже граница.
 */

// параметр адреса → [поле фильтра, множитель адрес→фильтр] (цена в адресе — в тысячах)
// Имена — контракт со ссылками бота: менять нельзя.
export const NUM_PARAMS = [
  ["price_min", "price_min", 1000], ["price", "price_max", 1000],
  ["area", "area_min", 1], ["area_max", "area_max", 1],
  ["score", "score", 1], ["score_max", "score_max", 1],
  ["year", "year_min", 1], ["year_max", "year_max", 1],
  ["commute", "commute_max", 1],
];
// параметр адреса → поле фильтра (список через запятую)
export const SET_PARAMS = [
  ["rooms", "rooms"], ["mt", "market_type"], ["ut", "user_type"], ["cs", "construction_status"],
  ["district", "district"], ["sub", "subdistrict"],
];

/** URLSearchParams поиска → фильтр {price_max: 900000, rooms: ["3", "5"], axes_min: {"0": 40}, …}.
 *  Пустые и нечисловые значения пропускаются. */
export function searchFromParams(q) {
  const f = {};
  for (const [key, field, mult] of NUM_PARAMS) {
    const raw = (q.get(key) ?? "").trim();
    if (raw === "" || !Number.isFinite(+raw)) continue;
    f[field] = +raw * mult;
  }
  for (const [key, field] of SET_PARAMS) {
    const vals = (q.get(key) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (vals.length) f[field] = vals;
  }
  for (const [key, raw] of q) {
    const m = /^ax(\d+)$/.exec(key);
    if (m && raw.trim() !== "" && Number.isFinite(+raw)) (f.axes_min ||= {})[m[1]] = +raw;
  }
  return f;
}

const ge = (v, lo) => lo == null || (v != null && v >= lo);
const le = (v, hi) => hi == null || (v != null && v <= hi);
// рейтинг сравниваем показанным числом: 74,9 на экране — «75» (B-1704); у бота — notifier._passes
const shown = (s) => (s == null ? null : Math.round(s));
const lower = (s) => String(s).toLowerCase();

/** Квартира a (поля выгрузки apartments.json: p, a, sc, r, by, mt, ut, cs, d, sd, ax) подходит
 *  под фильтр f. commuteOf(a) → минуты до первого из «Моих мест» или null; без функции
 *  (времени в пути нет) фильтр commute_max не действует — как в боте без адреса. */
export function matchesSearch(a, f, commuteOf = null) {
  // цена — из объявления, без паркинга и кладовки (решение юзера 15.12.2026), как у бота
  const p = a.p;
  if (!(ge(p, f.price_min) && le(p, f.price_max) && ge(a.a, f.area_min) && le(a.a, f.area_max)
    && ge(shown(a.sc), f.score) && le(shown(a.sc), f.score_max) && ge(a.by, f.year_min) && le(a.by, f.year_max))) return false;
  if (f.commute_max != null && commuteOf) {
    const t = commuteOf(a);
    if (t == null || t > f.commute_max) return false;
  }
  if (f.rooms?.length && !(a.r != null && f.rooms.some((v) => (v === "5" ? a.r >= 5 : a.r === +v)))) return false;
  for (const [i, lo] of Object.entries(f.axes_min || {})) {
    if (!ge(a.ax?.[+i], lo)) return false;
  }
  if (f.market_type?.length && !f.market_type.includes(a.mt)) return false;
  if (f.user_type?.length && !f.user_type.includes(a.ut)) return false;
  // состояние не указано — проходит, с пометкой (как ad_facts.condition_ok у бота)
  if (f.construction_status?.length && a.cs && !f.construction_status.includes(a.cs)) return false;
  if (f.district?.length || f.subdistrict?.length) {
    const whole = a.d != null && (f.district || []).some((d) => lower(d) === lower(a.d));
    const part = a.d != null && a.sd != null
      && (f.subdistrict || []).some((k) => lower(k) === lower(`${a.d}:${a.sd}`));
    if (!whole && !part) return false;
  }
  return true;
}
