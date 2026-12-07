"use client";

import { useState } from "react";
import { INJECTION, SAMPLE_DB, SQL_EXERCISES, sameRows, SQLJS_VERSION, type SqlResult } from "@/lib/dev/sql";
import { loadSql } from "./runtimes";
import { earn, useProgress } from "./progress";
import { CodeEditor } from "./ui";
import { Btn, DocHead, EditorTabs, IdeLayout, PanelTabs, Section, Tree } from "./ide";

const SCHEMA = [
  { t: "students", c: "id, name, grade, school" },
  { t: "sensors", c: "id, kind, location, owner_id → students.id" },
  { t: "readings", c: "id, sensor_id → sensors.id, taken_at, value" },
  { t: "users", c: "id, username, password_hash (SHA-256), is_admin" },
];

async function fresh() {
  const SQL = await loadSql();
  const db = new SQL.Database();
  db.exec(SAMPLE_DB);
  return db;
}
async function query(sql: string): Promise<{ results: SqlResult[]; changed: number; error?: string }> {
  const db = await fresh();
  try { const results = db.exec(sql); return { results, changed: db.getRowsModified() }; }
  catch (e) { return { results: [], changed: 0, error: e instanceof Error ? e.message : String(e) }; }
  finally { db.close(); }
}
async function sha256(text: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function Table({ r }: { r: SqlResult }) {
  return <div className="ide-table-wrap"><table className="ide-table"><thead><tr>{r.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
    <tbody>{r.values.slice(0, 200).map((row, i) => <tr key={i}>{row.map((v, k) => <td key={k}>{v === null ? <i>NULL</i> : String(v)}</td>)}</tr>)}</tbody></table>
    <small>{r.values.length} row{r.values.length === 1 ? "" : "s"}</small></div>;
}

export function SqlPanel({ open }: { open?: string }) {
  const progress = useProgress();
  const [mode, setMode] = useState<"exercises" | "free" | "injection">(open === "injection" ? "injection" : "exercises");
  const [exId, setExId] = useState(SQL_EXERCISES.some((e) => e.id === open) ? open! : SQL_EXERCISES[0].id);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ results: SqlResult[]; changed: number; error?: string; verdict?: { ok: boolean; why?: string } } | null>(null);
  const [user, setUser] = useState("chanda");
  const [pass, setPass] = useState("");
  const [login, setLogin] = useState<{ sql: string; rows: SqlResult | null; error?: string } | null>(null);
  const [fix, setFix] = useState(INJECTION.starter);
  const [fixResult, setFixResult] = useState<{ ok: boolean; lines: string[] } | null>(null);

  const ex = SQL_EXERCISES.find((e) => e.id === exId)!;
  const key = mode === "free" ? "free" : ex.id;
  const text = texts[key] ?? (mode === "free" ? "SELECT name FROM sqlite_master WHERE type = 'table';" : ex.starter);

  async function run(check: boolean) {
    setBusy(true); setOut(null);
    try {
      const mine = await query(text);
      if (!check || mine.error) { setOut(mine); return; }
      const want = await query(ex.answer);
      const verdict = sameRows(mine.results.at(-1), want.results.at(-1), ex.ordered);
      setOut({ ...mine, verdict });
      if (verdict.ok) earn(`sql:${ex.id}`);
    } catch (e) { setOut({ results: [], changed: 0, error: e instanceof Error ? e.message : String(e) }); }
    finally { setBusy(false); }
  }

  async function tryLogin() {
    setBusy(true);
    try {
      const sql = INJECTION.vulnerable(user, await sha256(pass));
      const r = await query(sql);
      const rows = r.results[0] ?? null;
      setLogin({ sql, rows, error: r.error });
      const admin = rows?.values.find((v) => v[1] === "admin");
      if (admin && pass !== "password") earn("sql:injection-exploited", ...(progress.has("sql:injection-fixed-query") ? ["sql:injection-fixed"] : []));
    } finally { setBusy(false); }
  }

  async function testFix() {
    setBusy(true);
    try {
      const lines: string[] = [];
      if (!fix.includes("?")) { setFixResult({ ok: false, lines: ["Use ? placeholders where the username and hash go, with no quotes around them."] }); return; }
      if (/['"]\s*\+|\+\s*['"]/.test(fix)) { setFixResult({ ok: false, lines: ["The query still pastes text together with +. Use ? placeholders instead."] }); return; }
      const SQL = await loadSql();
      const attempt = (u: string, h: string) => { const db = new SQL.Database(); db.exec(SAMPLE_DB); try { return db.exec(fix, [u, h])[0]?.values.length ?? 0; } finally { db.close(); } };
      const good = attempt("chanda", await sha256("password123"));
      const attack = attempt(INJECTION.attack, await sha256("anything"));
      const wrong = attempt("chanda", await sha256("guess"));
      lines.push(`${good === 1 ? "✓" : "✗"} Chanda with the right password logs in (${good} row)`);
      lines.push(`${attack === 0 ? "✓" : "✗"} The attack "${INJECTION.attack}" is just a strange username now (${attack} rows)`);
      lines.push(`${wrong === 0 ? "✓" : "✗"} A wrong password is refused (${wrong} rows)`);
      const ok = good === 1 && attack === 0 && wrong === 0;
      setFixResult({ ok, lines });
      if (ok) earn("sql:injection-fixed-query", ...(progress.has("sql:injection-exploited") ? ["sql:injection-fixed"] : []));
    } catch (e) { setFixResult({ ok: false, lines: [e instanceof Error ? e.message : String(e)] }); }
    finally { setBusy(false); }
  }

  const sel = mode === "injection" ? "lab:injection" : mode === "free" ? "free" : ex.id;
  const pickItem = (id: string) => {
    if (id === "lab:injection") { setMode("injection"); return; }
    if (id === "free") { setMode("free"); setOut(null); return; }
    if (id.startsWith("table:")) { const t = id.slice(6); setMode("free"); setTexts((x) => ({ ...x, free: `SELECT * FROM ${t} LIMIT 50;` })); setOut(null); return; }
    setMode("exercises"); setExId(id); setOut(null);
  };

  const explorer = <>
    <Section title="school.db">
      <Tree label="Tables" active={sel} onPick={pickItem} items={SCHEMA.map((s) => ({ id: `table:${s.t}`, label: s.t, icon: "layers", hint: s.c }))} />
      <Tree label="Query" active={sel} onPick={pickItem} items={[{ id: "free", label: "New query", icon: "plus" }]} />
    </Section>
    <Section title={`Exercises  ${SQL_EXERCISES.filter((e) => progress.has(`sql:${e.id}`)).length}/${SQL_EXERCISES.length}`}>
      <Tree label="SQL exercises" active={sel} onPick={pickItem} items={SQL_EXERCISES.map((e) => ({ id: e.id, label: e.title, icon: "file", status: progress.has(`sql:${e.id}`) ? "done" : null, testId: `sqlx-${e.id}`, hint: e.level }))} />
    </Section>
    <Section title="Security labs">
      <Tree label="Security labs" active={sel} onPick={pickItem} items={[{ id: "lab:injection", label: "SQL injection", icon: "shield", status: progress.has("sql:injection-fixed") ? "done" : null, testId: "sql-injection-tab" }]} />
    </Section>
  </>;

  if (mode === "injection") {
    const main = <>
      <DocHead crumbs={["Security labs", "SQL injection"]} meta={["Exploit, then fix"]} />
      <div className="ide-doc" data-testid="injection-lab">
        <h3>1 · Break in</h3>
        <p>This login form builds its SQL by pasting what you type into the query. You do not know the admin&apos;s password. Log in normally first (chanda / password123), then log in as <b>admin</b> without the password by typing something clever as the username. In SQL, <code>--</code> starts a comment.</p>
        <div className="ide-form">
          <label>Username<input value={user} onChange={(e) => setUser(e.target.value)} data-testid="inj-user" autoComplete="off" spellCheck={false} /></label>
          <label>Password<input type="password" value={pass} onChange={(e) => setPass(e.target.value)} data-testid="inj-pass" autoComplete="off" /></label>
          <Btn primary disabled={busy} onClick={() => void tryLogin()} testId="inj-login">Log in</Btn>
        </div>
        {login ? <div data-testid="inj-result">
          <div className="ide-label">Query the server ran</div><pre className="ide-out">{login.sql}</pre>
          {login.error ? <pre className="ide-err">{login.error}</pre> : login.rows?.values.length ? <p className={login.rows.values.some((v) => v[1] === "admin") && pass !== "password" ? "ide-bad" : "ide-ok"}>{login.rows.values.some((v) => v[1] === "admin") && pass !== "password" ? "Logged in as ADMIN without the password. Everything after -- was ignored, so the password check never ran." : `Logged in as ${String(login.rows.values[0][1])}.`}</p> : <p className="ide-bad">Login failed: wrong username or password.</p>}
        </div> : null}
        <h3>2 · Fix it</h3>
        <p>Rewrite the query with <code>?</code> placeholders. The database then receives the username and hash separately as data, never as SQL, so quotes and <code>--</code> lose their power. This is a parameterised query (prepared statement).</p>
        <div className="ide-editor-box"><CodeEditor value={fix} onChange={setFix} lang="sql" label="Login query" testId="inj-fix" rows={4} /></div>
        <div className="ide-actions"><Btn icon="check" primary disabled={busy} onClick={() => void testFix()} testId="inj-test-fix">Test my fix</Btn></div>
        {fixResult ? <div data-testid="inj-fix-result"><pre className={fixResult.ok ? "ide-out" : "ide-err"}>{fixResult.lines.join("\n")}</pre>{fixResult.ok ? <p className="ide-ok">Fixed. {progress.has("sql:injection-exploited") ? "You broke in and then closed the hole: exactly what a penetration tester reports." : "Now try part 1 to see the attack you just blocked."}</p> : null}</div> : null}
        <p className="ide-muted">Only ever test systems you own or have written permission to test.</p>
      </div>
    </>;
    return <div className="ide-panel" data-testid="sql-panel"><IdeLayout title="Database" explorer={explorer} main={main} /></div>;
  }

  const main = <>
    <DocHead crumbs={mode === "free" ? ["school.db", "query.sql"] : ["Exercises", ex.title]} meta={mode === "free" ? [`SQLite · sql.js ${SQLJS_VERSION}`] : [ex.level, ex.ordered ? "Order matters" : "Any order"]}>
      {mode === "exercises" ? <Btn icon="check" primary disabled={busy} onClick={() => void run(true)} testId="sql-check">{busy ? "Running…" : "Run and check"}</Btn> : null}
      <Btn icon="play" primary={mode === "free"} disabled={busy} onClick={() => void run(false)} testId="sql-run">{busy && mode === "free" ? "Running…" : "Run"}</Btn>
      <Btn icon="reset" title="Reset the query" onClick={() => { const n = { ...texts }; delete n[key]; setTexts(n); setOut(null); }} />
    </DocHead>
    {mode === "exercises" ? <div className="ide-brief"><p>{ex.brief}</p><p className="ide-muted">{ex.why}</p></div> : null}
    <EditorTabs files={[{ id: "q", label: mode === "free" ? "query.sql" : `${ex.id}.sql` }]} active="q" right={<span className="ide-muted">Every run starts from a fresh copy of school.db</span>} />
    <CodeEditor value={text} onChange={(v) => setTexts({ ...texts, [key]: v })} lang="sql" label="SQL query" testId="sql-editor" onRun={() => void run(mode === "exercises")} fill />
  </>;

  const bottom = <>
    <PanelTabs label="Results" value="results" onChange={() => undefined} tabs={[{ id: "results", label: "Results" }]}
      right={out && !out.error ? <span className="ide-muted">{out.results.at(-1) ? `${out.results.at(-1)!.values.length} rows` : `${out.changed} changed`}</span> : null} />
    <div className="ide-bottom-body">
      {out ? <div aria-live="polite" data-testid="sql-results">
        {out.error ? <pre className="ide-err">Error: {out.error}</pre> : null}
        {out.verdict ? out.verdict.ok ? <p className="ide-ok" data-testid="sql-pass">Correct: your rows match the expected answer.</p> : <p className="ide-bad">Not yet. {out.verdict.why}</p> : null}
        {out.results.map((r, i) => <Table key={i} r={r} />)}
        {!out.error && !out.results.length ? <p className="ide-muted">Done. {out.changed} row{out.changed === 1 ? "" : "s"} changed.</p> : null}
      </div> : <p className="ide-muted">{busy ? "Running…" : "Run a query (Ctrl+Enter) to see its rows here."}</p>}
    </div>
  </>;

  return <div className="ide-panel" data-testid="sql-panel"><IdeLayout title="Database" explorer={explorer} main={main} bottom={bottom} bottomHeight={42} /></div>;
}
