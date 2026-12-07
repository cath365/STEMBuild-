"use client";

import { useEffect, useRef, useState } from "react";
import { Broker, RADIOS, NODE_POWER, batteryLifeDays, linkBudget, loraTimeOnAirMs, nodeSketch, onTheWire, stepFarm, topicMatches, validFilter, type BrokerConfig, type Client, type FarmState, type Node, type RadioKind } from "@/lib/equipment/iot";
import { mulberry32 } from "@/lib/equipment/random";
import { TrainingPanel, downloadText } from "@/components/tools/training-panel";

type LogEntry = { id: number; t: number; kind: "pub" | "lost" | "retry" | "deliver" | "reject" | "rule"; text: string };
type NodeStats = { sent: number; lost: number; recent: boolean[] };
type View = {
  farm: FarmState;
  log: LogEntry[];
  latest: Record<string, { payload: string; t: number }>;
  wire: string[];
  series: { t: number; moisture: number; pump: boolean }[];
  nodeStats: Record<string, NodeStats>;
  tick: number;
  done: ReadonlySet<string>;
};

const NODE_PASS = "node-pass";
const DEFAULT_NODES: Node[] = [
  { id: "soil1", label: "Soil moisture node (field)", radio: "wifi", distanceM: 25, walls: 1, sf: 7, intervalS: 300, qos: 0, batteryMah: 3000, topic: "farm/soil1/moisture" },
  { id: "tank1", label: "Water tank level node", radio: "lora", distanceM: 800, walls: 0, sf: 9, intervalS: 600, qos: 0, batteryMah: 3000, topic: "farm/tank1/level" },
];
const fmtTime = (t: number) => { const h = Math.floor(t / 3600) % 24, m = Math.floor(t / 60) % 60; return `D${Math.floor(t / 86400) + 1} ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`; };

function initialView(): View {
  return { farm: { t: 6 * 3600, moisture: 32, tankPct: 70, pumpOn: false, temperature: 17, stats: { sent: 0, lost: 0, retries: 0 } }, log: [], latest: {}, wire: [], series: [], nodeStats: {}, tick: 0, done: new Set() };
}

