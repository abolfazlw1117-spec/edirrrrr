import { useCallback, useEffect, useRef, useState } from "react";
import { EditorState, Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { cursorCharLeft, cursorCharRight, cursorLineDown, cursorLineUp, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { lintGutter, setDiagnostics } from "@codemirror/lint";
import { tags as t } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { html as langHtml } from "@codemirror/lang-html";
import { css as langCss } from "@codemirror/lang-css";
import { javascript as langJs } from "@codemirror/lang-javascript";
import JSZip from "jszip";
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { F, INITIAL_FILES } from "./initial";
import { analyze, Fix, Issue, jsRuntime, setLang } from "./check";

type Ty = "html" | "css" | "js";
const ty = (n: string) => n.split(".").pop()!.toLowerCase() as Ty;
const LANG: Record<Ty, () => Extension> = { html: () => langHtml({ autoCloseTags: false }), css: langCss, js: langJs };

const S = {
  fa: { title: "ویرایشگر کد", sub: "HTML و CSS و JS را بنویسید و نتیجه را همان لحظه ببینید", reset: "تنظیم مجدد", dl: "دانلود", live: "زنده", prev: "پیش‌نمایش زنده", issues: "مشکل", fix: "اصلاح", line: "خط", set: "تنظیمات", lang: "زبان", theme: "حالت", light: "روشن", dark: "تاریک", font: "اندازه فونت", close: "بستن", ph: "نام فایل، مثلاً page.html", add: "افزودن", del: "این فایل حذف شود؟", rst: "همه‌ی فایل‌ها به نمونه‌ی اولیه برگردد؟", bad: "نام باید با .html یا .css یا .js تمام شود و تکراری نباشد" },
  en: { title: "Code Editor", sub: "Write HTML, CSS and JS and see the result instantly", reset: "Reset", dl: "Download", live: "Live", prev: "Live preview", issues: "issues", fix: "Fix", line: "Line", set: "Settings", lang: "Language", theme: "Theme", light: "Light", dark: "Dark", font: "Font size", close: "Close", ph: "File name, e.g. page.html", add: "Add", del: "Delete this file?", rst: "Restore all files to the starting example?", bad: "Name must end with .html, .css or .js and be unique" },
};

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword], color: "var(--kw)" },
  { tag: [t.tagName, t.angleBracket], color: "var(--tag)" },
  { tag: [t.attributeName], color: "var(--attr)" },
  { tag: [t.number, t.bool, t.atom], color: "var(--num)" },
  { tag: [t.string, t.attributeValue], color: "var(--str)" },
  { tag: [t.propertyName, t.function(t.variableName)], color: "var(--prop)" },
  { tag: [t.className, t.typeName, t.definition(t.variableName)], color: "var(--cls)" },
  { tag: [t.comment], color: "var(--com)", fontStyle: "italic" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "var(--fs)", color: "var(--fg)", backgroundColor: "var(--ed)" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: 'ui-monospace, Menlo, Consolas, "Noto Sans Arabic", "Noto Naskh Arabic", Tahoma, monospace', lineHeight: "1.65" },
  ".cm-cursor": { borderLeftColor: "var(--fg)" },
  ".cm-gutters": { backgroundColor: "var(--gut)", color: "var(--muted)", border: "none", borderRight: "1px solid var(--bd)" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "var(--act)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": { background: "var(--sel) !important" },
});

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const tagPair = EditorView.inputHandler.of((v, from, to, text) => {
  const d = v.state.doc;
  const put = (f: number, e: number, ins: string, at: number) =>
    v.dispatch({ changes: { from: f, to: e, insert: ins }, selection: { anchor: at }, userEvent: "input.type" });
  if (text === "<" && /^(\s|<|$)/.test(d.sliceString(to, to + 1))) return put(from, to, "<>", from + 1), true;
  if (text === ">" && d.sliceString(to, to + 1) === ">") {
    const ln = d.lineAt(from);
    const m = /<([a-zA-Z][\w:-]*)(?:\s[^<>]*)?$/.exec(ln.text.slice(0, from - ln.from));
    const close = m && !VOID.has(m[1].toLowerCase()) ? "</" + m[1] + ">" : "";
    return put(from, to + 1, ">" + close, from + 1), true;
  }
  if (text === "/" && d.sliceString(from - 1, from) === "<" && d.sliceString(to, to + 1) === ">") return put(from, to, "/", from + 1), true;
  return false;
});

