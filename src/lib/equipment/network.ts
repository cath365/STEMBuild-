// Network lab: hosts, switches with VLANs and STP, routers with static routes, ACLs and DHCP, and
// servers with DNS. Packets are routed hop by hop the way real IPv4 networks work:
//   host: same subnet? → ARP for the destination; otherwise ARP for the default gateway
//   switch: forwards within one VLAN; a loop without STP becomes a broadcast storm
//   router: inbound ACL, TTL − 1, longest-prefix match over connected networks and static routes
// and the reply must find its own way back. Command output imitates standard Linux tools
// (iputils ping, traceroute, nslookup, iproute2) so it looks the same on a real machine.

export type DeviceKind = "pc" | "server" | "switch" | "router";
export type Iface = { name: string; ip?: string; prefix?: number; vlan?: number; dhcp?: boolean };
export type Route = { net: string; prefix: number; via: string };
export type AclRule = { iface: string; action: "deny" | "permit"; proto: "icmp" | "any"; src: string; srcPrefix: number };
export type DhcpPool = { iface: string; start: string; end: string; gateway: string; dns: string };
export type Device = {
  id: string; kind: DeviceKind; label: string; x: number; y: number;
  ifaces: Iface[];
  gateway?: string; dns?: string;
  dnsRecords?: Record<string, string>;
  routes?: Route[]; acl?: AclRule[]; dhcp?: DhcpPool; stp?: boolean;
};
export type Endpoint = { dev: string; iface: string };
export type Link = { id: string; a: Endpoint; b: Endpoint };
export type Net = { devices: Device[]; links: Link[] };

// ───────────────────────────── IPv4 helpers ─────────────────────────────

export function ipToInt(ip: string) {
  const p = ip.trim().split(".");
  if (p.length !== 4 || p.some((x) => !/^\d{1,3}$/.test(x) || Number(x) > 255)) return null;
  return p.reduce((a, x) => ((a << 8) | Number(x)) >>> 0, 0);
}
export const intToIp = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join(".");
export const maskOf = (prefix: number) => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
export const prefixToMask = (prefix: number) => intToIp(maskOf(prefix));
export function maskToPrefix(mask: string) {
  const n = ipToInt(mask);
  if (n === null) return null;
  const bits = n.toString(2).padStart(32, "0");
  return /^1*0*$/.test(bits) ? bits.indexOf("0") === -1 ? 32 : bits.indexOf("0") : null;
}
export function sameSubnet(a: string, b: string, prefix: number) {
  const x = ipToInt(a), y = ipToInt(b);
  return x !== null && y !== null && ((x & maskOf(prefix)) >>> 0) === ((y & maskOf(prefix)) >>> 0);
}
export function networkAddress(ip: string, prefix: number) { const n = ipToInt(ip); return n === null ? null : intToIp((n & maskOf(prefix)) >>> 0); }
export function broadcastAddress(ip: string, prefix: number) { const n = ipToInt(ip); return n === null ? null : intToIp(((n & maskOf(prefix)) | (~maskOf(prefix) >>> 0)) >>> 0); }
/** Is ip a usable host address in its subnet (not the network or broadcast address)? */
export function usableHost(ip: string, prefix: number) {
  if (prefix >= 31) return ipToInt(ip) !== null;
  return ipToInt(ip) !== null && ip !== networkAddress(ip, prefix) && ip !== broadcastAddress(ip, prefix);
}

// ───────────────────────────── Effective config (DHCP) ─────────────────────────────

const dev = (net: Net, id: string) => net.devices.find((d) => d.id === id);
const linkFrom = (net: Net, e: Endpoint) => net.links.find((l) => (l.a.dev === e.dev && l.a.iface === e.iface) || (l.b.dev === e.dev && l.b.iface === e.iface));
const other = (l: Link, e: Endpoint) => (l.a.dev === e.dev && l.a.iface === e.iface ? l.b : l.a);

/** Layer-2 segment key for an endpoint: hosts/router ports are their own node; switch ports join their VLAN. */
function l2Node(net: Net, e: Endpoint) {
  const d = dev(net, e.dev);
  if (d?.kind === "switch") return `${d.id}#vlan${d.ifaces.find((i) => i.name === e.iface)?.vlan ?? 1}`;
  return `${e.dev}:${e.iface}`;
}