export function IotSandbox() {
  const [nodes, setNodes] = useState<Node[]>(DEFAULT_NODES);
  const [cfg, setCfg] = useState<BrokerConfig>({ tls: false, requireAuth: false, acl: false });
  const [filters, setFilters] = useState<string[]>([]);
  const [newFilter, setNewFilter] = useState("farm/soil1/moisture");
  const [rule, setRule] = useState({ enabled: false, topic: "farm/soil1/moisture", below: 25, above: 35, publishTopic: "farm/pump/cmd" });
  const [speed, setSpeed] = useState(60);
  const [running, setRunning] = useState(true);
  const [view, setView] = useState<View>(initialView);
  const [selected, setSelected] = useState("soil1");
  const broker = useRef<Broker | null>(null);
  const live = useRef({ nodes, cfg, filters, rule, speed });
  const logId = useRef(1);
  // The broker is mutable, so every change goes through `commit`: read the latest view, apply the
  // change exactly once, then publish the new view to React. (State updaters may run twice.)
  const viewRef = useRef(view);
  const commit = (fn: (v: View) => View) => { const next = fn(viewRef.current); viewRef.current = next; setView(next); };

  // Rebuild the broker whenever its security settings, nodes or subscriptions change (clients reconnect).
  useEffect(() => {
    live.current = { nodes, cfg, filters, rule, speed };
    const b = new Broker(cfg, Object.fromEntries([...nodes.map((n) => [n.id, NODE_PASS]), ["automation", NODE_PASS], ["dashboard", NODE_PASS], ["pump", NODE_PASS]]));
    const old = broker.current;
    if (old) for (const [topic, msg] of old.retained) b.retained.set(topic, { ...msg, tls: cfg.tls });
    for (const n of nodes) b.connect({ id: n.id, username: n.id, password: NODE_PASS, subscriptions: [], allowPublish: [`farm/${n.id}/#`] });
    b.connect({ id: "automation", username: "automation", password: NODE_PASS, subscriptions: [{ filter: rule.topic, qos: 1 }], allowPublish: [rule.publishTopic] });
    b.connect({ id: "pump", username: "pump", password: NODE_PASS, subscriptions: [{ filter: "farm/pump/cmd", qos: 1 }], allowPublish: ["farm/pump/#"] });
    b.connect({ id: "dashboard", username: "dashboard", password: NODE_PASS, subscriptions: filters.filter(validFilter).map((f) => ({ filter: f, qos: 1 as const })), allowPublish: [] });
    broker.current = b;
  }, [nodes, cfg, filters, rule, speed]);

  const add = (v: View, kind: LogEntry["kind"], text: string): View => ({ ...v, log: [{ id: logId.current++, t: v.farm.t, kind, text }, ...v.log].slice(0, 120) });

  /** Apply deliveries from one publish: dashboard tiles, the automation rule, the pump. */
  function deliver(v: View, deliveries: ReturnType<Broker["publish"]> & { ok: true }): View {
    let out = v;
    const { rule: r } = live.current;
    for (const d of deliveries.deliveries) {
      if (d.to === "dashboard") {
        out = { ...out, latest: { ...out.latest, [d.msg.topic]: { payload: d.msg.payload, t: d.msg.t } } };
        const flags = ["sub", ...(/[+#]/.test(d.filter) ? ["wildcard"] : [])];
        out = { ...out, done: new Set([...out.done, ...flags]) };
      }
      if (d.to === "pump") {
        const on = d.msg.payload === "ON";
        if (on !== out.farm.pumpOn) out = add({ ...out, farm: { ...out.farm, pumpOn: on } }, "deliver", `Pump switched ${on ? "ON" : "OFF"} by ${d.msg.from}`);
      }
      if (d.to === "automation" && r.enabled) {
        const value = Number(d.msg.payload);
        const want = value < r.below ? "ON" : value > r.above ? "OFF" : null;
        if (want && (want === "ON") !== out.farm.pumpOn) {
          const res = broker.current!.publish("automation", r.publishTopic, want, 1, false, out.farm.t);
          out = add(out, "rule", `Rule: ${d.msg.topic} = ${value} → publish ${r.publishTopic} ${want}`);
          if (res.ok) out = deliver(out, res);
          if (want === "ON") out = { ...out, done: new Set([...out.done, "automate"]) };
        }
      }
    }
    return out;
  }

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => commit((v0) => {
      const b = broker.current;
      if (!b) return v0;
      const { nodes: ns, speed: sp } = live.current;
      const dt = sp / 2;   // the interval runs twice a second
      let v: View = { ...v0, farm: stepFarm(v0.farm, dt), tick: v0.tick + 1 };
      const rng = mulberry32(v.tick * 7919 + 17);
      for (const n of ns) {
        const due = Math.floor(v.farm.t / n.intervalS) > Math.floor(v0.farm.t / n.intervalS);
        if (!due) continue;
        const payload = n.id.startsWith("tank") ? v.farm.tankPct.toFixed(0) : v.farm.moisture.toFixed(1);
        const { per } = linkBudget(n.radio, n.distanceM, n.walls, n.sf);
        let delivered = rng() >= per, attempts = 1;
        while (!delivered && n.qos === 1 && attempts < 4) { attempts++; v = add(v, "retry", `${n.id}: no PUBACK, retrying (attempt ${attempts})`); delivered = rng() >= per; }
        const stats = v.nodeStats[n.id] ?? { sent: 0, lost: 0, recent: [] };
        const recent = [...stats.recent, delivered].slice(-10);
        v = { ...v, nodeStats: { ...v.nodeStats, [n.id]: { sent: stats.sent + 1, lost: stats.lost + (delivered ? 0 : 1), recent } } };
        // Link quality milestones: once the link was bad, then made good.
        const lossRate = recent.filter((x) => !x).length / recent.length;
        if (recent.length >= 5 && lossRate >= 0.3) v = { ...v, done: new Set([...v.done, "weak"]) };
        if (v.done.has("weak") && recent.length >= 5 && lossRate <= 0.1 && recent.slice(-5).every(Boolean)) v = { ...v, done: new Set([...v.done, "fixed"]) };
        if (attempts > 1 && delivered) v = { ...v, done: new Set([...v.done, "qos"]) };
        if (!delivered) { v = add(v, "lost", `${n.id} → ${n.topic} = ${payload} LOST (${(per * 100).toFixed(0)} % packet loss on this link)`); continue; }
        const res = b.publish(n.id, n.topic, payload, n.qos, false, v.farm.t);
        if (!res.ok) { v = add(v, "reject", `${n.id}: ${res.reason}`); continue; }
        v = add(v, "pub", `${n.id} → ${n.topic} = ${payload}${attempts > 1 ? ` (after ${attempts} tries)` : ""}`);
        v = { ...v, wire: [onTheWire(b.log[b.log.length - 1]), ...v.wire].slice(0, 6) };
        v = deliver(v, res);
      }
      v = { ...v, series: [...v.series, { t: v.farm.t, moisture: v.farm.moisture, pump: v.farm.pumpOn }].slice(-240) };
      return v;
    }), 500);
    return () => clearInterval(id);
    // commit only touches refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  const mark = (...ids: string[]) => commit((v) => ({ ...v, done: new Set([...v.done, ...ids]) }));
  const node = nodes.find((n) => n.id === selected) ?? nodes[0];
  const setNode = (patch: Partial<Node>) => {
    const updated = { ...node, ...patch };
    setNodes((ns) => ns.map((n) => (n.id === node.id ? updated : n)));
    if (batteryLifeDays(updated.radio, updated.intervalS, updated.batteryMah, 20, updated.sf).days >= 365) mark("battery");
  };
  const budget = linkBudget(node.radio, node.distanceM, node.walls, node.sf);
  const life = batteryLifeDays(node.radio, node.intervalS, node.batteryMah, 20, node.sf);

  function addFilter() {
    const f = newFilter.trim();
    if (!validFilter(f) || filters.includes(f)) return;
    setFilters([...filters, f]);
    // New subscriptions receive matching retained messages straight away, as on a real broker.
    const hits = [...(broker.current?.retained.values() ?? [])].filter((m) => topicMatches(f, m.topic));
    if (hits.length) commit((v) => ({ ...add(v, "deliver", `Retained message delivered on subscribe: ${hits.map((m) => `${m.topic} = ${m.payload}`).join(", ")}`), latest: { ...v.latest, ...Object.fromEntries(hits.map((m) => [m.topic, { payload: m.payload, t: m.t }])) }, done: new Set([...v.done, "retain"]) }));
  }
  function publishRetained() {
    const b = broker.current;
    if (!b) return;
    commit((v) => {
      const res = b.publish("pump", "farm/pump/status", "online", 1, true, v.farm.t);
      return res.ok ? deliver(add(v, "pub", "pump → farm/pump/status = online (RETAINED)"), res) : add(v, "reject", res.reason);
    });
  }
  function intruder() {
    const b = broker.current;
    if (!b) return;
    const intruderClient: Client = { id: "intruder", subscriptions: [], allowPublish: ["#"] };
    const conn = b.connect(intruderClient);
    if (!conn.ok) { commit((v) => add(v, "reject", `Intruder refused: ${conn.reason}`)); if (cfg.tls && cfg.requireAuth && cfg.acl) mark("secure"); return; }
    commit((v) => {
      const res = b.publish("intruder", "farm/pump/cmd", "OFF", 0, false, v.farm.t);
      return res.ok ? deliver(add(v, "reject", "⚠ An unknown client switched your pump OFF. Your broker accepts anyone: add authentication and ACLs."), res) : add(v, "reject", `Intruder: ${res.reason}`);
    });
    b.clients.delete("intruder");
  }

  const pts = view.series;
  const chart = pts.length > 1 ? (() => {
    const w = 640, h = 140, t0 = pts[0].t, t1 = pts[pts.length - 1].t;
    const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * w, y = (m: number) => h - (m / 45) * (h - 10);
    return <svg viewBox={`0 0 ${w} ${h + 16}`} className="eq-svg" role="img" aria-label="Soil moisture over time with pump periods">
      {pts.map((p, i) => (p.pump && i ? <rect key={i} x={x(pts[i - 1].t)} y={0} width={Math.max(1, x(p.t) - x(pts[i - 1].t))} height={h} fill="#1f6fd1" opacity={0.25} /> : null))}
      {rule.enabled ? <><line x1={0} x2={w} y1={y(rule.below)} y2={y(rule.below)} stroke="#ffb347" strokeDasharray="4 3" /><line x1={0} x2={w} y1={y(rule.above)} y2={y(rule.above)} stroke="#ffb347" strokeDasharray="4 3" /></> : null}
      <path d={pts.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.moisture).toFixed(1)}`).join("")} fill="none" stroke="#7dff9b" strokeWidth={2} />
      <text x={4} y={h + 13} fill="#c4cfda" fontSize={11}>{fmtTime(t0)}</text><text x={w - 4} y={h + 13} fill="#c4cfda" fontSize={11} textAnchor="end">{fmtTime(t1)}</text>
      <text x={4} y={12} fill="#7dff9b" fontSize={11}>soil moisture % (blue = pump running)</text>
    </svg>;
  })() : <p className="small">The chart fills as time runs.</p>;

  const steps = [
    { id: "sub", title: "Subscribe to a topic", task: "Add a dashboard subscription for farm/soil1/moisture and watch readings arrive.", realLife: "MQTT is publish/subscribe: devices never talk to the dashboard directly, only to topics on the broker.", done: view.done.has("sub") },
    { id: "wildcard", title: "Use wildcards", task: "Subscribe with farm/+/moisture or farm/# to get every node at once.", realLife: "'+' matches one topic level, '#' everything below. Good topic design (site/device/measurement) makes systems easy to grow.", done: view.done.has("wildcard") },
    { id: "weak", title: "Break a radio link", task: "Move the soil node far away or add walls until readings start getting lost (≥30 % loss).", realLife: "Most IoT field failures are radio problems: distance, walls, metal tanks, water in leaves.", done: view.done.has("weak") },
    { id: "fixed", title: "Fix the link", task: "Get the link back to near-zero loss: move closer, remove walls, or switch to LoRa with a higher spreading factor.", realLife: "Engineers read RSSI and link margin: aim for 10 dB or more above the receiver's sensitivity.", done: view.done.has("fixed") },
    { id: "qos", title: "Recover lost messages with QoS 1", task: "On a weak link, set QoS 1 and watch a retry deliver a reading that QoS 0 would have lost.", realLife: "QoS 1 means 'at least once': the sender repeats until the broker acknowledges (duplicates are possible).", done: view.done.has("qos") },
    { id: "retain", title: "Use a retained message", task: "Publish the pump's retained 'online' status, then add a new subscription to farm/pump/status: it arrives immediately.", realLife: "Retained messages give new dashboards the last known state without waiting for the next update.", done: view.done.has("retain") },
    { id: "automate", title: "Automate the irrigation", task: "Enable the rule: pump ON below the low threshold, OFF above the high one. Let the soil dry and watch it react.", realLife: "Two thresholds (hysteresis) stop the pump chattering on and off around one value.", done: view.done.has("automate") },
    { id: "battery", title: "Make a node last a year", task: "Choose radio, interval and battery so the selected node runs at least 365 days.", realLife: "Battery nodes sleep almost all the time. Waking less often and using LoRa are the biggest wins.", done: view.done.has("battery") },
    { id: "secure", title: "Secure the broker", task: "Try the intruder first. Then turn on TLS, passwords and ACLs, and try again: it must be refused.", realLife: "Open MQTT brokers on the internet are found and abused within hours. Never deploy one without TLS and authentication.", done: view.done.has("secure") },
    { id: "sketch", title: "Take it to real hardware", task: "Download the ESP32 sketch for your node and run it on a real board with a broker.", realLife: "The same topics and payloads work on a public test broker or your own Mosquitto server.", done: view.done.has("sketch") },
  ];

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="eq-instrument" aria-label="Farm and network">
        <div className="calc-head"><h2>Smart farm · {fmtTime(view.farm.t)}</h2>
          <div className="inline">
            <button type="button" className={running ? "eq-key danger" : "eq-key on"} onClick={() => setRunning(!running)}>{running ? "Pause" : "Run"}</button>
            <label className="field" style={{ margin: 0 }}><span className="sr-only">Speed</span><select className="select" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>{[60, 300, 900].map((s) => <option key={s} value={s}>{s}× time</option>)}</select></label>
          </div></div>
        <div className="eq-display" aria-live="polite">
          <div><span>Soil moisture</span><strong>{view.farm.moisture.toFixed(1)} %</strong></div>
          <div><span>Tank</span><strong>{view.farm.tankPct.toFixed(0)} %</strong></div>
          <div><span>Pump</span><strong className={view.farm.pumpOn ? undefined : "eq-warn"}>{view.farm.pumpOn ? "RUNNING" : "off"}</strong></div>
          <div><span>Air</span><strong>{view.farm.temperature.toFixed(0)} °C</strong></div>
        </div>
        {chart}
      </section>

      <section className="card stack" aria-labelledby="nodes-title">
        <div className="calc-head"><h2 id="nodes-title">Nodes and radio links</h2>
          <div className="project-area-chips" role="group" aria-label="Node">{nodes.map((n) => <button key={n.id} type="button" className={n.id === node.id ? "chip active" : "chip"} aria-pressed={n.id === node.id} onClick={() => setSelected(n.id)}>{n.label}</button>)}</div></div>
        <div className="calc-grid">
          <label className="field"><span>Radio</span><select className="select" value={node.radio} onChange={(e) => setNode({ radio: e.target.value as RadioKind })}>{(Object.keys(RADIOS) as RadioKind[]).map((r) => <option key={r} value={r}>{RADIOS[r].label}</option>)}</select></label>
          <label className="field"><span>Distance to gateway: {node.distanceM} m</span><input type="range" min={1} max={node.radio === "lora" ? 5000 : 200} value={node.distanceM} onChange={(e) => setNode({ distanceM: Number(e.target.value) })} /></label>
          <label className="field"><span>Walls in the way: {node.walls}</span><input type="range" min={0} max={6} value={node.walls} onChange={(e) => setNode({ walls: Number(e.target.value) })} /></label>
          {node.radio === "lora" ? <label className="field"><span>Spreading factor</span><select className="select" value={node.sf} onChange={(e) => setNode({ sf: Number(e.target.value) })}>{[7, 8, 9, 10, 11, 12].map((sf) => <option key={sf} value={sf}>SF{sf} · {loraTimeOnAirMs(20, sf).toFixed(0)} ms airtime</option>)}</select></label> : null}
          <label className="field"><span>Publish every</span><select className="select" value={node.intervalS} onChange={(e) => setNode({ intervalS: Number(e.target.value) })}>{[60, 300, 600, 900, 1800, 3600].map((s) => <option key={s} value={s}>{s >= 3600 ? `${s / 3600} h` : `${s / 60} min`}</option>)}</select></label>
          <label className="field"><span>QoS</span><select className="select" value={node.qos} onChange={(e) => setNode({ qos: Number(e.target.value) as 0 | 1 })}><option value={0}>0: at most once</option><option value={1}>1: at least once</option></select></label>
          <label className="field"><span>Battery</span><select className="select" value={node.batteryMah} onChange={(e) => setNode({ batteryMah: Number(e.target.value) })}><option value={2500}>2 × AA (2500 mAh)</option><option value={3000}>18650 Li-ion (3000 mAh)</option><option value={6000}>2 × 18650 (6000 mAh)</option></select></label>
        </div>
        <div className="calc-grid">
          <div className="calc-result"><span>Received signal (RSSI)</span><strong>{budget.rssi.toFixed(0)} dBm</strong></div>
          <div className="calc-result"><span>Receiver sensitivity</span><strong>{budget.sensitivity.toFixed(0)} dBm</strong></div>
          <div className={budget.margin < 10 ? "calc-result" : "calc-result strong"}><span>Link margin</span><strong>{budget.margin.toFixed(1)} dB</strong></div>
          <div className="calc-result"><span>Packet loss</span><strong>{(budget.per * 100).toFixed(1)} %</strong></div>
          <div className="calc-result"><span>Average current</span><strong>{life.avgMa.toFixed(2)} mA</strong></div>
          <div className={life.days >= 365 ? "calc-result strong" : "calc-result"}><span>Battery life</span><strong>{life.days >= 730 ? `${(life.days / 365).toFixed(1)} years` : `${life.days.toFixed(0)} days`}</strong></div>
        </div>
        <p className="small muted">{RADIOS[node.radio].note} {NODE_POWER[node.radio].note} Measured: {view.nodeStats[node.id]?.sent ?? 0} sent, {view.nodeStats[node.id]?.lost ?? 0} lost.</p>
        <div className="inline"><button type="button" className="btn" onClick={() => { downloadText(`${node.id}.ino`, nodeSketch(node, { host: "your-broker.local", tls: cfg.tls, user: node.id })); mark("sketch"); }}>⬇ Download ESP32 sketch for this node</button></div>
      </section>

      <section className="card stack" aria-labelledby="dash-title">
        <div className="calc-head"><h2 id="dash-title">Dashboard (MQTT subscriber)</h2></div>
        <div className="eq-ladder-edit">
          <label>Subscribe to <input value={newFilter} onChange={(e) => setNewFilter(e.target.value)} aria-label="Topic filter" style={{ width: 220 }} /></label>
          <button type="button" className="btn" disabled={!validFilter(newFilter.trim())} onClick={addFilter}>Subscribe</button>
          {!validFilter(newFilter.trim()) ? <span className="small" style={{ color: "#f48771" }}>{"Not a valid filter: '#' must be last and alone in its level; '+' must be a whole level."}</span> : null}
        </div>
        {filters.length ? <div className="inline">{filters.map((f) => <span key={f} className="badge">{f} <button type="button" className="kit-clear" aria-label={`Unsubscribe ${f}`} onClick={() => setFilters(filters.filter((x) => x !== f))}>✕</button></span>)}</div> : <p className="small muted">No subscriptions yet: the dashboard receives nothing until it subscribes.</p>}
        <div className="eq-hmi">{Object.entries(view.latest).map(([topic, m]) => <div key={topic} className="eq-hmi-widget"><span className="small">{topic}</span><strong style={{ fontSize: 22 }}>{m.payload}</strong><span className="small muted">{fmtTime(m.t)}</span></div>)}{!Object.keys(view.latest).length ? <span className="small">Tiles appear for each topic received.</span> : null}</div>
      </section>

      <section className="card stack" aria-labelledby="auto-title">
        <h2 id="auto-title">Automation rule</h2>
        <div className="eq-ladder-edit">
          <label><input type="checkbox" checked={rule.enabled} onChange={(e) => setRule({ ...rule, enabled: e.target.checked })} /> Enabled</label>
          <span>When</span><input value={rule.topic} onChange={(e) => setRule({ ...rule, topic: e.target.value })} aria-label="Rule topic" style={{ width: 200 }} />
          <span>is below</span><input type="number" value={rule.below} onChange={(e) => setRule({ ...rule, below: Number(e.target.value) })} aria-label="Low threshold" />
          <span>publish</span><code>{rule.publishTopic} ON</code><span>; above</span><input type="number" value={rule.above} onChange={(e) => setRule({ ...rule, above: Number(e.target.value) })} aria-label="High threshold" /><span>publish OFF</span>
        </div>
        {rule.below >= rule.above ? <p className="small" style={{ color: "#f48771" }}>The ON threshold must be below the OFF threshold, or the pump will chatter.</p> : null}
      </section>

      <section className="eq-instrument" aria-labelledby="sec-title">
        <div className="calc-head"><h2 id="sec-title">Broker security</h2><span className={cfg.tls && cfg.requireAuth && cfg.acl ? "eq-badge ok" : "eq-badge fault"}>{cfg.tls && cfg.requireAuth && cfg.acl ? "Hardened" : "Open"}</span></div>
        <div className="eq-controls">
          <button type="button" className="eq-key" aria-pressed={cfg.tls} onClick={() => setCfg({ ...cfg, tls: !cfg.tls })}>TLS (port 8883)</button>
          <button type="button" className="eq-key" aria-pressed={cfg.requireAuth} onClick={() => setCfg({ ...cfg, requireAuth: !cfg.requireAuth })}>Username + password</button>
          <button type="button" className="eq-key" aria-pressed={cfg.acl} onClick={() => setCfg({ ...cfg, acl: !cfg.acl })}>Topic ACLs</button>
          <button type="button" className="eq-key danger" onClick={intruder}>Simulate an intruder</button>
          <button type="button" className="eq-key" onClick={publishRetained}>Publish retained pump status</button>
        </div>
        <h3 className="small">What an eavesdropper on the Wi-Fi sees</h3>
        <pre className="eq-code" style={{ maxHeight: 120 }}>{view.wire.length ? view.wire.join("\n") : "(nothing captured yet)"}</pre>
      </section>

      <section className="card stack" aria-labelledby="log-title">
        <h2 id="log-title">Broker log</h2>
        <ul className="eq-issues" style={{ maxHeight: 260, overflow: "auto" }}>{view.log.map((e) => <li key={e.id} className={e.kind === "lost" || e.kind === "reject" ? "error" : e.kind === "retry" ? "warning" : e.kind === "rule" ? "tip" : "pass"}><code className="small">{fmtTime(e.t)}</code> {e.text}</li>)}</ul>
      </section>
    </div>
    <TrainingPanel title="Build a connected farm" intro="Connect sensors over real radio links to an MQTT broker, build a dashboard, automate irrigation, make a node last a year, and lock the system down." steps={steps}
      safety={["Pumps and valves controlled over a network need a local fail-safe (float switch, timer) in case messages stop arriving.", "Never leave a broker open to the internet without TLS and authentication.", "Mains-powered pumps must be wired by a qualified electrician; the microcontroller only drives a properly rated relay or contactor."]} />
  </div>;
}
