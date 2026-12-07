"use client";

import { useRef } from "react";

export function download(name: string, text: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A code editor: line numbers, Tab indents, Enter keeps the indent, Ctrl+Enter runs. */
export function CodeEditor({ value, onChange, lang, label, testId, rows = 16, onRun, fill = false }: { value: string; onChange: (v: string) => void; lang: string; label: string; testId?: string; rows?: number; onRun?: () => void; fill?: boolean }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const indent = lang === "py" ? "    " : "  ";
  const lines = value.split("\n").length;
  const put = (el: HTMLTextAreaElement, text: string, s: number, e: number, caret: number) => {
    onChange(value.slice(0, s) + text + value.slice(e));
    requestAnimationFrame(() => { if (area.current) area.current.selectionStart = area.current.selectionEnd = caret; });
    void el;
  };
  return <div className={`dev-editor${fill ? " fill" : ""}`} style={fill ? undefined : { minHeight: `${rows * 1.5}em` }}>
    <div className="dev-gutter" ref={gutter} aria-hidden="true">{Array.from({ length: lines }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
    <textarea ref={area} aria-label={label} data-testid={testId} spellCheck={false} autoCapitalize="off" autoCorrect="off" value={value}
      onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        const el = e.currentTarget, s = el.selectionStart, end = el.selectionEnd;
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && onRun) { e.preventDefault(); onRun(); return; }
        if (e.key === "Tab" && !e.shiftKey) { e.preventDefault(); put(el, indent, s, end, s + indent.length); return; }
        if (e.key === "Enter" && !e.ctrlKey && !e.metaKey && s === end) {
          const lineStart = value.lastIndexOf("\n", s - 1) + 1;
          const current = value.slice(lineStart, s);
          let pad = /^[ \t]*/.exec(current)![0];
          if (/[{[(:]\s*$/.test(current)) pad += indent;
          e.preventDefault();
          put(el, `\n${pad}`, s, end, s + 1 + pad.length);
        }
      }} />
  </div>;
}
