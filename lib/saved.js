/* «Мои поиски» у себя на странице, пока бот не применил заявку (до минуты): те же правила, что у
 * него — 0.common/searches.py. Общие для списка (app.js) и профиля (profile.js). */

/** Номер нового поиска — как даст бот (searches._next_id): первый свободный s1…s99. */
export const nextId = (list) => {
  const used = new Set((list || []).map((x) => x.id));
  let i = 1;
  while (used.has(`s${i}`)) i++;
  return `s${i}`;
};

/** Включить уведомления поиска x. Были выключены целиком — включается только он, остальные
 *  поиски остаются без уведомлений (searches.mute_others). */
export function turnOn(bot, x) {
  if (!bot.subscribed) for (const y of bot.searches || []) y.notify = false;
  bot.subscribed = true;
  if (x) x.notify = true;
}

/** Поиск сохранён: новый — в конец списка, иначе — новые фильтры у поиска sid (нет его — у первого). */
export function saveLocal(bot, { query, sid, isNew, name }) {
  const list = bot.searches;
  if (!list) { turnOn(bot, null); bot.query = query; return; }
  let x = isNew ? null : list.find((y) => y.id === sid) || list[0];
  if (!x) { x = { id: nextId(list), name, notify: true }; list.push(x); }
  for (const y of list) y.active = y === x;
  turnOn(bot, x);
  x.query = query;
}