/** Union-find over L2 nodes: two host interfaces are in the same broadcast domain if this joins them. */
function segments(net: Net) {
  const parent = new Map<string, string>();
  const find = (x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(p); parent.set(x, r); return r; };
  const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  for (const l of net.links) union(l2Node(net, l.a), l2Node(net, l.b));
  return find;
}

/** Switch loops without STP, per broadcast domain (a cycle among switch VLAN nodes). */
export function stormDomains(net: Net) {
  const find = segments(net);
  const storms = new Set<string>();
  // Count links that join switch-VLAN nodes, and how many such nodes there are, per domain.
  const nodes = new Map<string, Set<string>>(), edges = new Map<string, number>(), stpOff = new Map<string, boolean>();
  for (const l of net.links) {
    const da = dev(net, l.a.dev), db = dev(net, l.b.dev);
    if (da?.kind !== "switch" || db?.kind !== "switch") continue;
    const na = l2Node(net, l.a), nb = l2Node(net, l.b), root = find(na);
    if (!nodes.has(root)) nodes.set(root, new Set());
    nodes.get(root)!.add(na); nodes.get(root)!.add(nb);
    edges.set(root, (edges.get(root) ?? 0) + 1);
    if (!da.stp || !db.stp) stpOff.set(root, true);
  }
  for (const [root, set] of nodes) if ((edges.get(root) ?? 0) >= set.size && stpOff.get(root)) storms.add(root);
  return { storms, find };
}

export type Effective = { net: Net; leases: Record<string, string>; notes: string[] };

/** Apply DHCP: hosts set to DHCP get an address from a pool in their broadcast domain, or 169.254.x.x. */
export function effective(net: Net): Effective {
  const find = segments(net);
  const notes: string[] = [];
  const leases: Record<string, string> = {};
  const used = new Set(net.devices.flatMap((d) => d.ifaces.filter((i) => !i.dhcp && i.ip).map((i) => i.ip!)));
  const devices = net.devices.map((d) => ({ ...d, ifaces: d.ifaces.map((i) => ({ ...i })) }));
  for (const host of devices) {
    for (const iface of host.ifaces) {
      if (!iface.dhcp) continue;
      const seg = find(`${host.id}:${iface.name}`);
      const server = devices.find((r) => r.dhcp && find(`${r.id}:${r.dhcp.iface}`) === seg);
      const pool = server?.dhcp;
      const rIface = server?.ifaces.find((i) => i.name === pool?.iface);
      const s = pool ? ipToInt(pool.start) : null, e = pool ? ipToInt(pool.end) : null;
      if (!pool || !rIface?.ip || rIface.prefix === undefined || s === null || e === null || !sameSubnet(pool.start, rIface.ip, rIface.prefix)) {
        const n = 169 * 2 ** 24 + 254 * 2 ** 16 + ((host.id.charCodeAt(0) * 37 + host.id.length * 11) % 250 + 1) * 256 + (host.id.charCodeAt(host.id.length - 1) % 250) + 2;
        iface.ip = intToIp(n); iface.prefix = 16; host.gateway = undefined; host.dns = undefined;
        notes.push(`${host.label}: no DHCP offer${pool ? " (the pool is not in the router interface's subnet)" : ""}; self-assigned ${iface.ip}`);
        continue;
      }
      let addr: string | null = null;
      for (let n = s; n <= e; n++) if (!used.has(intToIp(n))) { addr = intToIp(n); break; }
      if (!addr) { notes.push(`${host.label}: DHCP pool exhausted`); continue; }
      used.add(addr);
      iface.ip = addr; iface.prefix = rIface.prefix; host.gateway = pool.gateway; host.dns = pool.dns;
      leases[`${host.id}:${iface.name}`] = addr;
    }
  }
  return { net: { ...net, devices }, leases, notes };
}

// ───────────────────────────── Packet forwarding ─────────────────────────────

type Hop = { router: string; ip: string };
export type Delivery =
  | { ok: true; hops: Hop[]; dup: boolean; ttl: number }
  | { ok: false; kind: "no-route-local" | "host-unreachable" | "net-unreachable" | "filtered" | "storm" | "ttl"; from?: string; hops: Hop[] };

function ownersInSegment(net: Net, find: (x: string) => string, seg: string, ip: string) {
  const out: { device: Device; iface: Iface }[] = [];
  for (const d of net.devices) for (const i of d.ifaces) if (i.ip === ip && d.kind !== "switch" && linkFrom(net, { dev: d.id, iface: i.name }) && find(`${d.id}:${i.name}`) === seg) out.push({ device: d, iface: i });
  return out;
}

