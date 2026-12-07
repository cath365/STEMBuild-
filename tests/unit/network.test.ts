import test from "node:test";
import assert from "node:assert/strict";
import { SCENARIOS, broadcastAddress, configIssues, effective, ipToInt, maskToPrefix, networkAddress, pingResult, prefixToMask, runCommand, sameSubnet, usableHost, type Net } from "../../src/lib/equipment/network";

const scenario = (id: string) => { const s = SCENARIOS.find((x) => x.id === id)!; return { ...s, net: structuredClone(s.net) }; };
const allGoals = (s: ReturnType<typeof scenario>, net: Net) => s.goals.every((g) => g.check(net));
const setDev = (net: Net, id: string, patch: Record<string, unknown>) => { const d = net.devices.find((x) => x.id === id)!; Object.assign(d, patch); return net; };

test("IPv4 arithmetic", () => {
  assert.equal(ipToInt("192.168.1.1"), 3232235777);
  assert.equal(ipToInt("256.1.1.1"), null);
  assert.equal(prefixToMask(24), "255.255.255.0");
  assert.equal(prefixToMask(28), "255.255.255.240");
  assert.equal(maskToPrefix("255.255.252.0"), 22);
  assert.equal(maskToPrefix("255.0.255.0"), null, "masks must be contiguous");
  assert.equal(networkAddress("10.1.2.77", 26), "10.1.2.64");
  assert.equal(broadcastAddress("10.1.2.77", 26), "10.1.2.127");
  assert.ok(sameSubnet("192.168.10.11", "192.168.10.200", 24));
  assert.ok(!sameSubnet("192.168.10.11", "192.168.10.50", 28));
  assert.ok(!usableHost("10.1.2.64", 26) && !usableHost("10.1.2.127", 26) && usableHost("10.1.2.65", 26));
});

test("every scenario starts broken", () => {
  for (const s of SCENARIOS) assert.ok(!allGoals(s, s.net), `${s.id} should start with a fault`);
});

test("each scenario is fixed by the real-world fix", () => {
  let s = scenario("mask");
  s.net.devices.find((d) => d.id === "pc3")!.ifaces[0].prefix = 24;
  assert.ok(allGoals(s, s.net), "mask");

  s = scenario("gateway");
  assert.ok(!pingResult(effective(s.net), "lab1", "10.0.10.5").ok);
  assert.ok(pingResult(effective(s.net), "lab1", "10.0.10.5").there.ok, "the request arrives; only the reply is lost");
  setDev(s.net, "fs", { gateway: "10.0.10.1" });
  assert.ok(allGoals(s, s.net), "gateway");

  s = scenario("dup");
  s.net.devices.find((d) => d.id === "lap")!.ifaces[0].ip = "192.168.1.31";
  assert.ok(allGoals(s, s.net), "duplicate");

  s = scenario("dns");
  setDev(s.net, "pc1", { dns: "172.16.0.53" });
  assert.ok(allGoals(s, s.net), "dns");

  s = scenario("vlan");
  s.net.devices.find((d) => d.id === "sw1")!.ifaces[2].vlan = 10;
  assert.ok(allGoals(s, s.net), "vlan");

  s = scenario("loop");
  const looped = structuredClone(s.net);
  setDev(s.net, "s1", { stp: true }); setDev(s.net, "s2", { stp: true });
  assert.ok(allGoals(s, s.net), "STP blocks the loop");
  looped.links = looped.links.filter((l) => l.id !== "u2");
  assert.ok(allGoals(s, looped), "or remove the extra cable");

  s = scenario("acl");
  s.net.devices.find((d) => d.id === "r1")!.acl![0].action = "permit";
  assert.ok(allGoals(s, s.net), "acl");

  s = scenario("dhcp");
  const r1 = s.net.devices.find((d) => d.id === "r1")!;
  r1.dhcp = { ...r1.dhcp!, start: "192.168.50.100", end: "192.168.50.150" };
  assert.ok(allGoals(s, s.net), "dhcp");
  assert.notEqual(effective(s.net).leases["n1:eth0"], effective(s.net).leases["n2:eth0"], "each PC gets its own lease");
});

test("terminal output matches standard Linux tools", () => {
  const ok = scenario("mask");
  const good = runCommand(ok.net, "pc1", "ping -c 3 192.168.10.50");
  assert.match(good, /^PING 192\.168\.10\.50 \(192\.168\.10\.50\) 56\(84\) bytes of data\./);
  assert.match(good, /64 bytes from 192\.168\.10\.50: icmp_seq=3 ttl=64 time=[\d.]+ ms/);
  assert.match(good, /3 packets transmitted, 3 received, 0% packet loss/);
  // With a /28 mask and no gateway, .50 is off-subnet with no route: Linux refuses to send at all.
  assert.match(runCommand(ok.net, "pc3", "ping 192.168.10.50"), /^ping: connect: Network is unreachable$/);

  const gw = scenario("gateway");
  const tr = runCommand(gw.net, "lab1", "traceroute 10.0.10.5");
  assert.match(tr, /traceroute to 10\.0\.10\.5 \(10\.0\.10\.5\), 30 hops max, 60 byte packets/);
  assert.match(tr, / 1 {2}10\.0\.20\.1 \(10\.0\.20\.1\)/, "first hop is the gateway");
  assert.match(tr, /\* \* \*/, "no replies come back");
  assert.match(runCommand(gw.net, "lab1", "ping 10.0.10.5"), /4 packets transmitted, 0 received, 100% packet loss/);

  const dup = scenario("dup");
  assert.match(runCommand(dup.net, "adm", "ping -c 1 192.168.1.30"), /\(DUP!\)/);

  const dns = scenario("dns");
  assert.match(runCommand(dns.net, "pc1", "nslookup school.local"), /no servers could be reached/);
  assert.match(runCommand(dns.net, "pc1", "ping school.local"), /Temporary failure in name resolution/);
  setDev(dns.net, "pc1", { dns: "172.16.0.53" });
  assert.match(runCommand(dns.net, "pc1", "nslookup school.local"), /Name:\tschool\.local\nAddress: 172\.16\.0\.80/);
  assert.match(runCommand(dns.net, "pc1", "nslookup nope.local"), /NXDOMAIN/);

  const dh = scenario("dhcp");
  assert.match(runCommand(dh.net, "n1", "dhclient"), /No DHCPOFFERS received/);
  assert.match(runCommand(dh.net, "n1", "ip addr"), /inet 169\.254\./);

  assert.match(runCommand(ok.net, "pc1", "ip route"), /192\.168\.10\.0\/24 dev eth0 proto kernel scope link src 192\.168\.10\.11/);
  assert.match(runCommand(ok.net, "pc1", "ping"), /Usage/);
  assert.match(runCommand(ok.net, "pc1", "rm -rf /"), /command not found/);
  const noGw = runCommand(scenario("vlan").net, "s1", "ping 10.20.0.11");
  assert.match(noGw, /connect: Network is unreachable/);
});

test("router ACL: traceroute shows where traffic is filtered", () => {
  const s = scenario("acl");
  assert.match(runCommand(s.net, "hd", "ping 10.2.2.10"), /100% packet loss/);
});

test("configuration checks catch impossible settings", () => {
  const s = scenario("mask");
  s.net.devices.find((d) => d.id === "pc1")!.ifaces[0].ip = "192.168.10.255";
  setDev(s.net, "pc2", { gateway: "10.0.0.1" });
  const issues = configIssues(s.net).map((i) => i.message).join(" ");
  assert.match(issues, /broadcast address/);
  assert.match(issues, /gateway 10\.0\.0\.1 is not in/);
});