const GUARD = `<script>addEventListener("error",function(e){parent.postMessage({e:1,m:e.message,l:e.lineno},"*")});addEventListener("unhandledrejection",function(e){parent.postMessage({e:1,m:String(e.reason),l:0},"*")});addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(!a)return;var h=a.getAttribute("href");if(/^[\\w-]+\\.html$/.test(h)){e.preventDefault();parent.postMessage({nav:h},"*")}})<\/script>`;
const esc = (s: string) => s.replace(/<\/script/gi, "<\\/script");
const lineAt = (s: string, i: number) => s.slice(0, i).split("\n").length;

function compose(files: F[], page: string) {
  const get = (n: string) => files.find((f) => f.name === n)?.content;
  let h = get(page) ?? "";
  h = h.replace(/<link\b[^>]*>/gi, (m) => {
    const r = /href=["']([^"']+)["']/i.exec(m)?.[1];
    const c = r && /stylesheet/i.test(m) ? get(r) : undefined;
    return c === undefined ? m : `<style>${c}</style>`;
  });
  h = h.replace(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>\s*<\/script>/gi, (m, src) => {
    const c = get(src);
    return c === undefined ? m : `<script>/*@@${src}@@*/${esc(c)}\n<\/script>`;
  });
  const inj = `<meta charset="utf-8">${GUARD}`;
  h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + inj) : inj + h;
  const spans: { f: string; a: number; b: number }[] = [];
  for (const m of h.matchAll(/\/\*@@([^@]+)@@\*\//g)) spans.push({ f: m[1], a: lineAt(h, m.index!), b: lineAt(h, h.indexOf("</script>", m.index!)) });
  return { doc: h, spans };
}

const skeleton = (n: string) => (ty(n) === "html" ? `<!DOCTYPE html>\n<html lang="fa">\n<head>\n  <meta charset="UTF-8">\n  <title>${n}</title>\n</head>\n<body>\n  \n</body>\n</html>` : "");

type Saved = { files: F[]; lang: "fa" | "en"; dark: boolean; fs: number };
const load = (): Saved => {
  try { const s = JSON.parse(localStorage.getItem("lce.v1") || ""); if (Array.isArray(s.files) && s.files.length) return s; } catch { /* first run */ }
  return { files: INITIAL_FILES, lang: "fa", dark: false, fs: 15 };
};

export default function App() {
  const init = useRef(load()).current;
  const host = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef<Record<string, EditorState>>({});
  const spans = useRef<{ f: string; a: number; b: number }[]>([]);
  const [files, setFiles] = useState<F[]>(init.files);
  const [active, setActive] = useState(init.files[0].name);
  const [page, setPage] = useState(init.files.find((f) => ty(f.name) === "html")?.name || "");
  const [lang, setLangS] = useState(init.lang);
  const [dark, setDark] = useState(init.dark);
  const [fs, setFs] = useState(init.fs);
  const [doc, setDoc] = useState("");
  const [rt, setRt] = useState<{ f: string; m: string; l: number }[]>([]);
  const [issues, setIssues] = useState<Issue[]>([]);
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const filesRef = useRef(files); filesRef.current = files;
  const act = useRef(active); act.current = active;
  const s = S[lang];

  const onChange = useCallback((n: string, v: string) => setFiles((fl) => fl.map((f) => (f.name === n ? { ...f, content: v } : f))), []);
  const getState = (f: F) =>
    (states.current[f.name] ??= EditorState.create({
      doc: f.content,
      extensions: [
        basicSetup, LANG[ty(f.name)](), keymap.of([indentWithTab]), indentUnit.of("  "), theme, lintGutter(),
        EditorView.perLineTextDirection.of(true),
        ...(ty(f.name) === "html" ? [Prec.highest(tagPair)] : []),
        syntaxHighlighting(highlight),
        EditorView.updateListener.of((u) => u.docChanged && onChange(f.name, u.state.doc.toString())),
      ],
    }));

  useEffect(() => {
    view.current = new EditorView({ state: getState(init.files[0]), parent: host.current! });
    return () => view.current?.destroy();
  }, []); // eslint-disable-line

  useEffect(() => {
    const r = document.documentElement;
    r.dataset.theme = dark ? "dark" : "light";
    r.dir = lang === "fa" ? "rtl" : "ltr";
    r.lang = lang;
    r.style.setProperty("--fs", fs + "px");
    setLang(lang);
    const id = setTimeout(() => { try { localStorage.setItem("lce.v1", JSON.stringify({ files, lang, dark, fs })); } catch { /* ignore */ } }, 400);
    return () => clearTimeout(id);
  }, [files, lang, dark, fs]);

  useEffect(() => {
    const id = setTimeout(() => {
      const p = compose(files, page);
      spans.current = p.spans;
      setDoc(p.doc);
      setRt([]);
    }, 300);
    return () => clearTimeout(id);
  }, [files, page]);

  useEffect(() => {
    const h = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const d = e.data || {};
      if (d.nav) { if (filesRef.current.some((f) => f.name === d.nav)) setPage(d.nav); return; }
      if (!d.e) return;
      const sp = spans.current.find((x) => d.l >= x.a && d.l <= x.b);
      if (sp) setRt((r) => (r.length < 3 ? [...r, { f: sp.f, m: String(d.m), l: d.l - sp.a + 1 }] : r));
    };
    addEventListener("message", h);
    return () => removeEventListener("message", h);
  }, []);

  const cur = files.find((f) => f.name === active) || files[0];
  useEffect(() => {
    const id = setTimeout(() => {
      let list = analyze(ty(cur.name), cur.content);
      if (ty(cur.name) === "js" && !list.length) {
        const n = cur.content.split("\n").length;
        list = rt.filter((r) => r.f === cur.name && r.l >= 1 && r.l <= n).map((r) => jsRuntime(r.m, r.l, cur.content));
      }
      setIssues(list);
    }, 500);
    return () => clearTimeout(id);
  }, [cur.name, cur.content, rt, lang]);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const n = v.state.doc.length;
    v.dispatch(setDiagnostics(v.state, issues.map((i) => ({ from: Math.min(i.from, n), to: Math.min(Math.max(i.to, i.from), n), severity: "error" as const, message: i.msg }))));
  }, [issues]);

  const show = (n: string) => {
    const v = view.current, f = filesRef.current.find((x) => x.name === n);
    if (!v || !f) return;
    states.current[act.current] = v.state;
    v.setState(getState(f));
    setActive(n);
    setIssues([]);
    if (ty(n) === "html") setPage(n);
    v.focus();
  };

  const addFile = () => {
    const n = newName.trim();
    if (!/^[\w-]+\.(html|css|js)$/i.test(n) || files.some((f) => f.name === n)) return alert(s.bad);
    setFiles((fl) => [...fl, { name: n, content: skeleton(n) }]);
    filesRef.current = [...filesRef.current, { name: n, content: skeleton(n) }];
    setNewName(""); setAdding(false);
    show(n);
  };

  const del = (n: string) => {
    if (files.length < 2 || !confirm(s.del)) return;
    const rest = files.filter((f) => f.name !== n);
    delete states.current[n];
    filesRef.current = rest;
    setFiles(rest);
    if (page === n) setPage(rest.find((f) => ty(f.name) === "html")?.name || "");
    const v = view.current!;
    v.setState(getState(rest[0]));
    setActive(rest[0].name);
  };

  const reset = () => {
    if (!view.current || !confirm(s.rst)) return;
    states.current = {};
    filesRef.current = INITIAL_FILES;
    setFiles(INITIAL_FILES);
    view.current.setState(getState(INITIAL_FILES[0]));
    setActive(INITIAL_FILES[0].name);
    setPage("index.html");
  };

  const download = async () => {
    const zip = new JSZip();
    files.forEach((f) => zip.file(f.name, f.content));
    if (Capacitor.isNativePlatform()) {
      const data = await zip.generateAsync({ type: "base64" });
      const r = await Filesystem.writeFile({ path: "project.zip", data, directory: Directory.Cache });
      await Share.share({ title: "project.zip", url: r.uri });
      return;
    }
    const url = URL.createObjectURL(await zip.generateAsync({ type: "blob" }));
    const a = document.createElement("a");
    a.href = url; a.download = "project.zip"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const run = (cmd: (v: EditorView) => boolean) => view.current && (cmd(view.current), view.current.focus());
  const insert = (str: string) => {
    const v = view.current;
    if (!v) return;
    v.dispatch(v.state.update(v.state.replaceSelection(str), { scrollIntoView: true, userEvent: "input.type" }));
    v.focus();
  };
  const applyFix = (f: Fix) => { view.current?.dispatch({ changes: f, userEvent: "input" }); view.current?.focus(); };
  const jump = (i: Issue) => {
    const v = view.current;
    if (!v) return;
    v.dispatch({ selection: { anchor: Math.min(i.from, v.state.doc.length) }, scrollIntoView: true });
    v.focus();
  };
  const lineOf = (p: number) => cur.content.slice(0, p).split("\n").length;

  const keys: [string, () => void][] = [
    ["◀", () => run(cursorCharLeft)], ["▶", () => run(cursorCharRight)], ["▲", () => run(cursorLineUp)], ["▼", () => run(cursorLineDown)],
    ["Tab", () => insert("  ")],
    ...["<", ">", "/", "=", '"', "'", "{", "}", "(", ")", ";", ":"].map((k): [string, () => void] => [k, () => insert(k)]),
  ];

  return (
    <div className="app">
      <header className="top">
        <button className="gear" onClick={() => setOpen(true)} aria-label={s.set}>⚙</button>
        <h1>{s.title}</h1>
        <p>{s.sub}</p>
      </header>
      <main className="main">
        <section className="card editor-pane">
          <div className="tabs" role="tablist" dir="ltr">
            {files.map((f) => (
              <button key={f.name} role="tab" data-k={ty(f.name)} aria-selected={active === f.name} className={active === f.name ? "tab on" : "tab"} onClick={() => show(f.name)}>
                <b />{f.name}
                {active === f.name && files.length > 1 && <span className="x" onClick={(e) => { e.stopPropagation(); del(f.name); }}>×</span>}
              </button>
            ))}
            <button className="tab plus" onClick={() => setAdding(!adding)} aria-label="+">+</button>
          </div>
          {adding && (
            <div className="addrow" dir="ltr">
              <input value={newName} onChange={(e) => setNewName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addFile()} placeholder={s.ph} autoFocus />
              <button className="btn" onClick={addFile}>{s.add}</button>
            </div>
          )}
          <div className="editor" ref={host} dir="ltr" />
          {issues.length > 0 && (
            <div className="issues">
              {issues.map((i, k) => (
                <div className="issue" key={k}>
                  <button className="ln" onClick={() => jump(i)}>{s.line} {lineOf(i.from)}</button>
                  <span className="msg">{i.msg}</span>
                  {i.fix && <button className="fixbtn" onClick={() => applyFix(i.fix!)}>{s.fix}</button>}
                </div>
              ))}
            </div>
          )}
          <div className="keys" dir="ltr">
            {keys.map(([k, f]) => (
              <button key={k} onMouseDown={(e) => e.preventDefault()} onClick={f}>{k}</button>
            ))}
          </div>
          <div className="toolbar">
            <button className="btn" onClick={reset}>↻ {s.reset}</button>
            <button className="btn" onClick={download}>↓ {s.dl}</button>
            <span className="spacer" />
            {issues.length > 0 && <span className="bad">{issues.length} {s.issues}</span>}
            <span className="live">{s.live} <i /></span>
          </div>
        </section>
        <section className="card preview-pane">
          <div className="preview-title">{s.prev}{page && <span dir="ltr" className="pg"> · {page}</span>}</div>
          <iframe ref={frame} title="preview" sandbox="allow-scripts allow-modals allow-forms" srcDoc={doc} />
        </section>
      </main>
      {open && (
        <div className="sheet" onClick={() => setOpen(false)}>
          <div className="panel" onClick={(e) => e.stopPropagation()}>
            <h2>{s.set}</h2>
            <div className="row"><span>{s.lang}</span>
              <div className="seg"><button className={lang === "fa" ? "on" : ""} onClick={() => setLangS("fa")}>فارسی</button><button className={lang === "en" ? "on" : ""} onClick={() => setLangS("en")}>English</button></div></div>
            <div className="row"><span>{s.theme}</span>
              <div className="seg"><button className={!dark ? "on" : ""} onClick={() => setDark(false)}>{s.light}</button><button className={dark ? "on" : ""} onClick={() => setDark(true)}>{s.dark}</button></div></div>
            <div className="row"><span>{s.font}</span>
              <div className="seg"><button onClick={() => setFs(Math.max(11, fs - 1))}>−</button><button className="num">{fs}</button><button onClick={() => setFs(Math.min(24, fs + 1))}>+</button></div></div>
            <button className="btn close" onClick={() => setOpen(false)}>{s.close}</button>
          </div>
        </div>
      )}
    </div>
  );
}