function aclDenies(d: Device, iface: string, srcIp: string, proto: "icmp") {
  for (const r of d.acl ?? []) {
    if (r.iface !== iface) continue;
    if ((r.proto === "any" || r.proto === proto) && sameSubnet(srcIp, r.src, r.srcPrefix)) return r.action === "deny";
  }
  return false;
}

/** Send an IPv4 packet from a device to dstIp. Returns where it got to. */
export function forward(eff: Effective, fromId: string, dstIp: string, srcIpOverride?: string): Delivery {
  const net = eff.net;
  const { storms, find } = stormDomains(net);
  const hops: Hop[] = [];
  let cur = dev(net, fromId);
  if (!cur) return { ok: false, kind: "no-route-local", hops };
  const srcIface = cur.ifaces.find((i) => i.ip && i.prefix !== undefined && linkFrom(net, { dev: cur!.id, iface: i.name }));
  const srcIp = srcIpOverride ?? srcIface?.ip;
  if (!srcIp) return { ok: false, kind: "no-route-local", hops };
  let ttl = 64;
  for (let step = 0; step < 32; step++) {
    if (cur.ifaces.some((i) => i.ip === dstIp)) return { ok: true, hops, dup: false, ttl };
    // Choose the outgoing interface and next hop.
    let outIface: Iface | undefined, nextHop: string | undefined;
    const connected = cur.ifaces.filter((i) => i.ip && i.prefix !== undefined && linkFrom(net, { dev: cur!.id, iface: i.name }));
    const direct = connected.filter((i) => sameSubnet(i.ip!, dstIp, i.prefix!)).sort((a, b) => b.prefix! - a.prefix!)[0];
    if (direct) { outIface = direct; nextHop = dstIp; }
    else if (cur.kind === "router") {
      const r = (cur.routes ?? []).filter((x) => sameSubnet(x.net, dstIp, x.prefix)).sort((a, b) => b.prefix - a.prefix)[0];
      if (r) { outIface = connected.find((i) => sameSubnet(i.ip!, r.via, i.prefix!)); nextHop = r.via; }
      if (!outIface) return { ok: false, kind: "net-unreachable", from: hops.length ? hops[hops.length - 1].ip : connected[0]?.ip, hops };
    } else if (cur.gateway && connected.some((i) => sameSubnet(i.ip!, cur!.gateway!, i.prefix!))) {
      outIface = connected.find((i) => sameSubnet(i.ip!, cur!.gateway!, i.prefix!)); nextHop = cur.gateway;
    } else return { ok: false, kind: "no-route-local", hops };
    const seg = find(`${cur.id}:${outIface!.name}`);
    if (storms.has(seg)) return { ok: false, kind: "storm", hops };
    const owners = ownersInSegment(net, find, seg, nextHop!);
    if (!owners.length) return { ok: false, kind: "host-unreachable", from: step === 0 ? srcIp : outIface!.ip, hops };
    const target = owners[0];
    if (target.device.ifaces.some((i) => i.ip === dstIp)) return { ok: true, hops, dup: owners.length > 1, ttl };
    if (target.device.kind !== "router") return { ok: false, kind: "host-unreachable", from: outIface!.ip, hops };
    if (aclDenies(target.device, target.iface.name, srcIp, "icmp")) return { ok: false, kind: "filtered", from: target.iface.ip, hops: [...hops, { router: target.device.id, ip: target.iface.ip! }] };
    ttl--;
    if (ttl <= 0) return { ok: false, kind: "ttl", hops };
    hops.push({ router: target.device.id, ip: target.iface.ip! });
    cur = target.device;
  }
  return { ok: false, kind: "ttl", hops };
}

function hostIp(eff: Effective, id: string) {
  const d = dev(eff.net, id);
  return d?.ifaces.find((i) => i.ip && linkFrom(eff.net, { dev: d.id, iface: i.name }))?.ip;
}
function deviceWithIp(eff: Effective, ip: string) { return eff.net.devices.find((d) => d.kind !== "switch" && d.ifaces.some((i) => i.ip === ip)); }

/** A full ping: the request must arrive AND the reply must find its own way back. */
export function pingResult(eff: Effective, fromId: string, dstIp: string) {
  const there = forward(eff, fromId, dstIp);
  if (!there.ok) return { there, back: null as Delivery | null, ok: false };
  const target = deviceWithIp(eff, dstIp);
  const src = hostIp(eff, fromId);
  if (!target || !src) return { there, back: null, ok: false };
  const back = forward(eff, target.id, src, dstIp);
  return { there, back, ok: back.ok };
}

