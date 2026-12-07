"use client";

import { useState } from "react";
import { decodeJwt, PRACTICE_HOST, PRACTICE_TOKEN, type ApiResponse } from "@/lib/dev/api";
import { resetPracticeApi, send } from "./api-store";
import { earn } from "./progress";
import { Btn, DocHead, IdeLayout, PanelTabs, Section, Tree, type IconName } from "./ide";

const ADMIN_HASH = "5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8";
const PRESETS: { label: string; method: string; path: string; body?: string; auth?: boolean }[] = [
  { label: "List sensors", method: "GET", path: "/sensors" },
  { label: "Create a sensor", method: "POST", path: "/sensors", body: "{\n  \"name\": \"Tank\",\n  \"kind\": \"water level\",\n  \"value\": 72\n}" },
  { label: "Invalid data (422)", method: "POST", path: "/sensors", body: "{\n  \"name\": \"\",\n  \"value\": \"high\"\n}" },
  { label: "Update one", method: "PATCH", path: "/sensors/1", body: "{\n  \"value\": 28.1\n}" },
  { label: "Delete one", method: "DELETE", path: "/sensors/2" },
  { label: "Not found (404)", method: "GET", path: "/sensors/99" },
  { label: "Log in", method: "POST", path: "/login", body: "{\n  \"username\": \"learner\",\n  \"password\": \"stembuild\"\n}" },
  { label: "Secure page", method: "GET", path: "/secure/profile", auth: true },
];
const TOOLS: { id: Tool; label: string; icon: IconName }[] = [
  { id: "json", label: "JSON formatter", icon: "braces" }, { id: "regex", label: "Regex tester", icon: "regex" },
  { id: "encode", label: "Base64 / URL", icon: "code" }, { id: "hash", label: "Hashing (SHA-256)", icon: "hash" }, { id: "jwt", label: "JWT decoder", icon: "key" },
];
type Tool = "http" | "json" | "regex" | "encode" | "hash" | "jwt";
async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const b64encode = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const b64decode = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0)));
const STATUS_HELP: Record<number, string> = { 2: "Success.", 3: "Redirect: the resource is somewhere else.", 4: "Client error: the request was wrong (bad data, not logged in, not found). Fix the request.", 5: "Server error: the server failed. Not your fault; try again later.", 0: "No response: the browser could not reach the server." };

