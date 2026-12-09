import { useCallback, useEffect, useRef, useState } from "react";
import { EditorState, Extension, Prec } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { cursorCharLeft, cursorCharRight, cursorLineDown, cursorLineUp, indentWithTab } from "@codemirror/commands";
import { HighlightStyle, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import { html as langHtml } from "@codemirror/lang-html";
import { css as langCss } from "@codemirror/lang-css";
import { javascript as langJs } from "@codemirror/lang-javascript";
import JSZip from "jszip";
import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { Code, INITIAL, Tab } from "./initial";

const TABS: Tab[] = ["html", "css", "js"];
const LANG: Record<Tab, () => Extension> = { html: () => langHtml({ autoCloseTags: false }), css: langCss, js: langJs };

const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword], color: "#a626a4" },
  { tag: [t.tagName, t.angleBracket], color: "#c0562f" },
  { tag: [t.attributeName], color: "#2563c9" },
  { tag: [t.number, t.bool, t.atom], color: "#986801" },
  { tag: [t.string, t.attributeValue], color: "#2f7a3a" },
  { tag: [t.propertyName, t.function(t.variableName)], color: "#4078f2" },
  { tag: [t.className, t.typeName, t.definition(t.variableName)], color: "#c18401" },
  { tag: [t.comment], color: "#9a9ba3", fontStyle: "italic" },
]);

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "15px", backgroundColor: "#fff" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: 'ui-monospace, Menlo, Consolas, "Noto Sans Arabic", "Noto Naskh Arabic", Tahoma, monospace', lineHeight: "1.65" },
  ".cm-gutters": { backgroundColor: "#f6f7fa", color: "#8b8fa0", border: "none", borderRight: "1px solid #e6e6e9" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "#f4f5f7" },
});

const VOID = new Set("area base br col embed hr img input link meta param source track wbr".split(" "));
const tagPair = EditorView.inputHandler.of((v, from, to, text) => {
  const d = v.state.doc;
  const put = (f: number, t: number, ins: string, at: number) =>
    v.dispatch({ changes: { from: f, to: t, insert: ins }, selection: { anchor: at }, userEvent: "input.type" });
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

const makeState = (tab: Tab, doc: string, onChange: (t: Tab, v: string) => void) =>
  EditorState.create({
    doc,
    extensions: [
      basicSetup,
      LANG[tab](),
      keymap.of([indentWithTab]),
      indentUnit.of("  "),
      theme,
      EditorView.perLineTextDirection.of(true),
      ...(tab === "html" ? [Prec.highest(tagPair)] : []),
      syntaxHighlighting(highlight),
      EditorView.updateListener.of((u) => u.docChanged && onChange(tab, u.state.doc.toString())),
    ],
  });

const safeJs = (js: string) => js.replace(/<\/script/gi, "<\\/script");

const buildPreview = (c: Code) =>
  `<!doctype html><html lang="fa"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${c.css}</style></head><body>${c.html}<script>${safeJs(c.js)}<\/script></body></html>`;

const buildIndex = (c: Code) =>
  `<!doctype html>\n<html lang="fa">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>Project</title>\n  <link rel="stylesheet" href="style.css">\n</head>\n<body>\n${c.html}\n<script src="script.js"><\/script>\n</body>\n</html>\n`;

export default function App() {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const states = useRef<Record<Tab, EditorState> | null>(null);
  const [tab, setTab] = useState<Tab>("html");
  const tabRef = useRef<Tab>("html");
  const [code, setCode] = useState<Code>(INITIAL);
  const [doc, setDoc] = useState(() => buildPreview(INITIAL));

  const onChange = useCallback((k: Tab, v: string) => setCode((c) => ({ ...c, [k]: v })), []);

  const buildStates = useCallback(
    (src: Code) => ({
      html: makeState("html", src.html, onChange),
      css: makeState("css", src.css, onChange),
      js: makeState("js", src.js, onChange),
    }),
    [onChange]
  );

  useEffect(() => {
    states.current = buildStates(INITIAL);
    view.current = new EditorView({ state: states.current.html, parent: host.current! });
    return () => view.current?.destroy();
  }, [buildStates]);

  useEffect(() => {
    const id = setTimeout(() => setDoc(buildPreview(code)), 300);
    return () => clearTimeout(id);
  }, [code]);

  const switchTab = (next: Tab) => {
    if (next === tabRef.current || !view.current || !states.current) return;
    states.current[tabRef.current] = view.current.state;
    view.current.setState(states.current[next]);
    tabRef.current = next;
    setTab(next);
    view.current.focus();
  };

  const reset = () => {
    if (!view.current) return;
    states.current = buildStates(INITIAL);
    view.current.setState(states.current[tabRef.current]);
    setCode(INITIAL);
  };

  const download = async () => {
    const zip = new JSZip();
    zip.file("index.html", buildIndex(code));
    zip.file("style.css", code.css);
    zip.file("script.js", code.js);
    if (Capacitor.isNativePlatform()) {
      const data = await zip.generateAsync({ type: "base64" });
      const r = await Filesystem.writeFile({ path: "project.zip", data, directory: Directory.Cache });
      await Share.share({ title: "project.zip", url: r.uri });
      return;
    }
    const url = URL.createObjectURL(await zip.generateAsync({ type: "blob" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "project.zip";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const run = (cmd: (v: EditorView) => boolean) => view.current && (cmd(view.current), view.current.focus());
  const insert = (str: string) => {
    const v = view.current;
    if (!v) return;
    v.dispatch(v.state.update(v.state.replaceSelection(str), { scrollIntoView: true, userEvent: "input.type" }));
    v.focus();
  };
  const keys: [string, () => void][] = [
    ["◀", () => run(cursorCharLeft)], ["▶", () => run(cursorCharRight)], ["▲", () => run(cursorLineUp)], ["▼", () => run(cursorLineDown)],
    ["Tab", () => insert("  ")],
    ...["<", ">", "/", "=", '"', "'", "{", "}", "(", ")", ";", ":"].map((k): [string, () => void] => [k, () => insert(k)]),
  ];

  return (
    <div className="app">
      <section className="editor-pane">
        <div className="tabs" role="tablist" dir="ltr">
          {TABS.map((k) => (
            <button key={k} role="tab" data-k={k} aria-selected={tab === k} className={tab === k ? "tab on" : "tab"} onClick={() => switchTab(k)}>
              <b />{k.toUpperCase()}
            </button>
          ))}
        </div>
        <div className="editor" ref={host} dir="ltr" />
        <div className="keys" dir="ltr">
          {keys.map(([k, f]) => (
            <button key={k} onMouseDown={(e) => e.preventDefault()} onClick={f}>{k}</button>
          ))}
        </div>
        <div className="toolbar">
          <button className="btn" onClick={reset}>↻ تنظیم مجدد</button>
          <button className="btn" onClick={download}>↓ دانلود</button>
          <span className="spacer" />
          <span className="live">زنده <i /></span>
        </div>
      </section>
      <section className="preview-pane">
        <div className="preview-title">پیش‌نمایش زنده</div>
        <iframe title="preview" sandbox="allow-scripts allow-modals allow-forms" srcDoc={doc} />
      </section>
    </div>
  );
}