// ───────────────────────────── DNS ─────────────────────────────

export function resolveName(eff: Effective, fromId: string, name: string): { ok: true; ip: string; server: string } | { ok: false; reason: "no-dns" | "timeout" | "nxdomain"; server?: string } {
  const d = dev(eff.net, fromId);
  if (ipToInt(name) !== null) return { ok: true, ip: name, server: "" };
  if (!d?.dns) return { ok: false, reason: "no-dns" };
  const server = deviceWithIp(eff, d.dns);
  if (!server || !pingResult(eff, fromId, d.dns).ok || !server.dnsRecords) return { ok: false, reason: "timeout", server: d.dns };
  const ip = server.dnsRecords[name.toLowerCase()];
  return ip ? { ok: true, ip, server: d.dns } : { ok: false, reason: "nxdomain", server: d.dns };
}

// ───────────────────────────── Terminal ─────────────────────────────

const ms = (seed: number, hops: number) => (0.3 + hops * 0.42 + ((seed * 9301 + 49297) % 233280) / 233280 * 0.2).toFixed(3);

/** Run a command on a host, returning terminal output in the style of standard Linux tools. */
export function runCommand(net: Net, fromId: string, line: string): string {
  const eff = effective(net);
  const d = dev(eff.net, fromId);
  if (!d) return "no such device";
  const [cmd, ...args] = line.trim().split(/\s+/);
  if (!cmd) return "";
  if (cmd === "help") return "Commands: ping <host> [-c n], traceroute <host>, nslookup <name>, ip addr, ip route, ip neigh, dhclient, clear";
  if (cmd === "ip" && args[0]?.startsWith("a")) {
    return d.ifaces.map((i, k) => `${k + 2}: ${i.name}: <BROADCAST,MULTICAST${linkFrom(eff.net, { dev: d.id, iface: i.name }) ? ",UP,LOWER_UP" : ""}> mtu 1500 state ${linkFrom(eff.net, { dev: d.id, iface: i.name }) ? "UP" : "DOWN"}\n${i.ip ? `    inet ${i.ip}/${i.prefix} brd ${broadcastAddress(i.ip, i.prefix ?? 24)} scope global ${i.dhcp ? "dynamic " : ""}${i.name}` : "    (no IPv4 address)"}`).join("\n");
  }
  if (cmd === "ip" && args[0]?.startsWith("r")) {
    const lines = d.gateway ? [`default via ${d.gateway} dev ${d.ifaces[0].name}`] : [];
    for (const i of d.ifaces) if (i.ip && i.prefix !== undefined) lines.push(`${networkAddress(i.ip, i.prefix)}/${i.prefix} dev ${i.name} proto kernel scope link src ${i.ip}`);
    return lines.join("\n") || "(no routes)";
  }
  if (cmd === "ip" && args[0]?.startsWith("n")) {
    const { find } = stormDomains(eff.net);
    const i = d.ifaces[0];
    if (!i?.ip) return "";
    const seg = find(`${d.id}:${i.name}`);
    return eff.net.devices.filter((x) => x.id !== d.id && x.kind !== "switch").flatMap((x) => x.ifaces.filter((j) => j.ip && find(`${x.id}:${j.name}`) === seg).map((j) => `${j.ip} dev ${i.name} lladdr 02:00:${x.id.charCodeAt(0).toString(16)}:${j.name.length.toString(16).padStart(2, "0")}:00:${(x.id.length * 7).toString(16).padStart(2, "0")} REACHABLE`)).join("\n") || "(ARP table empty)";
  }
  if (cmd === "dhclient") {
    const note = eff.notes.find((n) => n.startsWith(d.label));
    const lease = Object.entries(eff.leases).find(([k]) => k.startsWith(`${d.id}:`));
    if (!d.ifaces.some((i) => i.dhcp)) return "This interface uses a static address. Switch it to DHCP first.";
    return lease ? `DHCPDISCOVER on ${d.ifaces[0].name} to 255.255.255.255 port 67\nDHCPOFFER of ${lease[1]}\nDHCPREQUEST for ${lease[1]}\nDHCPACK of ${lease[1]}\nbound to ${lease[1]}` : `DHCPDISCOVER on ${d.ifaces[0].name} to 255.255.255.255 port 67 interval 3\nDHCPDISCOVER on ${d.ifaces[0].name} to 255.255.255.255 port 67 interval 7\nNo DHCPOFFERS received.\n${note ?? ""}`;
  }
  if (cmd === "nslookup") {
    const name = args[0];
    if (!name) return "Usage: nslookup <name>";
    const r = resolveName(eff, d.id, name);
    if (r.ok) return `Server:\t\t${r.server}\nAddress:\t${r.server}#53\n\nName:\t${name}\nAddress: ${r.ip}`;
    if (r.reason === "no-dns") return ";; no DNS server configured (check the DNS setting or DHCP)";
    if (r.reason === "timeout") return `;; communications error to ${r.server}#53: timed out\n;; no servers could be reached`;
    return `Server:\t\t${r.server}\nAddress:\t${r.server}#53\n\n** server can't find ${name}: NXDOMAIN`;
  }
  if (cmd === "ping" || cmd === "traceroute") {
    const cIdx = args.indexOf("-c");
    const target = args.find((a, i) => !a.startsWith("-") && !(cIdx >= 0 && i === cIdx + 1)) ?? "";
    const count = cmd === "ping" ? Math.min(10, Math.max(1, (cIdx >= 0 ? Number(args[cIdx + 1]) : 0) || 4)) : 1;
    if (!target) return `Usage: ${cmd} <host>`;
    const r = resolveName(eff, d.id, target);
    if (!r.ok) return `${cmd}: ${target}: ${r.reason === "nxdomain" ? "Name or service not known" : "Temporary failure in name resolution"}`;
    const ip = r.ip;
    const res = pingResult(eff, d.id, ip);
    if (!res.there.ok && res.there.kind === "no-route-local") return `${cmd}: connect: Network is unreachable`;
    if (cmd === "traceroute") {
      const lines = [`traceroute to ${target} (${ip}), 30 hops max, 60 byte packets`];
      res.there.hops.forEach((h, k) => lines.push(` ${k + 1}  ${h.ip} (${h.ip})  ${ms(k, k + 1)} ms  ${ms(k + 1, k + 1)} ms  ${ms(k + 2, k + 1)} ms`));
      const n = res.there.hops.length + 1;
      if (res.ok) lines.push(` ${n}  ${ip} (${ip})  ${ms(n, n)} ms  ${ms(n + 1, n)} ms  ${ms(n + 2, n)} ms`);
      else if (!res.there.ok && (res.there.kind === "host-unreachable" || res.there.kind === "net-unreachable") && res.there.from) lines.push(` ${n}  ${res.there.from} (${res.there.from})  ${ms(n, n)} ms !${res.there.kind === "net-unreachable" ? "N" : "H"}  ${ms(n + 1, n)} ms !${res.there.kind === "net-unreachable" ? "N" : "H"}  ${ms(n + 2, n)} ms !${res.there.kind === "net-unreachable" ? "N" : "H"}`);
      else for (let k = n; k < n + 3; k++) lines.push(` ${k}  * * *`);
      return lines.join("\n");
    }
    const lines = [`PING ${target} (${ip}) 56(84) bytes of data.`];
    let received = 0, errors = 0;
    const hopsN = res.there.hops.length;
    for (let s = 1; s <= count; s++) {
      if (res.ok) {
        received++;
        const dup = res.there.ok && res.there.dup;
        lines.push(`64 bytes from ${ip}: icmp_seq=${s} ttl=${64 - hopsN} time=${ms(s, hopsN + 1)} ms`);
        if (dup) lines.push(`64 bytes from ${ip}: icmp_seq=${s} ttl=${64 - hopsN} time=${ms(s + 7, hopsN + 1)} ms (DUP!)`);
      } else if (!res.there.ok && (res.there.kind === "host-unreachable" || res.there.kind === "net-unreachable") && res.there.from) {
        errors++;
        lines.push(`From ${res.there.from} icmp_seq=${s} Destination ${res.there.kind === "net-unreachable" ? "Net" : "Host"} Unreachable`);
      }
    }
    lines.push("", `--- ${target} ping statistics ---`, `${count} packets transmitted, ${received} received${errors ? `, +${errors} errors` : ""}${res.ok && res.there.ok && res.there.dup ? `, +${count} duplicates` : ""}, ${Math.round((1 - received / count) * 100)}% packet loss, time ${count * 1000 + 3}ms`);
    if (received) lines.push(`rtt min/avg/max/mdev = ${ms(1, hopsN + 1)}/${ms(2, hopsN + 1)}/${ms(3, hopsN + 1)}/0.041 ms`);
    if (!res.there.ok && res.there.kind === "storm") lines.push("(The switches are flooding frames in a loop: no traffic gets through. Look for a cable loop with STP turned off.)");
    return lines.join("\n");
  }
  return `${cmd}: command not found (type help)`;
}

