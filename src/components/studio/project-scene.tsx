"use client";

// "Real world" view for a virtual build: the object the project makes (a dustbin, a traffic light,
// a room, a robot car…) drawn and animated from the running simulation, with the inputs a person
// would change (bring a hand close, turn off the lights, walk into the room). Nothing here decides
// the outcome: the lid angle, lamp, motors and displays come from the learner's own wiring and code.

import type { PartView, PlacedPart, StudioDoc } from "@/lib/studio/circuit";
import type { PartType } from "@/lib/studio/parts";
import { makeLook, outOf, type SceneKind } from "@/lib/studio/experiments/build-projects";

type Props = {
  scene: SceneKind; doc: StudioDoc; views: Record<string, PartView>; running: boolean;
  onSet: (partId: string, key: string, value: number | boolean) => void;
  onPress: (partId: string, down: boolean) => void;
  cases?: { name: string; seen: boolean }[];
};

const LED_HEX: Record<string, string> = { red: "#ff3b30", green: "#34c759", yellow: "#ffcc00", blue: "#0a84ff", white: "#f5f5f7", orange: "#ff9500" };

/** Inputs a person changes in the real world, labelled for the scene. */
function controls(scene: SceneKind, doc: StudioDoc, onSet: Props["onSet"], onPress: Props["onPress"]) {
  const out: React.ReactNode[] = [];
  const parts = (t: PartType) => doc.parts.filter((p) => p.type === t);
  const slider = (p: PlacedPart, key: string, label: string, min: number, max: number, step: number, unit: string, fallback: number, k?: string) => {
    const v = Number(p.props[key] ?? fallback);
    out.push(<label key={k ?? `${p.id}-${key}`} className="rw-control"><span>{label}: <b>{unit === "%" ? Math.round(v * 100) : v}{unit === "%" ? " %" : unit ? ` ${unit}` : ""}</b></span><input type="range" min={min} max={max} step={step} value={v} aria-label={label} onChange={(e) => onSet(p.id, key, Number(e.target.value))} /></label>);
  };
  const toggle = (p: PlacedPart, key: string, label: string, k?: string) => out.push(<label key={k ?? `${p.id}-${key}`} className="rw-control rw-toggle"><input type="checkbox" checked={Boolean(p.props[key])} onChange={(e) => onSet(p.id, key, e.target.checked)} /> {label}</label>);
  const distanceLabel: Partial<Record<SceneKind, string>> = { dustbin: "Hand distance from the bin", parking: "Distance to the wall", robot: "Obstacle ahead", cane: "Obstacle distance", tank: "Distance to the water", ruler: "Object distance" };
  for (const p of parts("ultrasonic")) slider(p, "distance", distanceLabel[scene] ?? "Distance", 2, 200, 1, "cm", 60);
  for (const p of parts("pir")) toggle(p, "motion", scene === "room" ? "Someone walks into the room" : "Someone moves in front of the sensor");
  for (const p of parts("light-sensor")) slider(p, "light", scene === "room" || scene === "streetlight" ? "Daylight" : "Light", 0, 1, 0.01, "%", 0.6);
  for (const p of parts("soil-moisture")) slider(p, "moisture", "Soil moisture", 0, 1, 0.01, "%", 0.3);
  for (const p of parts("dht22")) { slider(p, "celsius", "Air temperature", -10, 50, 1, "°C", 24); slider(p, "humidity", "Humidity", 0, 100, 1, "%RH", 55, `${p.id}-hum`); }
  parts("line-sensor").forEach((p, i) => toggle(p, "black", `Black line under the ${i === 0 ? "left" : "right"} sensor`));
  for (const p of parts("potentiometer")) slider(p, "position", scene === "collar" ? "Collar battery" : "Knob", 0, 1, 0.01, "%", 0.5);
  for (const p of parts("tilt-switch")) toggle(p, "tilted", scene === "collar" ? "Cow lowers its head (collar tilts)" : "Tilted");
  for (const p of parts("button")) out.push(<button key={p.id} type="button" className="btn rw-press" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onPress(p.id, true); }} onPointerUp={() => onPress(p.id, false)} onPointerCancel={() => onPress(p.id, false)} onKeyDown={(e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); onPress(p.id, true); } }} onKeyUp={(e) => { if (e.key === " " || e.key === "Enter") onPress(p.id, false); }}>Hold the button</button>);
  return out;
}

