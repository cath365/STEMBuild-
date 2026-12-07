// IoT sandbox: an MQTT broker, radio links and battery-powered nodes, modelled on the real specs.
//
//  • MQTT topic matching follows MQTT 3.1.1 §4.7: '/' separates levels, '+' matches one level,
//    '#' (last level only) matches any number of levels including the parent, and filters starting
//    with a wildcard do not match topics starting with '$'.
//  • Radio: log-distance path loss PL(d) = PL(d₀) + 10·n·log₁₀(d/d₀) + wall losses; received power
//    RSSI = Ptx + antenna gains − PL; packets fail more often as RSSI approaches the receiver's
//    sensitivity. Sensitivities and powers are typical datasheet values (labelled as typical).
//  • LoRa time-on-air uses Semtech's formula (SX127x datasheet / AN1200.13).
//  • Battery life = capacity ÷ average current over a wake/sleep cycle.

// ───────────────────────────── MQTT ─────────────────────────────

/** Is `filter` a valid MQTT subscription filter? */
export function validFilter(filter: string) {
  if (!filter || filter.length > 256) return false;
  const levels = filter.split("/");
  return levels.every((l, i) => (l.includes("#") ? l === "#" && i === levels.length - 1 : !l.includes("+") || l === "+"));
}

/** Is `topic` a valid topic to publish to (no wildcards)? */
export const validTopic = (topic: string) => Boolean(topic) && topic.length <= 256 && !/[+#]/.test(topic);

/** MQTT 3.1.1 topic matching. */
export function topicMatches(filter: string, topic: string) {
  if (!validFilter(filter) || !validTopic(topic)) return false;
  if (topic.startsWith("$") && (filter.startsWith("+") || filter.startsWith("#"))) return false;
  const f = filter.split("/"), t = topic.split("/");
  for (let i = 0; i < f.length; i++) {
    if (f[i] === "#") return true;
    if (i >= t.length) return false;
    if (f[i] !== "+" && f[i] !== t[i]) return false;
  }
  return f.length === t.length;
}

export type Message = { id: number; t: number; from: string; topic: string; payload: string; qos: 0 | 1; retain: boolean; tls: boolean };
export type Delivery = { msg: Message; to: string; filter: string };

export type BrokerConfig = { tls: boolean; requireAuth: boolean; acl: boolean };
export type Client = { id: string; username?: string; password?: string; subscriptions: { filter: string; qos: 0 | 1 }[]; /** Topics this client may publish to under the ACL. */ allowPublish: string[] };

export type PublishResult = { ok: true; deliveries: Delivery[] } | { ok: false; reason: string };

/** A small but faithful broker: retained messages, ACLs, auth, QoS 0/1 delivery to matching subscriptions. */
export class Broker {
  retained = new Map<string, Message>();
  clients = new Map<string, Client>();
  log: Message[] = [];
  private nextId = 1;
  constructor(public config: BrokerConfig, public credentials: Record<string, string> = {}) {}

  connect(client: Client): { ok: true; retained: Delivery[] } | { ok: false; reason: string } {
    if (this.config.requireAuth && (!client.username || this.credentials[client.username] !== client.password)) return { ok: false, reason: "CONNACK 5: not authorised (wrong or missing username/password)" };
    this.clients.set(client.id, client);
    const retained: Delivery[] = [];
    for (const sub of client.subscriptions) for (const msg of this.retained.values()) if (topicMatches(sub.filter, msg.topic)) retained.push({ msg, to: client.id, filter: sub.filter });
    return { ok: true, retained };
  }

  publish(from: string, topic: string, payload: string, qos: 0 | 1, retain: boolean, t: number): PublishResult {
    const client = this.clients.get(from);
    if (!client) return { ok: false, reason: "not connected" };
    if (!validTopic(topic)) return { ok: false, reason: "invalid topic (no wildcards in a publish topic)" };
    if (this.config.acl && !client.allowPublish.some((f) => topicMatches(f, topic))) return { ok: false, reason: `ACL: ${from} may not publish to ${topic}` };
    const msg: Message = { id: this.nextId++, t, from, topic, payload, qos, retain, tls: this.config.tls };
    this.log.push(msg);
    if (this.log.length > 500) this.log.shift();
    if (retain) { if (payload === "") this.retained.delete(topic); else this.retained.set(topic, msg); }
    const deliveries: Delivery[] = [];
    for (const c of this.clients.values()) {
      const sub = c.subscriptions.find((s) => topicMatches(s.filter, topic));
      if (sub && c.id !== from) deliveries.push({ msg: { ...msg, qos: Math.min(qos, sub.qos) as 0 | 1 }, to: c.id, filter: sub.filter });
    }
    return { ok: true, deliveries };
  }
}

/** What someone sniffing the network sees: the payload in clear text, or ciphertext under TLS. */
export function onTheWire(msg: Message) {
  if (!msg.tls) return `MQTT PUBLISH topic="${msg.topic}" payload="${msg.payload}"`;
  let h = 2166136261;
  for (const ch of msg.topic + msg.payload + msg.id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const hex = Array.from({ length: 12 }, (_, i) => ((h >>> ((i % 4) * 8)) ^ (i * 37)) & 255).map((b) => b.toString(16).padStart(2, "0")).join("");
  return `TLS 1.2 application data: ${hex}… (${msg.topic.length + msg.payload.length + 29} bytes, unreadable)`;
}

// ───────────────────────────── Radio ─────────────────────────────

export type RadioKind = "wifi" | "ble" | "lora";
export const RADIOS: Record<RadioKind, { label: string; txDbm: number; pl1m: number; exponent: number; wallDb: number; sensitivityDbm: number; note: string }> = {
  wifi: { label: "Wi-Fi 2.4 GHz", txDbm: 19.5, pl1m: 40, exponent: 3, wallDb: 8, sensitivityDbm: -88, note: "Fast and needs a router, but power-hungry and short-ranged through brick walls." },
  ble: { label: "Bluetooth Low Energy", txDbm: 0, pl1m: 40, exponent: 2.8, wallDb: 8, sensitivityDbm: -94, note: "Very low power, phone-friendly, but range is tens of metres at most." },
  lora: { label: "LoRa 868 MHz (SF7–SF12)", txDbm: 14, pl1m: 31.5, exponent: 2.9, wallDb: 6, sensitivityDbm: -123, note: "Kilometres of range at a tiny data rate. Higher spreading factor = more range, longer airtime, more battery." },
};

/** Semtech SX127x sensitivity at 125 kHz bandwidth, per spreading factor (datasheet table, typical). */
export const LORA_SENSITIVITY: Record<number, number> = { 7: -123, 8: -126, 9: -129, 10: -132, 11: -134.5, 12: -137 };

export function pathLossDb(kind: RadioKind, distanceM: number, walls: number) {
  const r = RADIOS[kind];
  return r.pl1m + 10 * r.exponent * Math.log10(Math.max(1, distanceM)) + walls * r.wallDb;
}

export function linkBudget(kind: RadioKind, distanceM: number, walls: number, sf = 7) {
  const r = RADIOS[kind];
  const rssi = r.txDbm - pathLossDb(kind, distanceM, walls);
  const sensitivity = kind === "lora" ? LORA_SENSITIVITY[sf] : r.sensitivityDbm;
  const margin = rssi - sensitivity;
  // Packet error rate: near 0 with 10 dB of margin, 50 % at the sensitivity limit, ~100 % well below it.
  const per = 1 / (1 + Math.exp(margin / 2));
  return { rssi, sensitivity, margin, per };
}

/** LoRa time on air in ms (Semtech formula). Explicit header, CRC on, 125 kHz, 8-symbol preamble by default. */
export function loraTimeOnAirMs(payloadBytes: number, sf: number, bwHz = 125_000, codingRate = 1, preamble = 8, explicitHeader = true, crc = true) {
  const tSym = (2 ** sf / bwHz) * 1000;
  const de = tSym > 16 ? 1 : 0;
  const h = explicitHeader ? 0 : 1;
  const tPreamble = (preamble + 4.25) * tSym;
  const num = 8 * payloadBytes - 4 * sf + 28 + 16 * (crc ? 1 : 0) - 20 * h;
  const payloadSymbols = 8 + Math.max(Math.ceil(num / (4 * (sf - 2 * de))) * (codingRate + 4), 0);
  return tPreamble + payloadSymbols * tSym;
}

// ───────────────────────────── Power ─────────────────────────────

/** Typical currents (mA) and wake times. Real boards vary: measure yours with the electronic load or a meter. */
export const NODE_POWER: Record<RadioKind, { activeMa: number; wakeS: (payloadBytes: number, sf: number) => number; sleepMa: number; note: string }> = {
  wifi: { activeMa: 120, wakeS: () => 2.5, sleepMa: 0.15, note: "ESP32: ~2–3 s awake to join Wi-Fi and publish at ~100–150 mA average; dev boards sleep at ~0.1–1 mA because of their regulator and USB chip (a bare module reaches ~10 µA)." },
  ble: { activeMa: 15, wakeS: () => 0.05, sleepMa: 0.005, note: "nRF52-class BLE advertising: a few ms of radio at ~5–15 mA, µA-level sleep." },
  lora: { activeMa: 45, wakeS: (b, sf) => 0.1 + loraTimeOnAirMs(b, sf) / 1000, sleepMa: 0.01, note: "SX1276 transmits at ~30–120 mA depending on power; airtime grows fast with spreading factor." },
};

export function batteryLifeDays(kind: RadioKind, intervalS: number, capacityMah: number, payloadBytes = 20, sf = 7) {
  const p = NODE_POWER[kind];
  const awake = Math.min(intervalS, p.wakeS(payloadBytes, sf));
  const avgMa = (p.activeMa * awake + p.sleepMa * (intervalS - awake)) / intervalS;
  // Use 80 % of nominal capacity: self-discharge, cold and cut-off voltage.
  return { avgMa, days: (capacityMah * 0.8) / avgMa / 24 };
}

// ───────────────────────────── Farm scenario ─────────────────────────────

export type Node = { id: string; label: string; radio: RadioKind; distanceM: number; walls: number; sf: number; intervalS: number; qos: 0 | 1; batteryMah: number; topic: string };
export type Rule = { id: string; topic: string; below: number; publishTopic: string; payloadOn: string; payloadOff: string };

export type FarmState = {
  t: number;
  moisture: number;   // % volumetric, field soil
  tankPct: number;
  pumpOn: boolean;
  temperature: number;
  stats: { sent: number; lost: number; retries: number };
};

/** Soil dries in sun, the pump wets it and drains the tank; temperature follows the day. */
export function stepFarm(s: FarmState, dtS: number): FarmState {
  const hour = (s.t / 3600) % 24;
  const sun = Math.max(0, Math.sin(((hour - 6) / 12) * Math.PI));
  const dry = (0.004 + 0.012 * sun) * dtS / 60;
  const wet = s.pumpOn && s.tankPct > 0 ? 0.35 * dtS / 60 : 0;
  return {
    ...s,
    t: s.t + dtS,
    moisture: Math.min(45, Math.max(5, s.moisture - dry + wet)),
    tankPct: Math.max(0, s.tankPct - (s.pumpOn ? 0.08 * dtS / 60 : 0) + 0.01 * dtS / 60),
    temperature: 17 + 12 * sun,
  };
}

/** Arduino sketch for a real ESP32 doing what this node does (PubSubClient library). */
export function nodeSketch(node: Node, broker: { host: string; tls: boolean; user: string }) {
  return `// ${node.label}: publishes soil moisture to MQTT. Generated by STEMBuild IoT sandbox.
// Board: ESP32. Libraries: PubSubClient (Nick O'Leary)${broker.tls ? ", WiFiClientSecure" : ""}.
#include <WiFi.h>
#include <${broker.tls ? "WiFiClientSecure" : "WiFiClient"}.h>
#include <PubSubClient.h>

const char* WIFI_SSID = "your-wifi";
const char* WIFI_PASS = "your-password";       // never commit real passwords to shared code
const char* MQTT_HOST = "${broker.host}";
const int   MQTT_PORT = ${broker.tls ? 8883 : 1883};
const char* MQTT_USER = "${broker.user}";
const char* MQTT_PASS = "change-me";
const char* TOPIC     = "${node.topic}";
const int   SOIL_PIN  = 34;                    // ADC1 pin: works while Wi-Fi is on
const uint64_t SLEEP_US = ${node.intervalS}ULL * 1000000ULL;

${broker.tls ? "WiFiClientSecure net;" : "WiFiClient net;"}
PubSubClient mqtt(net);

void setup() {
  Serial.begin(115200);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  for (int i = 0; i < 40 && WiFi.status() != WL_CONNECTED; i++) delay(250);
  if (WiFi.status() != WL_CONNECTED) { esp_deep_sleep(SLEEP_US); }
${broker.tls ? "  net.setInsecure();   // for testing only: in production load the broker's CA certificate\n" : ""}  mqtt.setServer(MQTT_HOST, MQTT_PORT);
  if (mqtt.connect("${node.id}", MQTT_USER, MQTT_PASS)) {
    int raw = analogRead(SOIL_PIN);                       // dry ≈ 3200, wet ≈ 1400 on a capacitive probe: calibrate yours
    float pct = constrain(map(raw, 3200, 1400, 0, 45), 0, 45);
    char payload[16];
    snprintf(payload, sizeof payload, "%.1f", pct);
${node.qos === 1 ? "    // Note: PubSubClient publishes at QoS 0. For QoS 1 acknowledgements use a library that supports it (e.g. arduino-mqtt).\n" : ""}    mqtt.publish(TOPIC, payload);
    mqtt.loop();
    delay(100);
  }
  esp_deep_sleep(SLEEP_US);                               // wake every ${node.intervalS} s
}

void loop() {}
`;
}