// ───────────────────────────── Configuration checks ─────────────────────────────

export type ConfigIssue = { device: string; message: string };

export function configIssues(net: Net): ConfigIssue[] {
  const out: ConfigIssue[] = [];
  for (const d of net.devices) {
    for (const i of d.ifaces) {
      if (!i.ip || i.dhcp) continue;
      if (ipToInt(i.ip) === null) out.push({ device: d.label, message: `${i.name}: "${i.ip}" is not a valid IPv4 address.` });
      else if (i.prefix !== undefined && !usableHost(i.ip, i.prefix)) out.push({ device: d.label, message: `${i.name}: ${i.ip}/${i.prefix} is the ${i.ip === networkAddress(i.ip, i.prefix) ? "network" : "broadcast"} address of its subnet, not a usable host address.` });
    }
    if (d.gateway && d.kind !== "router" && d.kind !== "switch") {
      const i = d.ifaces.find((x) => x.ip && x.prefix !== undefined && !x.dhcp);
      if (i && !sameSubnet(i.ip!, d.gateway, i.prefix!)) out.push({ device: d.label, message: `The default gateway ${d.gateway} is not in ${i.ip}/${i.prefix}: the host cannot reach it.` });
    }
  }
  return out;
}

// ───────────────────────────── Scenarios ─────────────────────────────

