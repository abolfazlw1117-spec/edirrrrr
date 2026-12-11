import { useCallback, useEffect, useRef, useState } from "react";
import { EditorState, Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { linter, lintGutter, setDiagnostics } from "@codemirror/lint";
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
import { analyze, Issue, jsRuntime, setLang } from "./check";
import { Folder, native } from "./folder";

type Ty = "html" | "css" | "js";
const ty = (n: string) => n.split(".").pop()!.toLowerCase() as Ty;
const LANG: Record<Ty, () => Extension> = { html: () => langHtml({ autoCloseTags: false }), css: langCss, js: langJs };

const S = {
  fa: { save: "ذخیره", saved: "ذخیره شد ✓", full: "تمام صفحه", exitFull: "خروج از تمام‌صفحه", title: "Live Code", imp: "افزودن فایل از گوشی", folder: "پوشه‌ی ذخیره", pick: "انتخاب پوشه", later: "بعداً", ask: "یک پوشه انتخاب کنید تا همه‌ی ذخیره‌ها داخل آن باشد.", found: "در این پوشه پروژه‌ی ذخیره‌شده هست. باز شود؟ فایل‌های هم‌نام فعلی جایگزین می‌شوند.", fail: "ذخیره در پوشه انجام نشد", auto: "ذخیره خودکار (۳۰ ثانیه)", on: "روشن", off: "خاموش", rep: "فایلی با این نام هست. جایگزین شود؟", only: "فقط فایل‌های html و css و js پشتیبانی می‌شوند", sub: "HTML و CSS و JS را بنویسید و نتیجه را همان لحظه ببینید", reset: "تنظیم مجدد", dl: "دانلود", live: "زنده", prev: "پیش‌نمایش زنده", issues: "مشکل", fix: "اصلاح", line: "خط", set: "تنظیمات", lang: "زبان", theme: "حالت", light: "روشن", dark: "تاریک", font: "اندازه فونت", close: "بستن", ph: "نام فایل، مثلاً page.html", add: "افزودن", del: "این فایل حذف شود؟", rst: "همه‌ی فایل‌ها به نمونه‌ی اولیه برگردد؟", bad: "نام باید با .html یا .css یا .js تمام شود و تکراری نباشد" },
  en: { save: "Save", saved: "Saved ✓", full: "Full screen", exitFull: "Exit full screen", title: "Live Code", imp: "Import file", folder: "Save folder", pick: "Choose folder", later: "Later", ask: "Choose a folder to keep all your saves in.", found: "This folder has a saved project. Open it? Current files with the same names will be replaced.", fail: "Could not save to the folder", auto: "Auto-save (30 s)", on: "On", off: "Off", rep: "A file with this name exists. Replace it?", only: "Only html, css and js files are supported", sub: "Write HTML, CSS and JS and see the result instantly", reset: "Reset", dl: "Download", live: "Live", prev: "Live preview", issues: "issues", fix: "Fix", line: "Line", set: "Settings", lang: "Language", theme: "Theme", light: "Light", dark: "Dark", font: "Font size", close: "Close", ph: "File name, e.g. page.html", add: "Add", del: "Delete this file?", rst: "Restore all files to the starting example?", bad: "Name must end with .html, .css or .js and be unique" },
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
  const inj = `<meta charset="utf-8"><style>html{overflow-y:auto}</style>${GUARD}`;
  h = /<head[^>]*>/i.test(h) ? h.replace(/<head[^>]*>/i, (m) => m + inj) : inj + h;
  const spans: { f: string; a: number; b: number }[] = [];
  for (const m of h.matchAll(/\/\*@@([^@]+)@@\*\//g)) spans.push({ f: m[1], a: lineAt(h, m.index!), b: lineAt(h, h.indexOf("</script>", m.index!)) });
  return { doc: h, spans };
}

const skeleton = (n: string) => (ty(n) === "html" ? `<!DOCTYPE html>\n<html lang="fa">\n<head>\n  <meta charset="UTF-8">\n  <title>${n}</title>\n</head>\n<body>\n  \n</body>\n</html>` : "");

type Saved = { files: F[]; lang: "fa" | "en"; dark: boolean; fs: number };
const load = (): Saved => {
  try { const s = JSON.parse(localStorage.getItem("lce.v1") || ""); if (Array.isArray(s.files) && s.files.length) return s; } catch { /* first run */ }
  return { files: INITIAL_FILES, lang: "fa", dark: true, fs: 16 };
};

const P = {
  reset: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5",
  dl: "M12 4v11m0 0-4-4m4 4 4-4M5 20h14",
  save: "M5 3h11l3 3v15H5zM8 3v5h7V3M8 21v-7h8v7",
  exp: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
  col: "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7",
  mon: "M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM8 20h8M12 16v4",
  gear: "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z",
};
const Ic = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg className="ic" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
const Logo = () => (
  <svg className="logo" viewBox="0 0 48 32" width="48" height="34" fill="none" stroke="#2f7bff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="M13 6L3 16l10 10M35 6l10 10-10 10M28 3L20 29" /></svg>
);
const FileIcon = ({ k }: { k: Ty }) =>
  k === "html" ? (
    <svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 2l1.6 18L12 22l7.4-2L21 2z" fill="#e44d26" /><path d="M12 4v16.7l6-1.7L19.3 4z" fill="#f16529" /><text x="12" y="16" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff" fontFamily="Arial">5</text></svg>
  ) : k === "css" ? (
    <svg viewBox="0 0 24 24" width="24" height="24"><path d="M3 2l1.6 18L12 22l7.4-2L21 2z" fill="#264de4" /><path d="M12 4v16.7l6-1.7L19.3 4z" fill="#2965f1" /><text x="12" y="16" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff" fontFamily="Arial">3</text></svg>
  ) : (
    <svg viewBox="0 0 24 24" width="24" height="24"><rect x="2" y="2" width="20" height="20" rx="3" fill="#f7df1e" /><text x="12.5" y="17" textAnchor="middle" fontSize="10" fontWeight="800" fill="#111" fontFamily="Arial">JS</text></svg>
  );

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
  const [full, setFull] = useState(false);
  const [codeMode, setCodeMode] = useState(false);
  const [toast, setToast] = useState("");
  const [auto, setAuto] = useState(!!(init as { auto?: boolean }).auto);
  const [folder, setFolder] = useState("");
  const [ask, setAsk] = useState(false);
  const folderRef = useRef(folder); folderRef.current = folder;
  const written = useRef("");
  const snap = useRef<Saved>(init);
  snap.current = { files, lang, dark, fs, auto } as Saved;
  const filesRef = useRef(files); filesRef.current = files;
  const act = useRef(active); act.current = active;
  const s = S[lang];
  const flash = (m: string) => { setToast(m); setTimeout(() => setToast(""), 1800); };
  const writeFolder = async () => {
    if (!folderRef.current) return;
    const list = filesRef.current, key = JSON.stringify(list);
    await Folder.write({ files: list });
    written.current = key;
  };
  const save = async () => {
    const t = S[snap.current.lang];
    try {
      localStorage.setItem("lce.v1", JSON.stringify(snap.current));
      await writeFolder();
      flash(t.saved);
    } catch { flash(t.fail); }
  };
  // keep the typing line visible when the keyboard opens or the editor resizes
  useEffect(() => {
    const follow = () => requestAnimationFrame(() => {
      const v = view.current;
      if (v && v.hasFocus) v.dispatch({ effects: EditorView.scrollIntoView(v.state.selection.main.head, { y: "nearest", yMargin: 32 }) });
    });
    window.addEventListener("resize", follow);
    return () => window.removeEventListener("resize", follow);
  }, []);
  // the browser may nudge the fixed layout when the keyboard opens; put it back so only the code box and preview scroll
  useEffect(() => {
    const fix = (e: Event) => {
      const el = e.target as HTMLElement | Document;
      const t = el === document ? document.documentElement : (el as HTMLElement);
      if (t.matches?.("html, body, #root, .app, .main, .editor-pane, .edcard, .preview-pane") && (t.scrollTop || t.scrollLeft)) { t.scrollTop = 0; t.scrollLeft = 0; }
    };
    document.addEventListener("scroll", fix, true);
    return () => document.removeEventListener("scroll", fix, true);
  }, []);
  useEffect(() => {
    if (native) Folder.get().then((r) => (r.name ? setFolder(r.name) : setAsk(true))).catch(() => setAsk(true));
  }, []);
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => {
      if (JSON.stringify(filesRef.current) !== written.current) writeFolder().catch(() => flash(S[snap.current.lang].fail));
    }, 30000);
    return () => clearInterval(id);
  }, [auto]); // eslint-disable-line
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); } };
    addEventListener("keydown", h);
    return () => removeEventListener("keydown", h);
  }, []); // eslint-disable-line

  const onChange = useCallback((n: string, v: string) => setFiles((fl) => fl.map((f) => (f.name === n ? { ...f, content: v } : f))), []);
  const getState = (f: F) =>
    (states.current[f.name] ??= EditorState.create({
      doc: f.content,
      extensions: [
        basicSetup, LANG[ty(f.name)](), keymap.of([indentWithTab]), indentUnit.of("  "), theme, lintGutter({ tooltipFilter: () => [] }), linter(null, { tooltipFilter: () => [] }),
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
    const id = setTimeout(() => { try { localStorage.setItem("lce.v1", JSON.stringify({ files, lang, dark, fs, auto })); } catch { /* ignore */ } }, 400);
    return () => clearTimeout(id);
  }, [files, lang, dark, fs, auto]);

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

  const importFiles = async (picked: File[]) => {
    let next = [...filesRef.current];
    const added: string[] = [];
    let skipped = false;
    for (const file of picked) {
      const name = file.name.replace(/\.htm$/i, ".html");
      if (!/\.(html|css|js)$/i.test(name)) { skipped = true; continue; }
      const content = (await file.text()).replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
      if (next.some((f) => f.name === name)) {
        if (!confirm(`${name}\n${s.rep}`)) continue;
        next = next.map((f) => (f.name === name ? { name, content } : f));
      } else next = [...next, { name, content }];
      added.push(name);
    }
    if (skipped) alert(s.only);
    openFiles(next, added);
  };

  const openFiles = (next: F[], added: string[]) => {
    const v = view.current;
    if (!v || !added.length) return;
    states.current[act.current] = v.state;
    added.forEach((n) => delete states.current[n]);
    filesRef.current = next;
    setFiles(next);
    const first = added.find((n) => ty(n) === "html") || added[0];
    v.setState(getState(next.find((f) => f.name === first)!));
    setActive(first);
    setIssues([]);
    if (ty(first) === "html") setPage(first);
  };

  const pickFolder = async () => {
    try {
      const r = await Folder.pick();
      if (r.files.length && !confirm(s.found)) return;
      await Folder.use({ uri: r.uri });
      folderRef.current = r.name;
      setFolder(r.name);
      setAsk(false);
      if (r.files.length) {
        const names = r.files.map((f) => f.name);
        openFiles([...filesRef.current.filter((f) => !names.includes(f.name)), ...r.files], names);
      }
      await writeFolder();
    } catch (e) { if (!String(e).includes("cancelled")) alert(s.fail + "\n" + String(e)); }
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


  return (
    <div className={codeMode ? "app code-mode" : "app"}>
      <header className="top">
        <div className="brand"><Logo /><h1>{s.title}</h1></div>
        <div className="acts">
          <label className="gear" aria-label={s.imp} title={s.imp}>
            <Ic d="M12 16V4M7 9l5-5 5 5M4 20h16" size={22} />
            <input type="file" multiple hidden onChange={(e) => { const l = Array.from(e.target.files || []); e.target.value = ""; importFiles(l); }} />
          </label>
          <button className="gear" onClick={() => setOpen(true)} aria-label={s.set}><Ic d={P.gear} size={22} /></button>
        </div>
      </header>
      <main className="main">
        <section className="editor-pane">
          <div className="tabs" role="tablist" dir="ltr">
            {files.map((f) => (
              <button key={f.name} role="tab" data-k={ty(f.name)} aria-selected={active === f.name} className={active === f.name ? "tab on" : "tab"} onClick={() => show(f.name)}>
                <FileIcon k={ty(f.name)} /><span>{f.name}</span>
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
          <div className="edcard">
            <div className="editor" ref={host} dir="ltr" onFocusCapture={() => setCodeMode(true)} />
          </div>
          <div className="toolbar">
            <button className="btn" onClick={reset}><Ic d={P.reset} size={16} />{s.reset}</button>
            <button className="btn" onClick={download}><Ic d={P.dl} size={16} />{s.dl}</button>
            <button className="btn pri" onClick={save}><Ic d={P.save} size={16} />{s.save}</button>
            <span className="spacer" />
            <span className="live"><i />{s.live}</span>
          </div>
        </section>
        <section className={full ? "preview-pane full" : "preview-pane"}>
          <div className="preview-title" dir="ltr">
            <span className="pt"><Ic d={P.mon} size={22} />{s.prev}{page && <span className="pg"> · {page}</span>}</span>
            <button className="expand" onClick={() => setFull(!full)} aria-label={full ? s.exitFull : s.full}><Ic d={full ? P.col : P.exp} size={22} /></button>
          </div>
          <div className="pframe">
            <iframe ref={frame} title="preview" sandbox="allow-scripts allow-modals allow-forms" srcDoc={doc} />
          </div>
        </section>
      </main>
      {codeMode && <button className="code-exit" onClick={() => { view.current?.contentDOM.blur(); setCodeMode(false); }}><Ic d={P.col} size={17} />{lang === "fa" ? "بازگشت به پیش‌نمایش" : "Back to preview"}</button>}
      {toast && <div className="toast">{toast}</div>}
      {ask && (
        <div className="sheet">
          <div className="panel">
            <h2>{s.folder}</h2>
            <p>{s.ask}</p>
            <button className="btn pri close" onClick={pickFolder}>{s.pick}</button>
            <button className="btn close" onClick={() => setAsk(false)}>{s.later}</button>
          </div>
        </div>
      )}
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
            <div className="row"><span>{s.auto}</span>
              <div className="seg"><button className={!auto ? "on" : ""} onClick={() => setAuto(false)}>{s.off}</button><button className={auto ? "on" : ""} onClick={() => setAuto(true)}>{s.on}</button></div></div>
            {native && <div className="row"><span>{s.folder}<br /><small dir="ltr">{folder || "—"}</small></span>
              <button className="btn" onClick={pickFolder}>{s.pick}</button></div>}
            <button className="btn close" onClick={() => setOpen(false)}>{s.close}</button>
          </div>
        </div>
      )}
    </div>
  );
}