export function ApiPanel() {
  const [tool, setTool] = useState<Tool>("http");
  const [preset, setPreset] = useState("List sensors");
  const [method, setMethod] = useState("GET");
  const [url, setUrl] = useState(`${PRACTICE_HOST}/sensors`);
  const [headers, setHeaders] = useState("Content-Type: application/json");
  const [body, setBody] = useState("");
  const [res, setRes] = useState<ApiResponse | null>(null);
  const [rtab, setRtab] = useState<"body" | "headers">("body");
  const [qtab, setQtab] = useState<"body" | "headers">("body");
  const [busy, setBusy] = useState(false);
  const [json, setJson] = useState("{\"sensor\":\"greenhouse\",\"readings\":[21.5,23,22.4],\"ok\":true}");
  const [jsonOut, setJsonOut] = useState<{ ok: boolean; text: string } | null>(null);
  const [pattern, setPattern] = useState("(\\w+):(\\d+(?:\\.\\d+)?)");
  const [flags, setFlags] = useState("g");
  const [sample, setSample] = useState("temp:23.5,hum:61,soil:33");
  const [enc, setEnc] = useState("Hello, Lusaka!");
  const [encOut, setEncOut] = useState("");
  const [hashIn, setHashIn] = useState("password123");
  const [hashOut, setHashOut] = useState("");
  const [guess, setGuess] = useState("");
  const [crack, setCrack] = useState<string | null>(null);
  const [jwt, setJwt] = useState("eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJsZWFybmVyIiwicm9sZSI6InN0dWRlbnQiLCJleHAiOjE5MDAwMDAwMDB9.signature");

  function applyPreset(label: string) {
    setTool("http"); setPreset(label); setRes(null);
    if (label === "GitHub zen") { setMethod("GET"); setUrl("https://api.github.com/zen"); setBody(""); setHeaders(""); return; }
    const p = PRESETS.find((x) => x.label === label)!;
    setMethod(p.method); setUrl(PRACTICE_HOST + p.path); setBody(p.body ?? ""); setHeaders(p.auth ? `Authorization: Bearer ${PRACTICE_TOKEN}` : "Content-Type: application/json");
    setQtab(p.auth ? "headers" : "body");
  }
  async function sendIt() {
    setBusy(true); setRes(null);
    const h: Record<string, string> = {};
    for (const line of headers.split("\n")) { const i = line.indexOf(":"); if (i > 0) h[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
    const r = await send({ method, url: url.trim(), headers: h, body: ["GET", "HEAD", "DELETE"].includes(method) ? undefined : body });
    setRes(r); setBusy(false);
    if (url.startsWith(PRACTICE_HOST)) {
      if (method === "POST" && r.status === 201) earn("api:post-201");
      if (/\/secure\/profile/.test(url) && r.status === 200) earn("api:auth");
      if (r.status >= 200 && r.status < 300) earn("api:any");
    } else if (r.status > 0) earn("api:real");
  }

  let regex: { matches: { text: string; index: number; groups: string[] }[] } | { error: string };
  try {
    const re = new RegExp(pattern, flags.includes("g") ? flags : `${flags}g`);
    regex = { matches: [...sample.matchAll(re)].slice(0, 200).map((m) => ({ text: m[0], index: m.index ?? 0, groups: m.slice(1).map((g) => g ?? "") })) };
  } catch (e) { regex = { error: e instanceof Error ? e.message : String(e) }; }
  const jwtView = decodeJwt(jwt);
  const sel = tool === "http" ? `req:${preset}` : `tool:${tool}`;
  const pickItem = (id: string) => { if (id.startsWith("req:")) applyPreset(id.slice(4)); else setTool(id.slice(5) as Tool); };

  const explorer = <>
    <Section title="Practice API" actions={<Btn icon="reset" title="Reset the practice API's data" onClick={() => { resetPracticeApi(); setRes(null); }} />}>
      <Tree label="Requests" active={sel} onPick={pickItem} items={PRESETS.map((p) => ({ id: `req:${p.label}`, label: `${p.method.padEnd(6, " ")} ${p.label}`, testId: `preset-${p.label}` }))} />
    </Section>
    <Section title="Real APIs">
      <Tree label="Real APIs" active={sel} onPick={pickItem} items={[{ id: "req:GitHub zen", label: "GET    GitHub zen", testId: "preset-github" }]} />
    </Section>
    <Section title="Tools">
      <Tree label="Tools" active={sel} onPick={pickItem} items={[{ id: "tool:http", label: "HTTP client", icon: "send", testId: "tool-http" }, ...TOOLS.map((t) => ({ id: `tool:${t.id}`, label: t.label, icon: t.icon, testId: `tool-${t.id}` }))]} />
    </Section>
  </>;

  if (tool === "http") {
    const main = <>
      <DocHead crumbs={["Requests", preset]} meta={[url.startsWith(PRACTICE_HOST) ? "practice API (in this tab)" : "real internet"]} />
      <div className="ide-req">
        <div className="ide-url">
          <select value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Method" data-testid="http-method" className={`m-${method}`}>{["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}</select>
          <input value={url} onChange={(e) => setUrl(e.target.value)} aria-label="URL" data-testid="http-url" spellCheck={false} />
          <Btn icon="send" primary disabled={busy} onClick={() => void sendIt()} testId="http-send">{busy ? "Sending…" : "Send"}</Btn>
        </div>
        <PanelTabs label="Request" value={qtab} onChange={setQtab} tabs={[{ id: "body", label: "Body" }, { id: "headers", label: "Headers" }]} />
        {qtab === "body"
          ? <textarea className="ide-textarea" value={body} onChange={(e) => setBody(e.target.value)} rows={7} spellCheck={false} disabled={["GET", "DELETE"].includes(method)} placeholder={["GET", "DELETE"].includes(method) ? `${method} requests have no body` : "JSON body"} data-testid="http-body" aria-label="Body" />
          : <textarea className="ide-textarea" value={headers} onChange={(e) => setHeaders(e.target.value)} rows={7} spellCheck={false} data-testid="http-headers" aria-label="Headers (one per line)" placeholder="Name: value (one per line)" />}
        <p className="ide-muted">Addresses starting with {PRACTICE_HOST} go to a practice API that lives in this tab. Any other address is fetched over the internet, if that site allows requests from other websites (CORS).</p>
      </div>
    </>;
    const bottom = <>
      <PanelTabs label="Response" value={rtab} onChange={setRtab} tabs={[{ id: "body", label: "Response" }, { id: "headers", label: "Headers", badge: res ? Object.keys(res.headers).length : "" }]}
        right={res ? <span><b className={res.status >= 200 && res.status < 300 ? "ide-ok" : "ide-bad"} data-testid="http-status">{res.status || "—"} {res.statusText}</b><span className="ide-muted"> · {res.ms} ms · {res.real ? "internet" : "practice API"}</span></span> : null} />
      <div className="ide-bottom-body">{res ? <div data-testid="http-response">
        {rtab === "body" ? <pre className="ide-out" data-testid="http-body-out">{res.body || "(empty body)"}</pre> : <pre className="ide-out">{Object.entries(res.headers).map(([k, v]) => `${k}: ${v}`).join("\n")}</pre>}
        <p className="ide-muted">{STATUS_HELP[Math.floor(res.status / 100)] ?? ""}</p>
      </div> : <p className="ide-muted">{busy ? "Waiting for the server…" : "Send a request to see the response."}</p>}</div>
    </>;
    return <div className="ide-panel" data-testid="api-panel"><IdeLayout title="API client" explorer={explorer} main={main} bottom={bottom} bottomHeight={45} /></div>;
  }

  const title = TOOLS.find((t) => t.id === tool)!.label;
  const main = <>
    <DocHead crumbs={["Tools", title]} />
    <div className="ide-doc">
      {tool === "json" ? <>
        <textarea className="ide-textarea" value={json} onChange={(e) => setJson(e.target.value)} rows={8} spellCheck={false} aria-label="JSON" data-testid="json-in" />
        <div className="ide-actions">
          <Btn primary onClick={() => { try { setJsonOut({ ok: true, text: JSON.stringify(JSON.parse(json), null, 2) }); } catch (e) { setJsonOut({ ok: false, text: String(e instanceof Error ? e.message : e) }); } }} testId="json-format">Format and validate</Btn>
          <Btn onClick={() => { try { setJsonOut({ ok: true, text: JSON.stringify(JSON.parse(json)) }); } catch (e) { setJsonOut({ ok: false, text: String(e instanceof Error ? e.message : e) }); } }}>Minify</Btn>
        </div>
        {jsonOut ? <pre className={jsonOut.ok ? "ide-out" : "ide-err"} data-testid="json-out">{jsonOut.ok ? jsonOut.text : `Invalid JSON: ${jsonOut.text}`}</pre> : null}
        <p className="ide-muted">Common mistakes: single quotes (JSON needs double quotes), a comma after the last item, and comments (JSON has none).</p>
      </> : null}
      {tool === "regex" ? <>
        <div className="ide-url"><span className="ide-muted">/</span><input value={pattern} onChange={(e) => setPattern(e.target.value)} aria-label="Pattern" spellCheck={false} data-testid="regex-pattern" /><span className="ide-muted">/</span><input value={flags} onChange={(e) => setFlags(e.target.value.replace(/[^gimsuy]/g, ""))} aria-label="Flags" className="ide-flags" /></div>
        <textarea className="ide-textarea" value={sample} onChange={(e) => setSample(e.target.value)} rows={4} aria-label="Test text" spellCheck={false} />
        {"error" in regex ? <pre className="ide-err">{regex.error}</pre> : <div data-testid="regex-out"><div className="ide-label">{regex.matches.length} match{regex.matches.length === 1 ? "" : "es"}</div><table className="ide-table"><thead><tr><th>Match</th><th>Index</th><th>Groups</th></tr></thead><tbody>{regex.matches.map((m, i) => <tr key={i}><td>{m.text}</td><td>{m.index}</td><td>{m.groups.map((g, k) => `$${k + 1}=${g}`).join("  ")}</td></tr>)}</tbody></table></div>}
        <p className="ide-muted">\d digit · \w letter, digit or _ · \s space · + one or more · * zero or more · ? optional · ( ) capture · [abc] any of · ^ start · $ end</p>
      </> : null}
      {tool === "encode" ? <>
        <textarea className="ide-textarea" value={enc} onChange={(e) => setEnc(e.target.value)} rows={4} aria-label="Text" spellCheck={false} />
        <div className="ide-actions">
          <Btn onClick={() => setEncOut(b64encode(enc))}>Base64 encode</Btn>
          <Btn onClick={() => { try { setEncOut(b64decode(enc)); } catch { setEncOut("Not valid Base64."); } }}>Base64 decode</Btn>
          <Btn onClick={() => setEncOut(encodeURIComponent(enc))}>URL encode</Btn>
          <Btn onClick={() => { try { setEncOut(decodeURIComponent(enc)); } catch { setEncOut("Not valid URL encoding."); } }}>URL decode</Btn>
        </div>
        {encOut ? <pre className="ide-out">{encOut}</pre> : null}
        <p className="ide-muted">Encoding is not encryption: anyone can decode Base64. Never use it to hide passwords.</p>
      </> : null}
      {tool === "hash" ? <>
        <div className="ide-form"><label className="grow">Text<input value={hashIn} onChange={(e) => setHashIn(e.target.value)} data-testid="hash-in" /></label><Btn primary onClick={() => void sha256(hashIn).then(setHashOut)} testId="hash-go">SHA-256</Btn></div>
        {hashOut ? <pre className="ide-out" data-testid="hash-out">{hashOut}</pre> : null}
        <div className="ide-card" data-testid="crack-lab">
          <h3>Challenge: crack the admin&apos;s password</h3>
          <p>A leaked database (the <code>users</code> table in the Data section) stored the admin&apos;s password as this unsalted SHA-256 hash:</p>
          <pre className="ide-out">{ADMIN_HASH}</pre>
          <p>Hashes cannot be reversed, but attackers hash common passwords and compare. The admin used one of the most common passwords in the world.</p>
          <div className="ide-form"><label className="grow">Guess<input value={guess} onChange={(e) => setGuess(e.target.value)} data-testid="crack-guess" /></label><Btn primary onClick={() => void sha256(guess).then((h) => { const ok = h === ADMIN_HASH; setCrack(ok ? "ok" : h); if (ok) earn("api:hash-cracked"); })} testId="crack-try">Hash and compare</Btn></div>
          {crack ? crack === "ok" ? <p className="ide-ok" data-testid="crack-ok">Cracked: the hash matches. This is why sites must use slow, salted password hashes (bcrypt, Argon2), and why nobody should use a common password.</p> : <p className="ide-bad">{crack.slice(0, 16)}… does not match. Try another common password.</p> : null}
        </div>
      </> : null}
      {tool === "jwt" ? <>
        <textarea className="ide-textarea" value={jwt} onChange={(e) => setJwt(e.target.value)} rows={3} aria-label="JWT" spellCheck={false} />
        {"error" in jwtView ? <pre className="ide-err">{jwtView.error}</pre> : <div className="ide-two"><div><div className="ide-label">Header</div><pre className="ide-out">{JSON.stringify(jwtView.header, null, 2)}</pre></div><div><div className="ide-label">Payload</div><pre className="ide-out">{JSON.stringify(jwtView.payload, null, 2)}</pre></div></div>}
        <p className="ide-muted">Anyone can read a JWT&apos;s payload: it is signed, not encrypted. The server checks the signature with its secret key, which stops people editing the token.</p>
      </> : null}
    </div>
  </>;
  return <div className="ide-panel" data-testid="api-panel"><IdeLayout title="API client" explorer={explorer} main={main} /></div>;
}
