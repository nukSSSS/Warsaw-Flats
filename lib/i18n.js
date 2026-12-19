/* Тексты сайта из общего словаря проекта (0.common/texts.json → lib/texts.js, собирает
 * ops/build_texts.py). Шаблоны — тот же синтаксис, что 0.common/texts.py (сверка — тест):
 *   {x} — значение; {x:num} — число с пробелами по разрядам; {n|one|few|many} — слово по
 *   числу; {x?текст} — текст, только если x есть (не пусто, не 0, не null, не false);
 *   {{ }} — сами скобки. Нет ключа или языка — русский, нет и его — сам ключ. */
import { TEXTS } from "./texts.js?v=150c1c340e12";

export function plural(lang, n, forms) {
  n = Math.abs(Math.trunc(n));
  if (lang === "pl") { if (n === 1) return forms[0]; }
  else if (n % 10 === 1 && n % 100 !== 11) return forms[0];
  return [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? forms[1] : forms[2];
}

const NF = new Intl.NumberFormat("ru-RU");
const TOKEN = /^(\w+)(?::(\w+)|((?:\|[^|]*)+)|\?([\s\S]*))?$/;

function close(s, i) {
  let depth = 0;
  for (let k = i; k < s.length; k++) {
    if (s[k] === "{") depth++;
    else if (s[k] === "}" && !--depth) return k;
  }
  throw new Error(`незакрытая скобка в шаблоне: ${s}`);
}

function token(tok, lang, vars) {
  const m = TOKEN.exec(tok);
  if (!m) throw new Error(`не шаблон: {${tok}}`);
  const [, name, spec, forms, inner] = m;
  if (!(name in vars)) throw new Error(`нет значения ${name}`);
  const v = vars[name];
  if (inner !== undefined) return v ? fmt(inner, lang, vars) : "";
  if (forms) return plural(lang, v, forms.slice(1).split("|"));
  if (spec === "num") return NF.format(v);
  return String(v);
}

/** Подставить значения vars ({имя: значение}) в шаблон словаря. */
export function fmt(template, lang, vars) {
  let out = "", i = 0;
  while (i < template.length) {
    const two = template.slice(i, i + 2);
    if (two === "{{" || two === "}}") { out += two[0]; i += 2; }
    else if (template[i] === "{") { const j = close(template, i); out += token(template.slice(i + 1, j), lang, vars); i = j + 1; }
    else out += template[i++];
  }
  return out;
}

/** Значение словаря как есть (шаблон, список, словарь). */
export function raw(lang, key) {
  const e = TEXTS[key];
  if (!e) return key;
  return e[lang] ?? e.ru ?? key;
}

/** Текст по ключу с подстановкой vars; без vars — шаблон как есть. */
export function t(lang, key, vars) {
  const v = raw(lang, key);
  return typeof v === "string" && vars ? fmt(v, lang, vars) : v;
}
