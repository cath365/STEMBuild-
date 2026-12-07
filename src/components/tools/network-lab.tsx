"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";

// The 3D equipment view (and three.js) loads only when someone switches to it.
const Network3D = dynamic(() => import("@/components/tools/network-3d").then((m) => m.Network3D), { ssr: false, loading: () => <p className="small muted" role="status">Loading the 3D view…</p> });
import { SCENARIOS, configIssues, effective, forward, maskToPrefix, prefixToMask, resolveName, runCommand, stormDomains, type Device, type Endpoint, type Net } from "@/lib/equipment/network";
import { TrainingPanel } from "@/components/tools/training-panel";

const ICON: Record<Device["kind"], string> = { pc: "▭", server: "▤", switch: "⇄", router: "⛭" };
const COLOUR: Record<Device["kind"], string> = { pc: "#1f6fd1", server: "#7e3fb8", switch: "#2e8b57", router: "#d97706" };

function parsePrefix(text: string) {
  const t = text.trim().replace(/^\//, "");
  if (/^\d{1,2}$/.test(t) && Number(t) <= 32) return Number(t);
  return maskToPrefix(t);
}

export function NetworkLab() {
  const [scenarioId, setScenarioId] = useState(SCENARIOS[0].id);
  const scenario = SCENARIOS.find((s) => s.id === scenarioId)!;
  const [nets, setNets] = useState<Record<string, Net>>(() => Object.fromEntries(SCENARIOS.map((s) => [s.id, structuredClone(s.net)])));
  const net = nets[scenarioId];
  const [selected, setSelected] = useState<string>(net.devices[0].id);
  const [history, setHistory] = useState<Record<string, string>>({});
  const [cmd, setCmd] = useState("ping ");
  const [cableFrom, setCableFrom] = useState<string | null>(null);
  const [solved, setSolved] = useState<ReadonlySet<string>>(new Set());
  const [used, setUsed] = useState<ReadonlySet<string>>(new Set());
  const [view3d, setView3d] = useState(false);
  const [pendingPort, setPendingPort] = useState<Endpoint | null>(null);
  const [ping, setPing] = useState<{ seq: number; devices: string[]; ok: boolean } | null>(null);

  const eff = useMemo(() => effective(net), [net]);
  const goals = scenario.goals.map((g) => ({ label: g.label, ok: g.check(net) }));
  const issues = useMemo(() => configIssues(net), [net]);
  const storm = useMemo(() => stormDomains(net).storms.size > 0, [net]);
  const device = net.devices.find((d) => d.id === selected) ?? net.devices[0];
  const effDevice = eff.net.devices.find((d) => d.id === device.id)!;

  const update = (fn: (n: Net) => void) => {
    const next = structuredClone(net);
    fn(next);
    setNets({ ...nets, [scenarioId]: next });
    if (scenario.goals.every((g) => g.check(next))) setSolved((s) => new Set([...s, scenarioId]));
  };
  const setDevice = (patch: Partial<Device>) => update((n) => Object.assign(n.devices.find((d) => d.id === device.id)!, patch));
  const setIface = (name: string, patch: Record<string, unknown>) => update((n) => Object.assign(n.devices.find((d) => d.id === device.id)!.ifaces.find((i) => i.name === name)!, patch));

  function run(line: string) {
    const out = runCommand(net, device.id, line);
    const key = `${scenarioId}:${device.id}`;
    setHistory((h) => ({ ...h, [key]: line.trim() === "clear" ? "" : `${h[key] ?? ""}$ ${line}\n${out}\n\n`.slice(-6000) }));
    const target = line.trim().match(/^ping\s+(\S+)/)?.[1];
    if (target) {
      const name = resolveName(eff, device.id, target);
      if (name.ok) {
        const r = forward(eff, device.id, name.ip);
        const dest = eff.net.devices.find((d) => d.ifaces.some((i) => i.ip === name.ip));
        const routers = r.hops.map((h) => h.router);
        setPing((p) => ({ seq: (p?.seq ?? 0) + 1, devices: [device.id, ...routers, ...(r.ok && dest ? [dest.id] : [])], ok: r.ok }));
      }
    }
    const word = line.trim().split(/\s+/)[0];
    if (word) setUsed((u) => new Set([...u, word]));
  }

  function clickPort(e: Endpoint) {
    const busy = (x: Endpoint) => net.links.some((l) => (l.a.dev === x.dev && l.a.iface === x.iface) || (l.b.dev === x.dev && l.b.iface === x.iface));
    if (!pendingPort) { if (busy(e)) { const l = net.links.find((k) => (k.a.dev === e.dev && k.a.iface === e.iface) || (k.b.dev === e.dev && k.b.iface === e.iface))!; if (window.confirm(`Unplug the cable from ${e.iface}?`)) update((n) => { n.links = n.links.filter((k) => k.id !== l.id); }); return; } setPendingPort(e); return; }
    if (pendingPort.dev === e.dev) { setPendingPort(e.iface === pendingPort.iface ? null : e); return; }
    if (busy(e)) { setPendingPort(null); return; }
    const from = pendingPort;
    update((n) => { n.links.push({ id: `l${Date.now().toString(36)}`, a: from, b: e }); });
    setPendingPort(null);
  }

  function clickDevice(id: string) {
    if (cableFrom && cableFrom !== id) {
      update((n) => {
        const free = (devId: string) => { const d = n.devices.find((x) => x.id === devId)!; return d.ifaces.find((i) => !n.links.some((l) => (l.a.dev === devId && l.a.iface === i.name) || (l.b.dev === devId && l.b.iface === i.name))); };
        const a = free(cableFrom), b = free(id);
        if (a && b) n.links.push({ id: `l${Date.now().toString(36)}`, a: { dev: cableFrom, iface: a.name }, b: { dev: id, iface: b.name } });
      });
      setCableFrom(null);
      return;
    }
    setSelected(id);
  }

  const key = `${scenarioId}:${device.id}`;
  const isHost = device.kind === "pc" || device.kind === "server";
  const steps = SCENARIOS.map((s, i) => ({ id: s.id, title: `${i + 1}. ${s.title}`, task: s.story, realLife: s.hint, done: solved.has(s.id) }));

  return <div className="eq-layout">
    <div className="eq-main">
      <section className="card stack">
        <div className="calc-head"><h2>Scenario</h2>
          <select className="select" value={scenarioId} onChange={(e) => { setScenarioId(e.target.value); setSelected(SCENARIOS.find((s) => s.id === e.target.value)!.net.devices[0].id); setCableFrom(null); }} aria-label="Scenario">
            {SCENARIOS.map((s, i) => <option key={s.id} value={s.id}>{i + 1}. {s.title}{solved.has(s.id) ? " ✓" : ""}</option>)}
          </select></div>
        <p>{scenario.story}</p>
        <ul className="eq-issues">{goals.map((g) => <li key={g.label} className={g.ok ? "pass" : "error"}><strong>{g.ok ? "PASS" : "TODO"}:</strong> {g.label}</li>)}</ul>
        <details><summary className="small">Hint</summary><p className="small">{scenario.hint}</p></details>
        <div className="inline"><button type="button" className="btn" onClick={() => { setNets({ ...nets, [scenarioId]: structuredClone(scenario.net) }); setHistory({}); }}>Reset scenario</button></div>
      </section>

      <section className="eq-instrument" aria-label="Network topology">
        <div className="calc-head"><h2>Topology</h2>
          <div className="inline">
            <div className="ms-viewswitch" role="group" aria-label="Topology view">
              <button type="button" aria-pressed={!view3d} className={!view3d ? "active" : ""} onClick={() => setView3d(false)}>2D</button>
              <button type="button" aria-pressed={view3d} className={view3d ? "active" : ""} onClick={() => setView3d(true)}>3D equipment</button>
            </div>
            <button type="button" className="eq-key" aria-pressed={!!cableFrom} onClick={() => setCableFrom(cableFrom ? null : device.id)}>{cableFrom ? "Click a device to connect…" : `Add cable from ${device.label}`}</button>
          </div></div>
        {storm ? <p role="alert" style={{ color: "#ff8a80" }} className="small">⚠ Broadcast storm: the switches are forwarding frames round a loop forever. All traffic in that network is failing.</p> : null}
        {view3d ? <Network3D net={net} selected={device.id} pendingPort={pendingPort} storm={storm} ping={ping} onSelectDevice={(id) => setSelected(id)} onClickPort={clickPort} /> : null}
        <svg style={view3d ? { display: "none" } : undefined} viewBox="0 0 640 380" className="eq-svg" role="img" aria-label={`Network with ${net.devices.length} devices and ${net.links.length} cables`}>
          {net.links.map((l) => {
            const a = net.devices.find((d) => d.id === l.a.dev)!, b = net.devices.find((d) => d.id === l.b.dev)!;
            const sameDup = net.links.filter((x) => (x.a.dev === l.a.dev && x.b.dev === l.b.dev) || (x.a.dev === l.b.dev && x.b.dev === l.a.dev));
            const off = sameDup.length > 1 ? (sameDup.indexOf(l) - 0.5) * 18 : 0;
            return <g key={l.id}>
              <line x1={a.x} y1={a.y + off} x2={b.x} y2={b.y + off} stroke={storm && a.kind === "switch" && b.kind === "switch" ? "#ff5c5c" : "#7aa7d9"} strokeWidth={3} />
              <text x={(a.x * 0.8 + b.x * 0.2)} y={(a.y * 0.8 + b.y * 0.2) + off - 4} fill="#c4cfda" fontSize={10}>{l.a.iface}</text>
              <text x={(a.x * 0.2 + b.x * 0.8)} y={(a.y * 0.2 + b.y * 0.8) + off - 4} fill="#c4cfda" fontSize={10}>{l.b.iface}</text>
            </g>;
          })}
          {net.devices.map((d) => {
            const e = eff.net.devices.find((x) => x.id === d.id)!;
            return <g key={d.id} role="button" tabIndex={0} aria-label={`${d.label}${d.id === device.id ? " (selected)" : ""}`} style={{ cursor: "pointer" }}
              onClick={() => clickDevice(d.id)} onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); clickDevice(d.id); } }}>
              <rect x={d.x - 52} y={d.y - 26} width={104} height={52} rx={8} fill="#0f1720" stroke={d.id === device.id ? "#ffd60a" : COLOUR[d.kind]} strokeWidth={d.id === device.id ? 3 : 2} />
              <text x={d.x} y={d.y - 6} textAnchor="middle" fill="#fff" fontSize={12}>{ICON[d.kind]} {d.label.length > 14 ? `${d.label.slice(0, 13)}…` : d.label}</text>
              <text x={d.x} y={d.y + 12} textAnchor="middle" fill="#9fb3c8" fontSize={10}>{d.kind === "switch" ? `STP ${d.stp ? "on" : "OFF"}` : e.ifaces.filter((i) => i.ip).map((i) => `${i.ip}/${i.prefix}`).join(" ").slice(0, 22) || "no address"}</text>
            </g>;
          })}
        </svg>
        {eff.notes.length ? <ul className="small">{eff.notes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
      </section>

      <section className="card stack" aria-labelledby="cfg-title">
        <div className="calc-head"><h2 id="cfg-title">{ICON[device.kind]} {device.label} settings</h2><span className="badge">{device.kind}</span></div>
        {isHost ? <>
          {device.ifaces.map((i) => <div key={i.name} className="calc-grid">
            <label className="field"><span>{i.name} addressing</span><select className="select" value={i.dhcp ? "dhcp" : "static"} onChange={(e) => setIface(i.name, e.target.value === "dhcp" ? { dhcp: true, ip: undefined } : { dhcp: false, ip: effDevice.ifaces.find((x) => x.name === i.name)?.ip ?? "", prefix: 24 })}><option value="static">Static</option><option value="dhcp">DHCP (automatic)</option></select></label>
            {!i.dhcp ? <>
              <label className="field"><span>IP address</span><input className="input" value={i.ip ?? ""} onChange={(e) => setIface(i.name, { ip: e.target.value.trim() })} /></label>
              <label className="field"><span>Subnet mask or /prefix</span><input className="input" defaultValue={prefixToMask(i.prefix ?? 24)} key={`${scenarioId}-${device.id}-${i.prefix}`} onBlur={(e) => { const p = parsePrefix(e.target.value); if (p !== null) setIface(i.name, { prefix: p }); }} /></label>
            </> : <div className="calc-result"><span>Leased address</span><strong>{effDevice.ifaces.find((x) => x.name === i.name)?.ip ?? "none"}</strong></div>}
          </div>)}
          {!device.ifaces.some((i) => i.dhcp) ? <div className="calc-grid">
            <label className="field"><span>Default gateway</span><input className="input" value={device.gateway ?? ""} placeholder="none" onChange={(e) => setDevice({ gateway: e.target.value.trim() || undefined })} /></label>
            <label className="field"><span>DNS server</span><input className="input" value={device.dns ?? ""} placeholder="none" onChange={(e) => setDevice({ dns: e.target.value.trim() || undefined })} /></label>
          </div> : null}
          {device.dnsRecords ? <p className="small">This server runs DNS: {Object.entries(device.dnsRecords).map(([n, ip]) => `${n} → ${ip}`).join(", ")}</p> : null}
        </> : null}
        {device.kind === "switch" ? <>
          <label className="ms-check"><input type="checkbox" checked={!!device.stp} onChange={(e) => setDevice({ stp: e.target.checked })} /> Spanning Tree Protocol (STP)</label>
          <div className="eq-ladder-edit">{device.ifaces.map((i) => {
            const link = net.links.find((l) => (l.a.dev === device.id && l.a.iface === i.name) || (l.b.dev === device.id && l.b.iface === i.name));
            const peer = link ? (link.a.dev === device.id ? link.b : link.a) : null;
            return <label key={i.name} className="badge">{i.name} VLAN <input type="number" min={1} max={4094} value={i.vlan ?? 1} style={{ width: 56 }} onChange={(e) => setIface(i.name, { vlan: Math.max(1, Math.min(4094, Number(e.target.value))) })} /> {peer ? `→ ${net.devices.find((d) => d.id === peer.dev)?.label}` : "(empty)"}</label>;
          })}</div>
        </> : null}
        {device.kind === "router" ? <>
          {device.ifaces.map((i) => <div key={i.name} className="calc-grid">
            <label className="field"><span>{i.name} IP</span><input className="input" value={i.ip ?? ""} onChange={(e) => setIface(i.name, { ip: e.target.value.trim() })} /></label>
            <label className="field"><span>{i.name} mask</span><input className="input" defaultValue={prefixToMask(i.prefix ?? 24)} key={`${scenarioId}-${device.id}-${i.name}-${i.prefix}`} onBlur={(e) => { const p = parsePrefix(e.target.value); if (p !== null) setIface(i.name, { prefix: p }); }} /></label>
          </div>)}
          {device.acl?.length ? <><h3 className="small">Access control list (checked top to bottom)</h3><ul className="eq-issues">{device.acl.map((r, k) => <li key={k} className={r.action === "deny" ? "error" : "pass"}>
            {k + 1}. {r.action.toUpperCase()} {r.proto} from {r.src}/{r.srcPrefix} in on {r.iface}{" "}
            <button type="button" className="btn" onClick={() => setDevice({ acl: device.acl!.map((x, j) => (j === k ? { ...x, action: x.action === "deny" ? "permit" : "deny" } : x)) })}>Make it {r.action === "deny" ? "PERMIT" : "DENY"}</button>{" "}
            <button type="button" className="btn" onClick={() => setDevice({ acl: device.acl!.filter((_, j) => j !== k) })}>Delete</button>
          </li>)}</ul></> : null}
          {device.dhcp ? <><h3 className="small">DHCP server on {device.dhcp.iface}</h3><div className="calc-grid">
            {(["start", "end", "gateway", "dns"] as const).map((k) => <label key={k} className="field"><span>Pool {k}</span><input className="input" value={device.dhcp![k]} onChange={(e) => setDevice({ dhcp: { ...device.dhcp!, [k]: e.target.value.trim() } })} /></label>)}
          </div></> : null}
          {device.routes?.length ? <p className="small">Static routes: {device.routes.map((r) => `${r.net}/${r.prefix} via ${r.via}`).join("; ")}</p> : <p className="small muted">No static routes: this router only knows its directly connected networks.</p>}
        </> : null}
        <div className="inline">
          {net.links.filter((l) => l.a.dev === device.id || l.b.dev === device.id).map((l) => {
            const peer = l.a.dev === device.id ? l.b : l.a;
            return <button key={l.id} type="button" className="btn" onClick={() => update((n) => { n.links = n.links.filter((x) => x.id !== l.id); })}>Unplug {l.a.dev === device.id ? l.a.iface : l.b.iface} ↔ {net.devices.find((d) => d.id === peer.dev)?.label} {peer.iface}</button>;
          })}
        </div>
        {issues.length ? <ul className="eq-issues">{issues.map((i) => <li key={i.device + i.message} className="warning"><strong>{i.device}:</strong> {i.message}</li>)}</ul> : null}
      </section>

      {isHost ? <section className="eq-instrument" aria-labelledby="term-title">
        <div className="calc-head"><h2 id="term-title">Terminal: {device.label}</h2><span className="eq-badge">bash</span></div>
        <pre className="eq-code" style={{ minHeight: 160, maxHeight: 320 }} aria-live="polite">{history[key] || "Type help for commands. Try: ping, traceroute, nslookup, ip addr, ip route, ip neigh, dhclient"}</pre>
        <form className="eq-controls" onSubmit={(e) => { e.preventDefault(); if (cmd.trim()) run(cmd); setCmd(""); }}>
          <label className="field" style={{ flex: 1 }}><span className="sr-only">Command</span><input className="input" value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="ping 192.168.10.50" style={{ fontFamily: "var(--ds-mono)" }} autoComplete="off" spellCheck={false} /></label>
          <button className="eq-key on">Run</button>
          {["ip addr", "ip route", "ping -c 2 ", "traceroute "].map((c) => <button key={c} type="button" className="eq-key" onClick={() => (c.endsWith(" ") ? setCmd(c) : run(c))}>{c.trim()}</button>)}
        </form>
      </section> : <p className="small muted card">Select a PC or server to open its terminal.</p>}
    </div>
    <TrainingPanel title="Troubleshoot real networks" intro="Eight faults that network technicians meet every week. Diagnose with the same commands you would use on a real machine, then fix the configuration." steps={[
      ...steps,
      { id: "tools", title: "Use the full toolkit", task: "Use ping, traceroute, nslookup and ip at least once each.", realLife: "Work bottom-up: is the cable plugged in (ip addr), can I reach my gateway (ping), where does it stop (traceroute), is it DNS (nslookup)?", done: ["ping", "traceroute", "nslookup", "ip"].every((w) => used.has(w)) },
    ]} safety={["Only scan, ping or test networks you own or have written permission to test.", "Change one thing at a time and write down what you changed, so you can undo it.", "Unplugging cables in a live network can disconnect other people: warn them first."]} />
  </div>;
}