export type Goal = { label: string; check: (net: Net) => boolean };
export type Scenario = { id: string; title: string; story: string; hint: string; net: Net; goals: Goal[] };

const pc = (id: string, label: string, x: number, y: number, ip: string, prefix: number, gateway?: string, dns?: string): Device => ({ id, kind: "pc", label, x, y, ifaces: [{ name: "eth0", ip, prefix }], gateway, dns });
const sw = (id: string, label: string, x: number, y: number, ports = 8, stp = true, vlans: Record<number, number> = {}): Device => ({ id, kind: "switch", label, x, y, stp, ifaces: Array.from({ length: ports }, (_, i) => ({ name: `p${i + 1}`, vlan: vlans[i + 1] ?? 1 })) });
const L = (id: string, a: string, ai: string, b: string, bi: string): Link => ({ id, a: { dev: a, iface: ai }, b: { dev: b, iface: bi } });
const pings = (from: string, ip: string) => (n: Net) => pingResult(effective(n), from, ip).ok;
const noDup = (from: string, ip: string) => (n: Net) => { const r = pingResult(effective(n), from, ip); return r.ok && r.there.ok && !r.there.dup; };

export const SCENARIOS: Scenario[] = [
  {
    id: "mask", title: "Office LAN: one PC cannot talk to the others",
    story: "Three office PCs share one switch. PC3 was set up by someone in a hurry and cannot reach the printer server.",
    hint: "Compare PC3's address and subnet mask with the others. Two hosts can only talk directly if they agree they are on the same subnet.",
    net: { devices: [pc("pc1", "PC1", 80, 60, "192.168.10.11", 24), pc("pc2", "PC2", 80, 180, "192.168.10.12", 24), pc("pc3", "PC3", 80, 300, "192.168.10.13", 28), { ...pc("srv", "Print server", 460, 180, "192.168.10.50", 24), kind: "server" }, sw("sw1", "Switch", 270, 180)],
      links: [L("l1", "pc1", "eth0", "sw1", "p1"), L("l2", "pc2", "eth0", "sw1", "p2"), L("l3", "pc3", "eth0", "sw1", "p3"), L("l4", "srv", "eth0", "sw1", "p8")] },
    goals: [{ label: "PC3 pings the print server (192.168.10.50)", check: pings("pc3", "192.168.10.50") }, { label: "PC1 still pings the print server", check: pings("pc1", "192.168.10.50") }],
  },
  {
    id: "gateway", title: "Two departments: the lab cannot reach the office server",
    story: "The lab (10.0.20.0/24) and office (10.0.10.0/24) are joined by a router. Lab PC1 cannot reach the office file server.",
    hint: "Use traceroute from Lab PC1, then look at the server's settings. A reply needs a way back too.",
    net: { devices: [pc("lab1", "Lab PC1", 80, 120, "10.0.20.21", 24, "10.0.20.1"), { ...pc("fs", "File server", 560, 120, "10.0.10.5", 24), kind: "server" }, sw("swl", "Lab switch", 200, 240), sw("swo", "Office switch", 440, 240),
      { id: "r1", kind: "router", label: "Router", x: 320, y: 60, ifaces: [{ name: "g0/0", ip: "10.0.20.1", prefix: 24 }, { name: "g0/1", ip: "10.0.10.1", prefix: 24 }] }],
      links: [L("a", "lab1", "eth0", "swl", "p1"), L("b", "swl", "p8", "r1", "g0/0"), L("c", "r1", "g0/1", "swo", "p8"), L("d", "fs", "eth0", "swo", "p1")] },
    goals: [{ label: "Lab PC1 pings the file server (10.0.10.5)", check: pings("lab1", "10.0.10.5") }],
  },
  {
    id: "dup", title: "Intermittent network: duplicate IP address",
    story: "Users complain the accounts PC 'sometimes' drops off the network. Pinging it shows something strange.",
    hint: "ping 192.168.1.30 and look for (DUP!). Two devices answering for one address is an IP conflict.",
    net: { devices: [pc("acc", "Accounts PC", 80, 60, "192.168.1.30", 24, "192.168.1.1"), pc("lap", "Visitor laptop", 80, 300, "192.168.1.30", 24, "192.168.1.1"), pc("adm", "Admin PC", 460, 180, "192.168.1.10", 24, "192.168.1.1"), sw("sw1", "Switch", 270, 180)],
      links: [L("a", "acc", "eth0", "sw1", "p1"), L("b", "lap", "eth0", "sw1", "p2"), L("c", "adm", "eth0", "sw1", "p3")] },
    goals: [{ label: "Admin PC pings 192.168.1.30 with no duplicates", check: noDup("adm", "192.168.1.30") }, { label: "Admin PC can still reach the visitor laptop at its new address", check: (n) => { const lap = effective(n).net.devices.find((d) => d.id === "lap")!; const ip = lap.ifaces[0].ip!; return ip !== "192.168.1.30" && pingResult(effective(n), "adm", ip).ok; } }],
  },
  {
    id: "dns", title: "The internet is 'down': DNS problem",
    story: "Staff can ping the school web server by its IP address, but 'ping school.local' fails.",
    hint: "nslookup school.local. Which DNS server is the PC asking, and does that server actually run DNS?",
    net: { devices: [pc("pc1", "Staff PC", 80, 180, "172.16.0.20", 24, "172.16.0.1", "172.16.0.99"), { ...pc("dns", "DNS server", 460, 60, "172.16.0.53", 24, "172.16.0.1"), kind: "server", dnsRecords: { "school.local": "172.16.0.80" } }, { ...pc("web", "Web server", 460, 300, "172.16.0.80", 24, "172.16.0.1"), kind: "server" }, sw("sw1", "Switch", 270, 180)],
      links: [L("a", "pc1", "eth0", "sw1", "p1"), L("b", "dns", "eth0", "sw1", "p2"), L("c", "web", "eth0", "sw1", "p3")] },
    goals: [{ label: "nslookup school.local works from the Staff PC", check: (n) => resolveName(effective(n), "pc1", "school.local").ok }, { label: "ping school.local works", check: (n) => { const r = resolveName(effective(n), "pc1", "school.local"); return r.ok && pingResult(effective(n), "pc1", r.ip).ok; } }],
  },
  {
    id: "vlan", title: "VLAN mismatch: a PC on the wrong VLAN",
    story: "Students (VLAN 10) and staff (VLAN 20) share one switch. A new student PC on port 3 cannot reach the student server.",
    hint: "Check which VLAN each switch port is in. Hosts in different VLANs are in different broadcast domains even on the same switch.",
    net: { devices: [pc("s1", "Student PC1", 80, 60, "10.10.0.11", 24), pc("s3", "Student PC3 (new)", 80, 300, "10.10.0.13", 24), { ...pc("ss", "Student server", 460, 60, "10.10.0.5", 24), kind: "server" }, pc("t1", "Staff PC", 460, 300, "10.20.0.11", 24), sw("sw1", "Switch", 270, 180, 8, true, { 1: 10, 2: 10, 3: 20, 4: 20 })],
      links: [L("a", "s1", "eth0", "sw1", "p1"), L("b", "ss", "eth0", "sw1", "p2"), L("c", "s3", "eth0", "sw1", "p3"), L("d", "t1", "eth0", "sw1", "p4")] },
    goals: [{ label: "Student PC3 pings the student server", check: pings("s3", "10.10.0.5") }, { label: "Students still cannot reach the staff PC", check: (n) => !pingResult(effective(n), "s1", "10.20.0.11").ok }],
  },
  {
    id: "loop", title: "Whole network frozen: a switching loop",
    story: "Someone 'helpfully' plugged a second cable between the two switches. Since then nothing works, and the switch lights flash constantly.",
    hint: "Two paths between switches create a loop. Real switches use Spanning Tree Protocol (STP) to block one path, but it was turned off here.",
    net: { devices: [pc("a", "PC A", 80, 180, "192.168.5.10", 24), pc("b", "PC B", 560, 180, "192.168.5.20", 24), sw("s1", "Switch 1", 230, 180, 8, false), sw("s2", "Switch 2", 410, 180, 8, false)],
      links: [L("x", "a", "eth0", "s1", "p1"), L("y", "b", "eth0", "s2", "p1"), L("u1", "s1", "p7", "s2", "p7"), L("u2", "s1", "p8", "s2", "p8")] },
    goals: [{ label: "PC A pings PC B", check: pings("a", "192.168.5.20") }],
  },
  {
    id: "acl", title: "Firewall rule too strict",
    story: "IT added a router ACL to protect the server network. Now the helpdesk cannot even ping the server to check it is alive.",
    hint: "Look at the router's ACL on the helpdesk-facing interface. Rules are checked top to bottom; the first match wins.",
    net: { devices: [pc("hd", "Helpdesk PC", 80, 180, "10.1.1.20", 24, "10.1.1.1"), { ...pc("srv", "Server", 560, 180, "10.2.2.10", 24, "10.2.2.1"), kind: "server" },
      { id: "r1", kind: "router", label: "Router", x: 320, y: 180, ifaces: [{ name: "g0/0", ip: "10.1.1.1", prefix: 24 }, { name: "g0/1", ip: "10.2.2.1", prefix: 24 }], acl: [{ iface: "g0/0", action: "deny", proto: "icmp", src: "10.1.1.0", srcPrefix: 24 }] }],
      links: [L("a", "hd", "eth0", "r1", "g0/0"), L("b", "r1", "g0/1", "srv", "eth0")] },
    goals: [{ label: "Helpdesk PC pings the server", check: pings("hd", "10.2.2.10") }],
  },
  {
    id: "dhcp", title: "New PCs get 169.254 addresses",
    story: "Two new PCs are set to get their address automatically (DHCP), but they come up with 169.254.x.x and reach nothing.",
    hint: "Run dhclient on a PC. Then check the router's DHCP pool: is it inside the router interface's subnet?",
    net: { devices: [{ ...pc("n1", "New PC1", 80, 60, "", 24), ifaces: [{ name: "eth0", dhcp: true }] }, { ...pc("n2", "New PC2", 80, 300, "", 24), ifaces: [{ name: "eth0", dhcp: true }] }, { ...pc("srv", "Server", 560, 300, "192.168.50.10", 24, "192.168.50.1"), kind: "server" }, sw("sw1", "Switch", 270, 180),
      { id: "r1", kind: "router", label: "Router (DHCP server)", x: 460, y: 60, ifaces: [{ name: "g0/0", ip: "192.168.50.1", prefix: 24 }], dhcp: { iface: "g0/0", start: "192.168.5.100", end: "192.168.5.150", gateway: "192.168.50.1", dns: "192.168.50.10" } }],
      links: [L("a", "n1", "eth0", "sw1", "p1"), L("b", "n2", "eth0", "sw1", "p2"), L("c", "srv", "eth0", "sw1", "p3"), L("d", "r1", "g0/0", "sw1", "p8")] },
    goals: [{ label: "New PC1 gets a 192.168.50.x address and pings the server", check: (n) => { const e = effective(n); return (e.leases["n1:eth0"] ?? "").startsWith("192.168.50.") && pingResult(e, "n1", "192.168.50.10").ok; } }, { label: "New PC2 too", check: (n) => { const e = effective(n); return (e.leases["n2:eth0"] ?? "").startsWith("192.168.50.") && pingResult(e, "n2", "192.168.50.10").ok; } }],
  },
];
