/* Повторы квартиры (a.dp) по продавцам — чистые функции для «Правды об объявлении» в карточке и
 * отчёте. dp: [url, цена, тип продавца, агентство, …]. Тесты — tests/5.web/js/copies.test.js. */

/** {others: [[продавец, [цены]], …], own: [цены]} — own: тот же продавец выставил её ещё раз.
 *  Продавец — агентство по названию; собственник без названия у той же квартиры один и тот же.
 *  Агентство без названия — неизвестно чьё, считаем другим. label(тип) — подпись без названия. */
export function copiesBySeller(a, label) {
  const own = [], others = new Map();
  for (const [, price, ut, ag] of a.dp || []) {
    if (ag ? ag === a.ag : ut === "private" && a.ut === "private" && !a.ag) { own.push(price); continue; }
    const name = ag || label(ut) || "?";
    others.set(name, [...(others.get(name) || []), price]);
  }
  const uniq = (ps) => [...new Set(ps.filter((p) => p != null))].sort((x, y) => x - y);
  return { others: [...others].map(([n, ps]) => [n, uniq(ps)]), own: uniq(own), ownN: own.length };
}
