let EN = false;
export const setLang = (l: string) => { EN = l === "en"; };
const tr = (fa: string, en: string) => (EN ? en : fa);

export type Fix = { from: number; to: number; insert: string };
export type Issue = { from: number; to: number; msg: string; fix?: Fix };

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const OPT = new Set("li p td th tr dd dt option thead tbody tfoot".split(" "));
const PROPS = "color background background-color background-image background-size background-position border border-radius border-top border-bottom border-left border-right margin margin-top margin-bottom margin-left margin-right padding padding-top padding-bottom padding-left padding-right width height max-width min-width max-height min-height font-size font-family font-weight line-height letter-spacing text-align text-decoration display position top left right bottom flex flex-direction flex-wrap justify-content align-items align-content gap grid grid-template-columns box-shadow opacity overflow z-index transition transform animation cursor content visibility float clear outline list-style white-space object-fit".split(" ");
const GLOBALS = "document window console alert Math Date JSON Array Object String Number setTimeout setInterval localStorage".split(" ");
const METHODS = "addEventListener getElementById querySelector querySelectorAll getElementsByClassName createElement appendChild removeChild setAttribute getAttribute toString toFixed forEach filter map push".split(" ");

function dist(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function near(w: string, list: string[]) {
  const max = w.length <= 4 ? 1 : 2;
  let best = "", bd = 99;
  for (const x of list) { const k = dist(w, x); if (k < bd) { bd = k; best = x; } }
  return bd > 0 && bd <= max ? best : "";
}

function brackets(t: string, js: boolean): Issue[] {
  const out: Issue[] = [], st: { c: string; i: number }[] = [];
  const pair: Record<string, string> = { ")": "(", "]": "[", "}": "{" };
  const close: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
  for (let i = 0; i < t.length; i++) {
    const c = t[i], n = t[i + 1];
    if (c === "/" && n === "*") { const e = t.indexOf("*/", i + 2); i = e < 0 ? t.length : e + 1; continue; }
    if (js && c === "/" && n === "/") { const e = t.indexOf("\n", i); i = e < 0 ? t.length : e; continue; }
    if (c === '"' || c === "'" || (js && c === "`")) {
      let j = i + 1;
      while (j < t.length && t[j] !== c && (c === "`" || t[j] !== "\n")) { if (t[j] === "\\") j++; j++; }
      i = j; continue;
    }
    if (close[c]) st.push({ c, i });
    else if (pair[c]) {
      const top = st[st.length - 1];
      if (top && top.c === pair[c]) st.pop();
      else out.push({ from: i, to: i + 1, msg: tr(`«${c}» اضافه است و جفت ندارد`, `Extra «${c}» without a match`), fix: { from: i, to: i + 1, insert: "" } });
    }
  }
  st.forEach((s, k) => {
    const ins = st.slice().reverse().map((x) => close[x.c]).join("");
    out.push({ from: s.i, to: s.i + 1, msg: tr(`«${s.c}» بسته نشده است و باید «${close[s.c]}» داشته باشد`, `«${s.c}» is not closed; it needs «${close[s.c]}»`),
      fix: k === 0 ? { from: t.length, to: t.length, insert: "\n" + ins } : undefined });
  });
  return out;
}

function html(t: string): Issue[] {
  const out: Issue[] = [], st: { n: string; from: number; to: number }[] = [];
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)([^<>]*?)(\/?)>/g;
  let m;
  while ((m = re.exec(t))) {
    if (!m[2]) continue;
    const n = m[2].toLowerCase(), i = m.index, e = i + m[0].length;
    if ((m[3].match(/"/g) || []).length % 2) out.push({ from: i, to: e, msg: tr('گیومه‌ی " در این تگ بسته نشده است', 'Missing closing quote " in this tag') });
    if (m[1]) {
      const k = st.map((s) => s.n).lastIndexOf(n);
      if (k < 0) { out.push({ from: i, to: e, msg: tr(`تگ «</${n}>» تگ بازی ندارد`, `«</${n}>» has no opening tag`), fix: { from: i, to: e, insert: "" } }); continue; }
      let first = true;
      while (st.length > k + 1) {
        const s = st.pop()!;
        if (!OPT.has(s.n)) out.push({ from: s.from, to: s.to, msg: tr(`تگ «<${s.n}>» قبل از «</${n}>» بسته نشده است`, `«<${s.n}>» is not closed before «</${n}>»`), fix: first ? { from: i, to: i, insert: `</${s.n}>` } : undefined });
        first = false;
      }
      st.pop();
    } else if (!VOID.has(n) && !m[4]) {
      st.push({ n, from: i, to: e });
      if (n === "script" || n === "style") { const x = t.toLowerCase().indexOf("</" + n, e); if (x > 0) re.lastIndex = x; }
    }
  }
  const rest = st.filter((s) => !OPT.has(s.n));
  rest.forEach((s, k) => out.push({ from: s.from, to: s.to, msg: tr(`تگ «<${s.n}>» بسته نشده است`, `«<${s.n}>» is not closed`),
    fix: k === rest.length - 1 ? { from: t.length, to: t.length, insert: `\n</${s.n}>` } : undefined }));
  return out;
}

function css(t: string): Issue[] {
  const out = brackets(t, false);
  const lines = t.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).split("\n");
  let depth = 0, pos = 0;
  lines.forEach((ln, k) => {
    const start = pos; pos += ln.length + 1;
    const d0 = depth;
    depth += (ln.match(/{/g) || []).length - (ln.match(/}/g) || []).length;
    const m = /^([-\w]+)\s*:\s*([^;{}]*)$/.exec(ln.trim());
    if (d0 < 1 || !m || m[2].trim().endsWith(",")) return;
    const p = m[1];
    if (!p.startsWith("-") && !PROPS.includes(p)) {
      const g = near(p, PROPS), a = start + ln.indexOf(p);
      if (g) out.push({ from: a, to: a + p.length, msg: tr(`«${p}» اشتباه نوشته شده؛ شاید منظورتان «${g}» بود`, `«${p}» looks misspelled; did you mean «${g}»?`), fix: { from: a, to: a + p.length, insert: g } });
    }
    const nx = lines.slice(k + 1).find((l) => l.trim())?.trim() || "";
    if (/^[-\w]+\s*:/.test(nx)) {
      const e = start + ln.trimEnd().length;
      out.push({ from: e - 1, to: e, msg: tr("علامت ; در پایان این خط جا افتاده", "Missing ; at the end of this line"), fix: { from: e, to: e, insert: ";" } });
    }
  });
  return out;
}

export const analyze = (tab: string, t: string): Issue[] =>
  tab === "html" ? html(t) : tab === "css" ? css(t) : brackets(t, true);

export function jsRuntime(m: string, line: number, t: string): Issue {
  m = m.replace(/^Uncaught\s+/, "").replace(/^\w*Error:\s*/, "");
  const ls = t.split("\n");
  let from = 0;
  for (let i = 0; i < line - 1; i++) from += ls[i].length + 1;
  const base = { from, to: from + ls[line - 1].length };
  const rep = (w: string, c: string): Fix | undefined => {
    const k = ls[line - 1].search(new RegExp("\\b" + w + "\\b"));
    return k < 0 ? undefined : { from: from + k, to: from + k + w.length, insert: c };
  };
  let r;
  if ((r = /(?:\w+\.)?(\w+) is not a function/.exec(m))) {
    const c = near(r[1], METHODS);
    return { ...base, msg: tr(`«${r[1]}» تابع نیست` + (c ? `؛ شاید منظورتان «${c}» بود` : "؛ املای اسم را چک کنید"), `«${r[1]}» is not a function` + (c ? `; did you mean «${c}»?` : "; check the spelling")), fix: c ? rep(r[1], c) : undefined };
  }
  if ((r = /(\w+) is not defined/.exec(m))) {
    const ids = [...t.matchAll(/\b(?:const|let|var|function)\s+(\w+)/g)].map((x) => x[1]);
    const c = near(r[1], [...ids, ...GLOBALS]);
    return { ...base, msg: tr(`«${r[1]}» تعریف نشده است` + (c ? `؛ شاید منظورتان «${c}» بود` : "؛ املا را چک کنید یا قبل از استفاده تعریفش کنید"), `«${r[1]}» is not defined` + (c ? `; did you mean «${c}»?` : "; check the spelling or define it first")), fix: c ? rep(r[1], c) : undefined };
  }
  let msg = m;
  if (/Cannot read properties of (null|undefined)/.test(m)) msg = tr("عنصر پیدا نشد؛ id یا class در JS را با HTML مقایسه کنید", "Element not found; compare the id/class in JS with your HTML");
  else if (/Unexpected end of input/.test(m)) msg = tr("کد ناقص است؛ احتمالاً } یا ) جا افتاده", "Code is incomplete; a } or ) is probably missing");
  else if (/missing \) after argument list/.test(m)) msg = tr("پرانتز ) در پایان دستور جا افتاده", "Missing ) after the arguments");
  else if (/Invalid or unexpected token/.test(m)) msg = tr("علامت نامعتبر؛ گیومه‌ها را چک کنید", "Invalid character; check your quotes");
  else if (/Assignment to constant variable/.test(m)) msg = tr("مقدار const را نمی‌شود عوض کرد؛ به‌جای const از let استفاده کنید", "A const cannot be reassigned; use let instead");
  else if ((r = /Unexpected token '?(.+?)'?$/.exec(m))) msg = tr(`«${r[1]}» جای درستی نیست؛ خط قبل را از نظر ; ) } چک کنید`, `Unexpected «${r[1]}»; check the previous line for ; ) }`);
  return { ...base, msg };
}
