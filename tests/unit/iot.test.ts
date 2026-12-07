import test from "node:test";
import assert from "node:assert/strict";
import { Broker, batteryLifeDays, linkBudget, loraTimeOnAirMs, nodeSketch, onTheWire, pathLossDb, stepFarm, topicMatches, validFilter, type Client } from "../../src/lib/equipment/iot";

const near = (a: number, b: number, tol: number, msg = "") => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b} ± ${tol}, got ${a}`);

test("MQTT 3.1.1 topic matching (examples from the specification §4.7)", () => {
  assert.ok(topicMatches("sport/tennis/player1/#", "sport/tennis/player1"));
  assert.ok(topicMatches("sport/tennis/player1/#", "sport/tennis/player1/ranking"));
  assert.ok(topicMatches("sport/tennis/player1/#", "sport/tennis/player1/score/wimbledon"));
  assert.ok(topicMatches("sport/#", "sport"));
  assert.ok(topicMatches("sport/tennis/+", "sport/tennis/player1"));
  assert.ok(!topicMatches("sport/tennis/+", "sport/tennis/player1/ranking"));
  assert.ok(!topicMatches("sport/+", "sport"));
  assert.ok(topicMatches("sport/+", "sport/"));
  assert.ok(topicMatches("+/+", "/finance"));
  assert.ok(topicMatches("/+", "/finance"));
  assert.ok(!topicMatches("+", "/finance"));
  assert.ok(!topicMatches("#", "$SYS/broker/uptime"), "wildcards at the start never match $ topics");
  assert.ok(topicMatches("$SYS/#", "$SYS/broker/uptime"));
  assert.ok(!validFilter("sport/tennis#"));
  assert.ok(!validFilter("sport/#/ranking"));
  assert.ok(!validFilter("sport+"));
});

test("broker: retained messages, QoS downgrade, auth and ACL", () => {
  const b = new Broker({ tls: false, requireAuth: false, acl: false });
  const node: Client = { id: "node1", subscriptions: [], allowPublish: ["farm/#"] };
  b.connect(node);
  assert.equal((b.publish("node1", "farm/status", "online", 1, true, 0) as { ok: true }).ok, true);
  const dash: Client = { id: "dash", subscriptions: [{ filter: "farm/+", qos: 0 }], allowPublish: [] };
  const conn = b.connect(dash);
  assert.ok(conn.ok && conn.retained.length === 1 && conn.retained[0].msg.payload === "online", "a new subscriber gets the retained status");
  const r = b.publish("node1", "farm/moisture", "31.5", 1, false, 1);
  assert.ok(r.ok && r.deliveries.length === 1 && r.deliveries[0].msg.qos === 0, "delivered at the subscription's lower QoS");
  assert.equal(b.publish("node1", "farm/+", "x", 0, false, 2).ok, false, "no wildcards in publish topics");
  b.publish("node1", "farm/status", "", 0, true, 3);
  assert.equal(b.retained.size, 0, "an empty retained message clears it");

  const secure = new Broker({ tls: true, requireAuth: true, acl: true }, { node1: "s3cret" });
  assert.equal(secure.connect({ id: "intruder", subscriptions: [], allowPublish: ["#"] }).ok, false, "anonymous clients are refused");
  assert.equal(secure.connect({ id: "node1", username: "node1", password: "s3cret", subscriptions: [], allowPublish: ["farm/node1/#"] }).ok, true);
  assert.equal(secure.publish("node1", "farm/pump/cmd", "ON", 0, false, 4).ok, false, "ACL blocks topics outside the node's own branch");
  const ok = secure.publish("node1", "farm/node1/moisture", "30", 0, false, 5);
  assert.ok(ok.ok);
  assert.match(onTheWire(secure.log[0]), /TLS .*unreadable/);
  b.publish("node1", "farm/x", "secret-reading", 0, false, 6);
  assert.match(onTheWire(b.log[b.log.length - 1]), /secret-reading/, "plain MQTT is readable on the wire");
});

test("LoRa time on air matches Semtech's calculator", () => {
  near(loraTimeOnAirMs(10, 7), 41.2, 0.2, "SF7 10 bytes");
  near(loraTimeOnAirMs(10, 12), 991.2, 1, "SF12 10 bytes (low data-rate optimisation on)");
  assert.ok(loraTimeOnAirMs(20, 10) > loraTimeOnAirMs(20, 9) * 1.7);
});

test("radio links lose packets with distance and walls; LoRa reaches much further than Wi-Fi", () => {
  assert.ok(pathLossDb("wifi", 50, 0) > pathLossDb("wifi", 10, 0));
  assert.ok(pathLossDb("wifi", 10, 2) - pathLossDb("wifi", 10, 0) === 16);
  const close = linkBudget("wifi", 5, 0), far = linkBudget("wifi", 120, 3);
  assert.ok(close.per < 0.01 && far.per > 0.5, `close ${close.per}, far ${far.per}`);
  assert.ok(linkBudget("lora", 2000, 0, 12).per < 0.05, "LoRa SF12 over 2 km of open farmland");
  assert.ok(linkBudget("wifi", 2000, 0).per > 0.99, "Wi-Fi cannot do 2 km");
  assert.ok(linkBudget("lora", 3000, 0, 12).margin > linkBudget("lora", 3000, 0, 7).margin);
});

test("battery life: deep sleep and longer intervals multiply it", () => {
  const often = batteryLifeDays("wifi", 60, 3000), rarely = batteryLifeDays("wifi", 900, 3000);
  assert.ok(rarely.days > often.days * 4);
  near(often.avgMa, (120 * 2.5 + 0.15 * 57.5) / 60, 1e-9);
  assert.ok(batteryLifeDays("lora", 900, 3000, 20, 7).days > rarely.days, "LoRa nodes outlast Wi-Fi nodes");
});

test("farm model: soil dries in the sun and the pump wets it", () => {
  let s = { t: 12 * 3600, moisture: 30, tankPct: 80, pumpOn: false, temperature: 20, stats: { sent: 0, lost: 0, retries: 0 } };
  const dry = stepFarm(s, 3600);
  assert.ok(dry.moisture < 30);
  s = { ...s, pumpOn: true };
  const wet = stepFarm(s, 600);
  assert.ok(wet.moisture > 30 && wet.tankPct < 80);
});

test("generated sketch is real Arduino code for the chosen settings", () => {
  const node = { id: "soil1", label: "Soil node", radio: "wifi" as const, distanceM: 10, walls: 1, sf: 7, intervalS: 300, qos: 0 as const, batteryMah: 3000, topic: "farm/soil1/moisture" };
  const plain = nodeSketch(node, { host: "broker.example.local", tls: false, user: "soil1" });
  assert.match(plain, /#include <PubSubClient\.h>/);
  assert.match(plain, /MQTT_PORT = 1883/);
  assert.match(plain, /esp_deep_sleep\(SLEEP_US\)/);
  assert.match(plain, /300ULL/);
  assert.match(plain, /mqtt\.publish\(TOPIC, payload\);/);
  const tls = nodeSketch({ ...node, qos: 1 }, { host: "broker.example.local", tls: true, user: "soil1" });
  assert.match(tls, /MQTT_PORT = 8883/);
  assert.match(tls, /WiFiClientSecure net;/);
  assert.match(tls, /^\s*mqtt\.publish\(TOPIC, payload\);$/m, "the QoS note sits on its own line, so the call still compiles");
});