export function ProjectScene(p: Props) {
  const look = makeLook(p.doc, (id) => { const part = p.doc.parts.find((x) => x.id === id); return part ? outOf(part.type, p.views[id] ?? {}) : undefined; });
  const prop = (t: PartType, key: string, fallback: number, nth = 0) => Number(p.doc.parts.filter((x) => x.type === t)[nth]?.props[key] ?? fallback);
  const flagOf = (t: PartType, key: string, nth = 0) => Boolean(p.doc.parts.filter((x) => x.type === t)[nth]?.props[key]);
  const ledOn = (colour?: string) => look.led(colour as never);
  const ledColour = (colour?: string) => (colour ? LED_HEX[colour] : LED_HEX[String(p.doc.parts.find((x) => x.type === "led")?.props.colour ?? "red")]) ?? "#ff3b30";
  const dist = prop("ultrasonic", "distance", 60);
  const spin = (speed: number) => (speed === 0 ? undefined : { animation: `rw-spin ${Math.max(0.15, 0.9 - Math.abs(speed) * 0.7)}s linear infinite${speed < 0 ? " reverse" : ""}` });
  const lcd = look.text("lcd1602").split("\n");
  const sky = (light: number) => `rgb(${Math.round(20 + light * 120)}, ${Math.round(30 + light * 160)}, ${Math.round(60 + light * 190)})`;

  let art: React.ReactNode;
  switch (p.scene) {
    case "dustbin": {
      const angle = Math.max(0, Math.min(180, look.servo() ?? 0));
      const handX = 196 + Math.min(200, dist) * 0.55;
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Smart dustbin: lid ${angle >= 60 ? "open" : angle > 10 ? "partly open" : "closed"} (servo ${angle}°), hand ${dist} cm away`}>
        <rect x="0" y="0" width="320" height="200" fill="#eef3f7" /><rect x="0" y="170" width="320" height="30" fill="#c9b79c" />
        <polygon points="70,80 180,80 170,172 80,172" fill="#3a7d44" stroke="#24502c" strokeWidth="2" />
        <rect x="104" y="96" width="42" height="16" rx="3" fill="#1d2228" /><circle cx="115" cy="104" r="6" fill="#9aa4ad" /><circle cx="135" cy="104" r="6" fill="#9aa4ad" />
        {p.running ? <g stroke="#0a84ff" strokeWidth="1.5" fill="none" opacity="0.6"><path d="M150 96 q8 8 0 16" /><path d="M158 92 q12 12 0 24" /><path d="M166 88 q16 16 0 32" /></g> : null}
        <text x="125" y="150" textAnchor="middle" fontSize="11" fill="#e8f5e9">♻</text>
        <g transform={`rotate(${-angle * 0.95} 66 80)`}><rect x="64" y="72" width="122" height="10" rx="4" fill="#2f6a39" stroke="#1f4a28" strokeWidth="2" /><rect x="118" y="66" width="18" height="7" rx="2" fill="#24502c" /></g>
        <circle cx="66" cy="80" r="3.5" fill="#1d2228" />
        <g transform={`translate(${handX} 92)`}><path d="M0 0 q-14 -4 -22 4 l0 12 q10 8 26 2 l40 0 l0 -14 z" fill="#d8a47f" stroke="#a0704f" strokeWidth="1.5" /><rect x="44" y="-2" width="40" height="18" fill="#4a6fa5" /></g>
        <text x="312" y="18" fontSize="11" fill="#1d2228" textAnchor="end">Lid {angle}° · hand {dist} cm</text>
      </svg>;
      break;
    }
    case "traffic": {
      const t = look.text("traffic-light");
      const go = t === "G";
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Traffic light showing ${t ? t.split("").map((c) => ({ R: "red", Y: "yellow", G: "green" })[c]).join(" and ") : "nothing"}`}>
        <rect width="320" height="200" fill="#dfe7ee" /><rect y="140" width="320" height="60" fill="#55595e" /><g stroke="#f2f2f2" strokeWidth="4" strokeDasharray="18 14"><line x1="0" y1="170" x2="320" y2="170" /></g>
        <rect x="236" y="10" width="44" height="110" rx="8" fill="#20242a" /><rect x="254" y="120" width="8" height="30" fill="#555" />
        {(["R", "Y", "G"] as const).map((c, i) => <circle key={c} cx="258" cy={32 + i * 32} r="12" fill={t.includes(c) ? { R: "#ff3b30", Y: "#ffcc00", G: "#34c759" }[c] : "#3a3f46"} />)}
        <g transform={`translate(${go ? 120 : 150} 140)`} style={{ transition: "transform 1.2s ease" }}><rect x="0" y="0" width="70" height="22" rx="6" fill="#0a84ff" /><rect x="12" y="-12" width="42" height="14" rx="4" fill="#5ac8fa" /><circle cx="16" cy="24" r="7" fill="#222" /><circle cx="54" cy="24" r="7" fill="#222" /></g>
        <line x1="225" y1="140" x2="225" y2="200" stroke="#fff" strokeWidth="5" />
      </svg>;
      break;
    }
    case "led": case "torch": case "game": {
      const on = ledOn();
      const colour = ledColour();
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`The light is ${on ? "on" : "off"}`}>
        <rect width="320" height="200" fill="#1f2329" />
        {on ? <circle cx="160" cy="88" r="70" fill={colour} opacity="0.18" /> : null}
        <path d="M140 120 v-40 a20 20 0 0 1 40 0 v40 z" fill={on ? colour : "#5a5f66"} opacity={on ? 1 : 0.8} /><rect x="136" y="118" width="48" height="8" rx="2" fill="#9aa4ad" />
        <line x1="150" y1="126" x2="150" y2="170" stroke="#c8ccd2" strokeWidth="3" /><line x1="170" y1="126" x2="170" y2="160" stroke="#c8ccd2" strokeWidth="3" />
        {p.scene === "game" ? <text x="160" y="190" textAnchor="middle" fill="#e5e5ea" fontSize="13">{on ? "GO! Press now!" : "Wait for it…"}</text> : null}
        {p.scene === "torch" ? <text x="160" y="190" textAnchor="middle" fill="#e5e5ea" fontSize="12">Hold the button to switch the light on</text> : null}
      </svg>;
      break;
    }
    case "streetlight": {
      const light = prop("light-sensor", "light", 0.6), on = ledOn();
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`${light < 0.3 ? "Night" : "Day"}: street light ${on ? "on" : "off"}`}>
        <rect width="320" height="200" fill={sky(light)} />{light < 0.35 ? <circle cx="270" cy="34" r="14" fill="#f5f0d0" /> : <circle cx="270" cy="34" r="18" fill="#ffd60a" />}
        <rect y="170" width="320" height="30" fill="#3d4148" />
        <rect x="96" y="40" width="8" height="132" fill="#4a4f57" /><path d="M100 44 h50 v8 h-50 z" fill="#4a4f57" /><path d="M134 52 h32 l-6 10 h-20 z" fill="#2c3036" />
        {on ? <polygon points="140,62 160,62 200,170 100,170" fill="#ffe08a" opacity="0.45" /> : null}<ellipse cx="150" cy="62" rx="10" ry="4" fill={on ? "#fff3b0" : "#6b7078"} />
      </svg>;
      break;
    }
    case "alarm": {
      const motion = flagOf("pir", "motion"), loud = look.buzzer(), on = ledOn("red");
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`${motion ? "Someone is at the door" : "Nobody at the door"}; alarm ${loud ? "sounding" : "quiet"}`}>
        <rect width="320" height="200" fill="#e9e4dc" /><rect y="176" width="320" height="24" fill="#a8896b" />
        <rect x="120" y="40" width="80" height="136" fill="#8a5a3b" stroke="#5e3b25" strokeWidth="3" /><circle cx="186" cy="110" r="5" fill="#d4a843" />
        <circle cx="160" cy="26" r="12" fill={on ? "#ff3b30" : "#5a2a2a"} />{on ? <circle cx="160" cy="26" r="24" fill="#ff3b30" opacity="0.25" /> : null}
        {loud ? <text x="210" y="32" fontSize="18" fill="#c0392b">♪ BEEP ♪</text> : null}
        {motion ? <g transform="translate(220 92)"><circle cx="0" cy="0" r="12" fill="#d8a47f" /><rect x="-14" y="12" width="28" height="44" rx="8" fill="#5856d6" /><rect x="-12" y="56" width="10" height="28" fill="#333" /><rect x="2" y="56" width="10" height="28" fill="#333" /></g> : null}
      </svg>;
      break;
    }
    case "thermometer": case "monitor": case "weather": {
      const c = prop("dht22", "celsius", 24), h = prop("dht22", "humidity", 55), hot = ledOn("red");
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Display reads: ${lcd.join(" / ") || "blank"}`}>
        <rect width="320" height="200" fill={c > 30 ? "#ffe3d6" : c < 10 ? "#dceeff" : "#eef6ee"} />
        <rect x="40" y="50" width="200" height="70" rx="6" fill="#1f5f2a" /><rect x="52" y="60" width="176" height="50" rx="3" fill={look.text("lcd1602") ? "#9ed36a" : "#3a5a2a"} />
        {lcd.map((line, i) => <text key={i} x="58" y={80 + i * 22} fontFamily="ui-monospace, Menlo, Consolas, monospace" fontSize="16" fill="#123">{line}</text>)}
        <g transform="translate(270 40)"><rect x="-6" y="0" width="12" height="100" rx="6" fill="#fff" stroke="#999" /><rect x="-3" y={100 - Math.max(5, (c + 10) * 1.5)} width="6" height={Math.max(5, (c + 10) * 1.5)} fill="#e74c3c" /><circle cx="0" cy="104" r="10" fill="#e74c3c" /></g>
        {p.scene === "monitor" ? <g><circle cx="140" cy="150" r="9" fill={hot ? "#ff3b30" : "#5a2a2a"} /><text x="156" y="155" fontSize="12" fill="#333">{hot ? "Too hot!" : "Comfortable"}</text></g> : null}
        <text x="40" y="180" fontSize="11" fill="#333">Room: {c} °C, {h} %RH</text>
      </svg>;
      break;
    }
    case "dice": {
      const d = look.text("seven-segment");
      const pips: Record<string, [number, number][]> = { "1": [[0, 0]], "2": [[-1, -1], [1, 1]], "3": [[-1, -1], [0, 0], [1, 1]], "4": [[-1, -1], [1, -1], [-1, 1], [1, 1]], "5": [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], "6": [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] };
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Dice shows ${d || "nothing"}`}>
        <rect width="320" height="200" fill="#2d6a4f" />
        <rect x="110" y="50" width="100" height="100" rx="16" fill="#fafafa" stroke="#ccc" strokeWidth="2" />
        {(pips[d] ?? []).map(([x, y], i) => <circle key={i} cx={160 + x * 28} cy={100 + y * 28} r="9" fill="#1d1d1f" />)}
        {d && !pips[d] ? <text x="160" y="110" textAnchor="middle" fontSize="28">{d}</text> : null}
        <text x="160" y="180" textAnchor="middle" fill="#e5f5ec" fontSize="12">Press the button to throw</text>
      </svg>;
      break;
    }
    case "ruler": {
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Object ${dist} cm from the sensor`}>
        <rect width="320" height="200" fill="#f4f1ea" /><rect x="20" y="120" width="280" height="24" fill="#e8c26a" stroke="#b08a3a" />
        {Array.from({ length: 21 }, (_, i) => <g key={i}><line x1={30 + i * 13} y1="120" x2={30 + i * 13} y2={i % 5 ? 128 : 134} stroke="#5a4520" /><text x={30 + i * 13} y="142" fontSize="7" textAnchor="middle" fill="#5a4520">{i % 5 ? "" : i * 10}</text></g>)}
        <rect x="14" y="88" width="20" height="30" rx="3" fill="#1d6fb8" /><circle cx="24" cy="96" r="5" fill="#ccc" /><circle cx="24" cy="110" r="5" fill="#ccc" />
        <rect x={30 + Math.min(200, dist) * 1.3} y="70" width="16" height="50" fill="#ff9500" />
        <text x="20" y="30" fontSize="12" fill="#333">Real distance {dist} cm. Compare with what your sketch prints.</text>
      </svg>;
      break;
    }
    case "servo": {
      const a = look.servo() ?? 90;
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Servo horn at ${a}°`}>
        <rect width="320" height="200" fill="#eef1f5" /><path d="M80 150 a80 80 0 0 1 160 0" fill="none" stroke="#c7cdd4" strokeWidth="2" />
        {[0, 45, 90, 135, 180].map((d) => <text key={d} x={160 - 92 * Math.cos((d * Math.PI) / 180)} y={150 - 92 * Math.sin((d * Math.PI) / 180)} fontSize="10" textAnchor="middle" fill="#666">{d}°</text>)}
        <rect x="130" y="150" width="60" height="34" rx="4" fill="#1f5fd1" /><circle cx="160" cy="150" r="10" fill="#fff" />
        <g transform={`rotate(${-a} 160 150)`}><rect x="160" y="146" width="70" height="8" rx="4" fill="#f8f8f8" stroke="#888" /></g>
      </svg>;
      break;
    }
    case "wheel": {
      const s = look.motor(0);
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Motor ${s > 0 ? "forward" : s < 0 ? "reverse" : "stopped"} at ${Math.round(Math.abs(s) * 100)} %`}>
        <rect width="320" height="200" fill="#eef1f5" />
        <g style={{ transformOrigin: "160px 100px", ...spin(s) }}><circle cx="160" cy="100" r="60" fill="#222" /><circle cx="160" cy="100" r="40" fill="#f0c419" />{[0, 60, 120].map((d) => <rect key={d} x="156" y="62" width="8" height="76" fill="#b8860b" transform={`rotate(${d} 160 100)`} />)}</g>
        <text x="160" y="190" textAnchor="middle" fontSize="13" fill="#333">{s > 0 ? "Forward" : s < 0 ? "Reverse" : "Stopped"} · {Math.round(Math.abs(s) * 100)} %</text>
      </svg>;
      break;
    }
    case "plant": {
      const m = prop("soil-moisture", "moisture", 0.3), dry = m < 0.35;
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Plant ${dry ? "wilting, soil dry" : "healthy"}; ${ledOn("red") ? "red light on" : ""} ${ledOn("green") ? "green light on" : ""}`}>
        <rect width="320" height="200" fill="#f3efe6" />
        <path d="M110 120 h100 l-12 70 h-76 z" fill="#c0643a" /><rect x="106" y="112" width="108" height="12" rx="3" fill="#a5532f" /><rect x="114" y="114" width="92" height="8" fill={`rgb(${Math.round(150 - m * 90)}, ${Math.round(110 - m * 60)}, ${Math.round(70 - m * 40)})`} />
        <path d={dry ? "M160 114 q-4 -40 -30 -46" : "M160 114 q0 -50 -4 -76"} stroke="#3b7d3b" strokeWidth="5" fill="none" />
        <ellipse cx={dry ? 128 : 140} cy={dry ? 78 : 50} rx="20" ry="9" fill="#4caf50" transform={`rotate(${dry ? 40 : -20} ${dry ? 128 : 140} ${dry ? 78 : 50})`} /><ellipse cx={dry ? 150 : 176} cy={dry ? 92 : 60} rx="18" ry="8" fill="#43a047" transform={`rotate(${dry ? 60 : 20} ${dry ? 150 : 176} ${dry ? 92 : 60})`} />
        <rect x="200" y="96" width="8" height="40" fill="#1b5e20" />
        <circle cx="250" cy="60" r="10" fill={ledOn("red") ? "#ff3b30" : "#5a2a2a"} /><circle cx="250" cy="90" r="10" fill={ledOn("green") ? "#34c759" : "#204a2a"} />
        <text x="266" y="64" fontSize="10" fill="#333">water me</text><text x="266" y="94" fontSize="10" fill="#333">OK</text>
      </svg>;
      break;
    }
    case "parking": {
      const x = 40 + Math.min(150, dist) * 1.2;
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Car ${dist} cm from the wall; ${ledOn("red") ? "red" : ledOn("green") ? "green" : "no"} light${look.buzzer() ? ", beeping" : ""}`}>
        <rect width="320" height="200" fill="#d9dde2" /><rect x="0" y="0" width="22" height="200" fill="#8e8e93" /><rect y="160" width="320" height="40" fill="#5b6067" />
        <g transform={`translate(${x} 112)`}><rect x="0" y="10" width="110" height="34" rx="8" fill="#e63946" /><rect x="20" y="-6" width="64" height="20" rx="6" fill="#a8dadc" /><circle cx="22" cy="46" r="10" fill="#222" /><circle cx="88" cy="46" r="10" fill="#222" /><rect x="-4" y="22" width="6" height="10" fill="#333" /></g>
        <circle cx="270" cy="30" r="10" fill={ledOn("green") ? "#34c759" : "#204a2a"} /><circle cx="296" cy="30" r="10" fill={ledOn("red") ? "#ff3b30" : "#5a2a2a"} />
        {look.buzzer() ? <text x="230" y="64" fontSize="16" fill="#c0392b">BEEEEP</text> : null}
        <text x="30" y="20" fontSize="11" fill="#333">{dist} cm to the wall</text>
      </svg>;
      break;
    }
    case "room": {
      const light = prop("light-sensor", "light", 0.6), motion = flagOf("pir", "motion"), lamp = look.relay();
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`${light < 0.3 ? "Night" : "Day"}; ${motion ? "someone in the room" : "room empty"}; lamp ${lamp ? "on" : "off"}`}>
        <rect width="320" height="200" fill={lamp ? "#fff4c9" : `rgb(${Math.round(40 + light * 190)}, ${Math.round(42 + light * 190)}, ${Math.round(50 + light * 190)})`} />
        <rect x="220" y="40" width="70" height="60" fill={sky(light)} stroke="#6b5b4b" strokeWidth="4" /><line x1="255" y1="40" x2="255" y2="100" stroke="#6b5b4b" strokeWidth="3" />
        <rect y="170" width="320" height="30" fill="#8d6e63" />
        <line x1="120" y1="0" x2="120" y2="30" stroke="#333" strokeWidth="2" /><path d="M100 30 h40 l-8 18 h-24 z" fill="#555" /><circle cx="120" cy="52" r="7" fill={lamp ? "#ffe066" : "#777"} />
        {lamp ? <polygon points="108,52 132,52 190,170 50,170" fill="#ffe066" opacity="0.35" /> : null}
        {motion ? <g transform="translate(160 106)"><circle cx="0" cy="0" r="11" fill="#d8a47f" /><rect x="-13" y="11" width="26" height="36" rx="8" fill="#ff9500" /><rect x="-11" y="47" width="9" height="18" fill="#333" /><rect x="2" y="47" width="9" height="18" fill="#333" /></g> : null}
        <text x="10" y="16" fontSize="11" fill={light < 0.3 && !lamp ? "#eee" : "#333"}>Lamp {lamp ? "ON" : "off"}</text>
      </svg>;
      break;
    }
    case "tank": {
      const level = Math.max(0, Math.min(100, 100 - dist));
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Tank ${Math.round(level)} % full`}>
        <rect width="320" height="200" fill="#eef4f8" /><rect x="100" y="40" width="120" height="140" fill="#fff" stroke="#607d8b" strokeWidth="3" />
        <rect x="102" y={180 - level * 1.38} width="116" height={level * 1.38} fill="#4fc3f7" />
        <rect x="145" y="26" width="30" height="14" fill="#1d6fb8" />
        <circle cx="260" cy="60" r="10" fill={ledOn("green") ? "#34c759" : "#204a2a"} /><circle cx="260" cy="90" r="10" fill={ledOn("red") ? "#ff3b30" : "#5a2a2a"} />
        {look.buzzer() ? <text x="236" y="125" fontSize="14" fill="#c0392b">BEEP</text> : null}
        <text x="10" y="20" fontSize="11" fill="#333">Level {Math.round(level)} %</text>
      </svg>;
      break;
    }
    case "car": case "robot": case "line": {
      const l = look.motor(0), r = look.motor(1);
      const turn = (r - l) * 25;
      const forward = (l + r) / 2;
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Car: left wheel ${Math.round(l * 100)} %, right wheel ${Math.round(r * 100)} %${p.scene === "robot" ? `; obstacle ${dist} cm ahead` : ""}`}>
        <rect width="320" height="200" fill={p.scene === "line" ? "#f5f5f5" : "#cfd8dc"} />
        {p.scene === "line" ? <path d={flagOf("line-sensor", "black", 0) ? "M120 200 C130 120 90 60 60 0" : flagOf("line-sensor", "black", 1) ? "M200 200 C190 120 230 60 260 0" : "M160 200 L160 0"} stroke="#111" strokeWidth="16" fill="none" /> : <g stroke="#fff" strokeWidth="3" strokeDasharray="14 12" style={forward ? { animation: `rw-road ${Math.max(0.2, 1 - Math.abs(forward) * 0.7)}s linear infinite${forward < 0 ? " reverse" : ""}` } : undefined}><line x1="80" y1="0" x2="80" y2="200" /><line x1="240" y1="0" x2="240" y2="200" /></g>}
        {p.scene === "robot" ? <rect x="100" y={Math.max(4, 70 - Math.min(150, dist) * 0.45)} width="120" height="14" fill="#795548" /> : null}
        <g transform={`rotate(${turn} 160 120)`}>
          <rect x="128" y="90" width="64" height="70" rx="10" fill="#0a84ff" /><rect x="140" y="96" width="40" height="20" rx="4" fill="#1d2228" />
          <g style={{ transformOrigin: "122px 140px", ...spin(l) }}><rect x="114" y="122" width="16" height="36" rx="4" fill="#222" /><line x1="114" y1="140" x2="130" y2="140" stroke="#888" /></g>
          <g style={{ transformOrigin: "198px 140px", ...spin(r) }}><rect x="190" y="122" width="16" height="36" rx="4" fill="#222" /><line x1="190" y1="140" x2="206" y2="140" stroke="#888" /></g>
          {p.scene === "line" ? <g><circle cx="146" cy="88" r="4" fill={flagOf("line-sensor", "black", 0) ? "#ff3b30" : "#34c759"} /><circle cx="174" cy="88" r="4" fill={flagOf("line-sensor", "black", 1) ? "#ff3b30" : "#34c759"} /></g> : null}
        </g>
        <text x="8" y="16" fontSize="11" fill="#222">Left {Math.round(l * 100)} % · Right {Math.round(r * 100)} % · {l === 0 && r === 0 ? "stopped" : l * r < 0 ? "spinning on the spot" : Math.abs(l - r) > 0.2 ? (r > l ? "turning left" : "turning right") : forward > 0 ? "forward" : "reverse"}</text>
      </svg>;
      break;
    }
    case "dashboard": {
      const temp = prop("dht22", "celsius", 24);
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Dashboard: room at ${temp} °C`}>
        <rect width="320" height="200" fill="#0f172a" /><text x="14" y="24" fill="#e2e8f0" fontSize="13">Telemetry dashboard</text>
        <text x="14" y="46" fill="#94a3b8" fontSize="10">Plots the JSON messages your sketch prints (Serial). Check the Serial tab.</text>
        <rect x="14" y="60" width="292" height="120" rx="6" fill="#111c33" stroke="#334155" />
        <text x="24" y="110" fill="#38bdf8" fontSize="34">{temp} °C</text><text x="24" y="134" fill="#94a3b8" fontSize="11">sensor value now</text>
      </svg>;
      break;
    }
    case "collar": {
      const tilted = flagOf("tilt-switch", "tilted"), low = ledOn("red");
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Cow ${tilted ? "grazing" : "standing"}; ${low ? "low battery light on" : "battery OK"}`}>
        <rect width="320" height="200" fill="#cde8b5" /><rect y="160" width="320" height="40" fill="#7cb342" />
        <g transform={`translate(110 70)`}><ellipse cx="60" cy="50" rx="70" ry="34" fill="#fff" stroke="#333" strokeWidth="2" /><circle cx="40" cy="44" r="10" fill="#333" /><circle cx="84" cy="58" r="12" fill="#333" />
          <g transform={`rotate(${tilted ? 50 : 0} 128 40)`}><ellipse cx="146" cy="38" rx="22" ry="16" fill="#fff" stroke="#333" strokeWidth="2" /><rect x="122" y="30" width="10" height="20" fill="#1d6fb8" /><circle cx="127" cy="26" r="4" fill={low ? "#ff3b30" : "#444"} /></g>
          {[10, 40, 80, 110].map((x) => <rect key={x} x={x} y="76" width="10" height="20" fill="#fff" stroke="#333" />)}</g>
        <text x="10" y="20" fontSize="11" fill="#1b5e20">Collar battery {Math.round(prop("potentiometer", "position", 0.5) * 100)} %{low ? " · LOW" : ""}</text>
      </svg>;
      break;
    }
    case "cane": {
      const s = look.motor(0);
      art = <svg viewBox="0 0 320 200" role="img" aria-label={`Obstacle ${dist} cm away; vibration ${Math.round(s * 100)} %`}>
        <rect width="320" height="200" fill="#eceff1" /><rect y="170" width="320" height="30" fill="#b0bec5" />
        <rect x={60 + Math.min(200, dist) * 1.1} y="80" width="24" height="90" fill="#8d6e63" />
        <g transform="translate(40 70)"><circle cx="0" cy="0" r="11" fill="#d8a47f" /><rect x="-12" y="11" width="24" height="44" rx="8" fill="#26a69a" /><rect x="10" y="20" width="24" height="12" rx="3" fill="#1d6fb8" style={s > 0 ? { animation: "rw-buzz 0.08s linear infinite" } : undefined} /></g>
        <text x="10" y="20" fontSize="11" fill="#333">Obstacle {dist} cm · vibration {Math.round(s * 100)} %</text>
      </svg>;
      break;
    }
    default: art = null;
  }

  return <details className="ms-realworld" open aria-label="Real world view" data-testid="real-world">
    <summary><strong>Real world</strong> <small className="muted">{p.running ? "your code is running" : "press ▶ Run to bring it to life"}</small></summary>
    <div className="rw-art">{art}</div>
    <div className="rw-controls">{controls(p.scene, p.doc, p.onSet, p.onPress)}</div>
    {p.cases?.length ? <ul className="rw-cases" aria-label="What to try">{p.cases.map((c) => <li key={c.name} className={c.seen ? "seen" : ""}><span aria-hidden="true">{c.seen ? "✓" : "○"}</span> {c.name}{c.seen ? <span className="sr-only"> (seen working)</span> : null}</li>)}</ul> : null}
  </details>;
}
