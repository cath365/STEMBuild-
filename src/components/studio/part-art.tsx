// SVG artwork for Maker Studio parts, drawn at the part's own size (origin at its top-left).
import type { PartView, PlacedPart } from "@/lib/studio/circuit";
import { KEYPAD_KEYS, PART_BY_TYPE, ldrOhms } from "@/lib/studio/parts";
import { BAND_COLOURS, bandsFromResistor, formatSI } from "@/lib/electronics";
import { BB_COLUMNS, BB_ROWS_BOTTOM, BB_ROWS_TOP, RAIL_SPLIT_AFTER, columnX, railColumn, rowY } from "@/lib/studio/breadboard";

const PCB_BLUE = "#1d4f91", PCB_GREEN = "#1f6f4a", PCB_EDGE = "#0e2a4f", SILK = "#e8f0f8";

// Seven-segment glyph (50 × 90), segments a–g.
const SEGMENT_PATHS: [string, string][] = [["a", "M6 0 h32 l-4 6 h-24 z"], ["b", "M40 2 v38 l-6 -4 v-30 z"], ["c", "M40 46 v38 l-6 -4 v-30 z"], ["d", "M6 86 h32 l-4 -6 h-24 z"], ["e", "M4 46 v38 l6 -4 v-30 z"], ["f", "M4 2 v38 l6 -4 v-30 z"], ["g", "M8 43 h28 l-4 4 h-20 z"]];

/** Straight legs from a body edge down to each pin. */
function Legs({ type, from, colour = "#9aa5b1", width = 2 }: { type: PlacedPart["type"]; from: number; colour?: string; width?: number }) {
  return <>{PART_BY_TYPE[type].pins.map((pin) => <line key={pin.id} x1={pin.x} y1={from} x2={pin.x} y2={pin.y} stroke={colour} strokeWidth={width} />)}</>;
}

function Label({ x, y, children, anchor = "middle", fill = SILK, size = 9 }: { x: number; y: number; children: React.ReactNode; anchor?: "start" | "middle" | "end"; fill?: string; size?: number }) {
  return <text x={x} y={y} textAnchor={anchor} fontSize={size} fontFamily="var(--ds-mono)" fill={fill}>{children}</text>;
}

function Board({ w, h, colour = PCB_BLUE, title }: { w: number; h: number; colour?: string; title?: string }) {
  return <g>
    <rect x={0} y={0} width={w} height={h - 8} rx={5} fill={colour} stroke={PCB_EDGE} strokeWidth={1.5} />
    <circle cx={7} cy={7} r={2.5} fill="#0b1f3a" /><circle cx={w - 7} cy={7} r={2.5} fill="#0b1f3a" />
    {title ? <Label x={w / 2} y={h - 14} size={8.5}>{title}</Label> : null}
  </g>;
}

export function PartArt({ part, view, pressed }: { part: PlacedPart; view?: PartView; pressed?: boolean }) {
  const def = PART_BY_TYPE[part.type];
  const { width: w, height: h } = def;
  const p = part.props;
  switch (part.type) {
    case "led": {
      const colour = view?.colour ?? "#ff3b30";
      const b = view?.brightness ?? 0;
      return <g>
        <line x1={14} y1={48} x2={14} y2={h} stroke="#9aa5b1" strokeWidth={2} />
        <line x1={30} y1={48} x2={30} y2={h - 6} stroke="#9aa5b1" strokeWidth={2} />
        {b > 0.02 ? <circle cx={22} cy={24} r={20 + b * 14} fill={colour} opacity={0.18 + b * 0.32} /> : null}
        <path d="M6 48 V24 a16 16 0 0 1 32 0 V48 Z" fill={view?.burnt ? "#3b3b3b" : colour} opacity={view?.burnt ? 1 : 0.35 + b * 0.65} stroke="rgba(0,0,0,.35)" />
        <rect x={4} y={44} width={36} height={6} rx={2} fill={view?.burnt ? "#2b2b2b" : colour} opacity={0.8} />
        {b > 0.3 ? <ellipse cx={16} cy={18} rx={4} ry={7} fill="#ffffff" opacity={0.55} /> : null}
        {view?.burnt ? <path d="M12 16 l8 10 l-4 4 l10 10" stroke="#ffb020" strokeWidth={2} fill="none" /> : null}
      </g>;
    }
    case "rgb-led": {
      const c = view?.channels ?? { r: 0, g: 0, b: 0 };
      const mix = `rgb(${Math.round(255 * c.r)},${Math.round(255 * c.g)},${Math.round(255 * c.b)})`;
      const glow = Math.max(c.r, c.g, c.b);
      return <g>
        {[11, 25, 39, 53].map((x, i) => <line key={x} x1={x} y1={52} x2={x} y2={i === 1 ? h : h - 4} stroke="#9aa5b1" strokeWidth={2} />)}
        {glow > 0.02 ? <circle cx={32} cy={26} r={22 + glow * 14} fill={mix} opacity={0.25 + glow * 0.3} /> : null}
        <path d="M12 52 V26 a20 20 0 0 1 40 0 V52 Z" fill={glow > 0.02 ? mix : "#e8eef5"} stroke="rgba(0,0,0,.3)" opacity={0.9} />
      </g>;
    }
    case "seven-segment": {
      const s = view?.segments ?? {};
      const seg = (id: string, d: string) => <path key={id} d={d} fill={(s[id] ?? 0) > 0.05 ? "#ff3b30" : "#3a1d1d"} opacity={(s[id] ?? 0) > 0.05 ? 0.4 + 0.6 * (s[id] ?? 0) : 1} />;
      return <g>
        <rect x={4} y={8} width={w - 8} height={h - 16} rx={4} fill="#151515" stroke="#000" />
        <g transform="translate(26 20) skewX(-6)">
          {seg("a", "M6 0 h32 l-4 6 h-24 z")}{seg("b", "M40 2 v38 l-6 -4 v-30 z")}{seg("c", "M40 46 v38 l-6 -4 v-30 z")}
          {seg("d", "M6 86 h32 l-4 -6 h-24 z")}{seg("e", "M4 46 v38 l6 -4 v-30 z")}{seg("f", "M4 2 v38 l6 -4 v-30 z")}{seg("g", "M8 43 h28 l-4 4 h-20 z")}
          <circle cx={50} cy={84} r={3.5} fill={(s.dp ?? 0) > 0.05 ? "#ff3b30" : "#3a1d1d"} />
        </g>
      </g>;
    }
    case "buzzer": {
      const sounding = (view?.frequency ?? 0) > 0;
      return <g>
        <line x1={22} y1={50} x2={22} y2={h} stroke="#9aa5b1" strokeWidth={2} /><line x1={38} y1={50} x2={38} y2={h} stroke="#9aa5b1" strokeWidth={2} />
        <circle cx={30} cy={28} r={24} fill="#1b1b1b" /><circle cx={30} cy={28} r={6} fill="#333" />
        <Label x={20} y={14} fill="#bbb">+</Label>
        {sounding ? <g className="studio-waves" stroke="#0172e5" fill="none" strokeWidth={2}><path d="M58 16 q8 12 0 24" /><path d="M64 10 q12 18 0 36" /></g> : null}
        {sounding ? <Label x={30} y={66} fill="#0e3462" size={8}>{Math.round(view!.frequency!)} Hz</Label> : null}
      </g>;
    }
    case "button":
      return <g>
        <line x1={14} y1={44} x2={14} y2={h} stroke="#9aa5b1" strokeWidth={2} /><line x1={42} y1={44} x2={42} y2={h} stroke="#9aa5b1" strokeWidth={2} />
        <rect x={4} y={6} width={48} height={42} rx={4} fill="#2a2f36" stroke="#111" />
        <circle cx={28} cy={27} r={pressed ? 12 : 13} fill={pressed ? "#c2410c" : "#ef5a1f"} stroke="#7a2a07" strokeWidth={pressed ? 3 : 1} />
      </g>;
    case "switch": {
      const right = p.position === "b";
      return <g>
        <Board w={w} h={h + 8} colour="#2a2f36" />
        <rect x={14} y={14} width={44} height={16} rx={3} fill="#111" />
        <rect x={right ? 38 : 16} y={11} width={18} height={22} rx={2} fill="#d9dee5" stroke="#8a95a3" />
        <Label x={14} y={44} fill="#9aa5b1">A</Label><Label x={58} y={44} fill="#9aa5b1">B</Label>
      </g>;
    }
    case "potentiometer": {
      const angle = -135 + Number(p.position ?? 0.5) * 270;
      return <g>
        {[16, 38, 60].map((x) => <line key={x} x1={x} y1={52} x2={x} y2={h} stroke="#9aa5b1" strokeWidth={2} />)}
        <rect x={4} y={10} width={68} height={46} rx={6} fill="#1f5fa0" stroke={PCB_EDGE} />
        <circle cx={38} cy={33} r={18} fill="#d9dee5" stroke="#8a95a3" />
        <line x1={38} y1={33} x2={38} y2={18} stroke="#0e3462" strokeWidth={3} strokeLinecap="round" transform={`rotate(${angle} 38 33)`} />
      </g>;
    }
    case "light-sensor": {
      const light = Number(p.light ?? 0.6);
      return <g>
        <Board w={w} h={h} colour={PCB_BLUE} title="LDR" />
        <circle cx={w / 2} cy={22} r={11} fill="#c8a25a" stroke="#6b5426" />
        <path d={`M${w / 2 - 6} 16 h4 v4 h4 v4 h4`} stroke="#6b3d12" strokeWidth={1.5} fill="none" />
        <circle cx={w - 14} cy={14} r={4} fill={view?.powered ? "#30d158" : "#334"} />
        <rect x={6} y={34} width={(w - 12) * light} height={4} rx={2} fill="#ffd60a" />
      </g>;
    }
    case "temp-sensor":
      return <g>
        {[10, 28, 46].map((x) => <line key={x} x1={x} y1={40} x2={x} y2={h} stroke="#9aa5b1" strokeWidth={2} />)}
        <path d="M6 40 V18 a22 22 0 0 1 44 0 V40 Z" fill="#1b1b1b" />
        <Label x={28} y={30} fill="#bbb" size={8}>TMP36</Label>
        <Label x={28} y={14} fill="#ffd60a" size={8}>{Number(p.celsius ?? 24)}°C</Label>
      </g>;
    case "ultrasonic":
      return <g>
        <Board w={w} h={h} colour={PCB_BLUE} title="HC-SR04" />
        {[30, 86].map((cx) => <g key={cx}><circle cx={cx} cy={24} r={17} fill="#c7ccd3" stroke="#6b7380" /><circle cx={cx} cy={24} r={11} fill="#2a2f36" /></g>)}
        <Label x={w / 2} y={28} fill={SILK} size={8}>{Number(p.distance ?? 60)} cm</Label>
      </g>;
    case "pir":
      return <g>
        <Board w={w} h={h} colour={PCB_GREEN} title="PIR" />
        <path d="M13 40 a22 22 0 0 1 44 0 Z" fill={p.motion ? "#fff6d6" : "#f2f2f2"} stroke="#c6c6c6" />
        <circle cx={w - 10} cy={10} r={4} fill={p.motion && view?.powered ? "#ff3b30" : "#334"} />
      </g>;
    case "servo": {
      const angle = view?.angle ?? 90;
      return <g>
        <rect x={10} y={14} width={68} height={44} rx={4} fill="#2f6fe0" stroke="#1d4f91" />
        <circle cx={58} cy={36} r={11} fill="#f4f4f4" stroke="#aaa" />
        <g transform={`rotate(${angle - 90} 58 36)`} className="studio-servo-horn">
          <path d="M58 36 L58 6" stroke="#f4f4f4" strokeWidth={9} strokeLinecap="round" />
          <circle cx={58} cy={36} r={4} fill="#c7ccd3" />
        </g>
        <Label x={30} y={40} fill="#e8f0f8" size={8}>SG90</Label>
        <Label x={58} y={70} fill="#0e3462" size={8}>{angle}°</Label>
        {[22, 44, 66].map((x, i) => <line key={x} x1={x} y1={58} x2={x} y2={h} stroke={["#5b3a29", "#d32f2f", "#ef7d1a"][i]} strokeWidth={3} />)}
      </g>;
    }
    case "motor-driver": {
      const speed = view?.speed ?? 0, dir = view?.direction ?? 0;
      return <g>
        <Board w={w} h={h} colour="#b8282e" title="H-bridge" />
        <rect x={10} y={14} width={34} height={30} rx={3} fill="#151515" />
        <g transform="translate(86 32)">
          <circle r={22} fill="#c7ccd3" stroke="#6b7380" />
          <g className={speed > 0.02 ? (dir < 0 ? "studio-spin reverse" : "studio-spin") : undefined} style={{ animationDuration: `${Math.max(0.15, 1.2 - speed)}s` }}>
            {[0, 120, 240].map((a) => <path key={a} d="M0 0 L0 -18" stroke="#374151" strokeWidth={5} strokeLinecap="round" transform={`rotate(${a})`} />)}
          </g>
          <circle r={4} fill="#374151" />
        </g>
        <Label x={27} y={58} size={8}>{dir === 0 ? "stop" : `${dir > 0 ? "fwd" : "rev"} ${Math.round(speed * 100)}%`}</Label>
      </g>;
    }
    case "active-buzzer": {
      const sounding = (view?.frequency ?? 0) > 0;
      return <g>
        <line x1={22} y1={50} x2={22} y2={h} stroke="#9aa5b1" strokeWidth={2} /><line x1={38} y1={50} x2={38} y2={h} stroke="#9aa5b1" strokeWidth={2} />
        <circle cx={30} cy={28} r={24} fill="#111" /><circle cx={30} cy={28} r={16} fill="#1b1b1b" stroke="#333" /><circle cx={30} cy={28} r={3} fill="#444" />
        <Label x={20} y={14} fill="#bbb">+</Label><Label x={30} y={48} fill="#888" size={7}>ACTIVE</Label>
        {sounding ? <g className="studio-waves" stroke="#0172e5" fill="none" strokeWidth={2}><path d="M58 16 q8 12 0 24" /><path d="M64 10 q12 18 0 36" /></g> : null}
      </g>;
    }
    case "traffic-light": {
      const s = view?.segments ?? {};
      const lamp = (id: string, cy: number, on: string, off: string) => { const b = s[id] ?? 0; return <g key={id}>
        {b > 0.05 ? <circle cx={32} cy={cy} r={18} fill={on} opacity={0.25 * b} /> : null}
        <circle cx={32} cy={cy} r={12} fill={b > 0.05 ? on : off} opacity={b > 0.05 ? 0.45 + 0.55 * b : 1} stroke="#000" />
      </g>; };
      return <g>
        <rect x={10} y={2} width={44} height={h - 12} rx={8} fill="#1b1b1b" stroke="#000" />
        {lamp("r", 22, "#ff3b30", "#3a1414")}{lamp("y", 52, "#ffd60a", "#3a3210")}{lamp("g", 82, "#30d158", "#10301a")}
      </g>;
    }
    case "tilt-switch": {
      const tilted = Boolean(p.tilted);
      return <g>
        <line x1={15} y1={44} x2={15} y2={h} stroke="#9aa5b1" strokeWidth={2} /><line x1={35} y1={44} x2={35} y2={h} stroke="#9aa5b1" strokeWidth={2} />
        <g transform={tilted ? "rotate(-35 25 26)" : undefined}>
          <rect x={10} y={4} width={30} height={42} rx={14} fill="#c7ccd3" stroke="#6b7380" />
          <circle cx={25} cy={tilted ? 14 : 36} r={7} fill="#6b7380" />
        </g>
      </g>;
    }
    case "joystick": {
      const x = Number(p.x ?? 0.5), y = Number(p.y ?? 0.5);
      return <g>
        <Board w={w} h={h} colour="#1b1b1b" title="JOYSTICK" />
        <circle cx={50} cy={36} r={26} fill="#2a2f36" stroke="#444" />
        <circle cx={50 + (x - 0.5) * 30} cy={36 + (0.5 - y) * 30} r={14} fill={p.pressed ? "#c2410c" : "#3a3f46"} stroke="#111" strokeWidth={2} />
      </g>;
    }
    case "ir-obstacle": case "line-sensor": case "flame-sensor": case "sound-sensor": case "hall-sensor": {
      const titles: Record<string, string> = { "ir-obstacle": "IR OBSTACLE", "line-sensor": "LINE", "flame-sensor": "FLAME", "sound-sensor": "SOUND", "hall-sensor": "HALL" };
      const active = Boolean(p.obstacle ?? p.black ?? p.flame ?? p.loud ?? p.magnet);
      return <g>
        <Board w={w} h={h} colour={part.type === "sound-sensor" ? "#b8282e" : PCB_BLUE} title={titles[part.type]} />
        {part.type === "ir-obstacle" ? <><rect x={12} y={12} width={14} height={20} rx={7} fill="#f2f2f2" /><rect x={30} y={12} width={14} height={20} rx={7} fill="#1b1b1b" /></> : null}
        {part.type === "line-sensor" ? <rect x={16} y={14} width={24} height={16} rx={3} fill="#1b1b1b" stroke="#555" /> : null}
        {part.type === "flame-sensor" ? <circle cx={28} cy={22} r={9} fill="#151515" stroke="#555" /> : null}
        {part.type === "sound-sensor" ? <circle cx={28} cy={22} r={11} fill="#c7ccd3" stroke="#6b7380" /> : null}
        {part.type === "hall-sensor" ? <rect x={20} y={14} width={16} height={14} rx={2} fill="#1b1b1b" /> : null}
        <circle cx={w - 12} cy={12} r={4} fill={view?.powered ? "#30d158" : "#334"} />
        <circle cx={w - 12} cy={26} r={4} fill={active && view?.powered ? "#ff3b30" : "#334"} />
      </g>;
    }
    case "soil-moisture": {
      const wet = Number(p.moisture ?? 0.3);
      return <g>
        <path d={`M6 0 H${w - 6} V70 L${w / 2} 96 L6 70 Z`} fill="#1b1b1b" stroke="#000" />
        <rect x={6} y={44} width={w - 12} height={26} fill="#6b4a2b" opacity={0.4 + wet * 0.6} />
        <Label x={w / 2} y={20} size={7}>SOIL</Label>
        <Label x={w / 2} y={36} fill="#7cc4ff" size={8}>{Math.round(wet * 100)}%</Label>
      </g>;
    }
    case "gas-sensor": {
      const gas = Number(p.gas ?? 0.1);
      return <g>
        <Board w={w} h={h} colour={PCB_BLUE} title="MQ-2" />
        <circle cx={w / 2} cy={26} r={19} fill="#c7ccd3" stroke="#6b7380" />
        <circle cx={w / 2} cy={26} r={13} fill="none" stroke="#8a95a3" strokeDasharray="2 2" />
        <circle cx={w / 2} cy={26} r={6} fill={gas > 0.25 ? "#ffb020" : "#6b7380"} opacity={0.5 + gas / 2} />
        <circle cx={w - 10} cy={10} r={4} fill={view?.powered ? "#30d158" : "#334"} />
      </g>;
    }
    case "vibration-motor": {
      const speed = view?.speed ?? 0;
      return <g>
        <Board w={w} h={h} colour={PCB_BLUE} title="VIBRATION" />
        <g className={speed > 0.05 ? "studio-shake" : undefined}><circle cx={w / 2} cy={24} r={14} fill="#c7ccd3" stroke="#6b7380" /><circle cx={w / 2} cy={24} r={5} fill="#6b7380" /></g>
        <Label x={w / 2} y={48} size={7}>{speed > 0.05 ? `${Math.round(speed * 100)}%` : "off"}</Label>
      </g>;
    }
    case "relay": {
      const on = view?.direction === 1;
      return <g>
        <Board w={w} h={h} colour={PCB_BLUE} title="RELAY" />
        <rect x={10} y={10} width={40} height={36} rx={3} fill="#1f5fd0" stroke="#0e3462" />
        <Label x={30} y={32} size={7}>SRD-05</Label>
        <circle cx={70} cy={22} r={11} fill={on ? "#ffd60a" : "#ddd"} stroke="#999" />
        {on ? <circle cx={70} cy={22} r={17} fill="#ffd60a" opacity={0.3} /> : null}
        <Label x={70} y={46} fill={SILK} size={7}>{on ? "ON" : "OFF"}</Label>
        <circle cx={52} cy={8} r={3} fill={on ? "#ff3b30" : "#334"} />
      </g>;
    }
    case "four-digit": {
      const digits = view?.digits ?? [];
      const lit = (d: number, s: number) => digits[d]?.[s] ?? 0;
      const fill = (b: number) => (b > 0.05 ? "#ff3b30" : "#3a1d1d");
      return <g>
        <Legs type={part.type} from={76} width={1.5} />
        <rect x={2} y={4} width={w - 4} height={74} rx={4} fill="#151515" stroke="#000" />
        {[0, 1, 2, 3].map((d) => <g key={d} transform={`translate(${22 + d * 44} 12) scale(0.6) skewX(-6)`}>
          {SEGMENT_PATHS.map(([id, path], s) => <path key={id} d={path} fill={fill(lit(d, s))} opacity={lit(d, s) > 0.05 ? 0.4 + 0.6 * lit(d, s) : 1} />)}
          <circle cx={50} cy={84} r={3.5} fill={fill(lit(d, 7))} />
        </g>)}
      </g>;
    }
    case "oled":
      return <g>
        <Board w={w} h={h} colour="#14315e" title="SSD1306 · 0x3C" />
        <rect x={6} y={6} width={108} height={56} rx={2} fill="#000" stroke="#333" />
        <g transform="translate(8 8) scale(0.8125)">
          {view?.screen ? <path d={view.screen} fill="#8fd9ff" /> : null}
        </g>
        {!view?.screen && !view?.powered ? <Label x={60} y={38} fill="#4a5a6a" size={8}>OLED 128×64</Label> : null}
      </g>;
    case "lcd1602": {
      const lines = view?.lines ?? ["", ""];
      const lightOn = Boolean(view?.backlight);
      return <g>
        <Board w={w} h={h} colour={PCB_GREEN} title="LCD1602 · I2C 0x27" />
        <rect x={8} y={8} width={184} height={54} rx={3} fill="#111" />
        <rect x={14} y={14} width={172} height={42} rx={2} fill={lightOn ? "#9fd356" : "#3f5a2c"} />
        {[0, 1].map((row) => Array.from({ length: 16 }, (_, col) => {
          const ch = (lines[row] ?? "")[col] ?? " ";
          const x = 16 + col * 10.6, y = 16 + row * 20;
          return <g key={`${row}-${col}`}>
            <rect x={x} y={y} width={9} height={17} fill={lightOn ? "#94c84d" : "#3a5428"} />
            {ch !== " " ? <text x={x + 4.5} y={y + 13.5} textAnchor="middle" fontSize={13} fontFamily="var(--ds-mono)" fill={lightOn ? "#14240a" : "#1d2c14"}>{ch}</text> : null}
          </g>;
        }))}
      </g>;
    }
    case "neopixel": {
      const count = Number(p.count ?? 12);
      const pixels = view?.pixels ?? [];
      return <g>
        <Legs type={part.type} from={94} />
        <circle cx={55} cy={50} r={42} fill="none" stroke="#1b1b1b" strokeWidth={18} />
        {Array.from({ length: count }, (_, i) => {
          const angle = (i / count) * 2 * Math.PI - Math.PI / 2;
          const x = 55 + 42 * Math.cos(angle), y = 50 + 42 * Math.sin(angle);
          const colour = pixels[i];
          return <g key={i}>
            {colour ? <circle cx={x} cy={y} r={9} fill={colour} opacity={0.35} /> : null}
            <rect x={x - 4.5} y={y - 4.5} width={9} height={9} rx={1.5} fill={colour || "#f2f2f2"} stroke="#999" strokeWidth={0.5} />
          </g>;
        })}
        <Label x={55} y={54} fill="#45566b" size={8}>WS2812</Label>
      </g>;
    }
    case "keypad": {
      const held = String(p.key ?? "");
      return <g>
        <rect x={12} y={140} width={126} height={22} fill="#d9dee5" stroke="#9aa5b1" />
        <Legs type={part.type} from={156} width={1.5} />
        <rect x={4} y={4} width={142} height={142} rx={6} fill="#1b1b1b" stroke="#000" />
        {KEYPAD_KEYS.map((key, i) => {
          const x = 12 + (i % 4) * 32.5, y = 12 + Math.floor(i / 4) * 32.5, down = held === key;
          return <g key={key}>
            <rect x={x} y={y} width={28} height={28} rx={4} fill={down ? "#0b3d91" : /[A-D]/.test(key) ? "#c62828" : "#1f5fd0"} stroke={down ? "#ffd60a" : "#0e2a4f"} strokeWidth={down ? 2 : 1} />
            <Label x={x + 14} y={y + 18} size={12}>{key}</Label>
          </g>;
        })}
      </g>;
    }
    case "rotary-encoder": {
      const turns = Number(p.turns ?? 0);
      return <g>
        <Board w={w} h={h} colour={PCB_BLUE} title="KY-040" />
        <rect x={32} y={12} width={36} height={36} rx={3} fill="#c7ccd3" stroke="#6b7380" />
        <g transform={`rotate(${turns * 18} 50 30)`}>
          <circle cx={50} cy={30} r={15} fill={p.pressed ? "#3a3f46" : "#2a2f36"} stroke="#111" strokeWidth={2} />
          <line x1={50} y1={30} x2={50} y2={17} stroke="#e8f0f8" strokeWidth={3} strokeLinecap="round" />
        </g>
        <Label x={86} y={20} size={8}>{turns}</Label>
      </g>;
    }
    case "ldr": {
      const light = Number(p.light ?? 0.6);
      return <g>
        <Legs type={part.type} from={34} />
        {light > 0.05 ? <circle cx={22} cy={18} r={20} fill="#ffd60a" opacity={0.12 + light * 0.3} /> : null}
        <circle cx={22} cy={18} r={15} fill="#c8a25a" stroke="#6b5426" />
        <path d="M12 12 h6 v4 h-6 v4 h6 v4 h-6 M32 12 h-6 v4 h6 v4 h-6 v4 h6" stroke="#6b3d12" strokeWidth={1.5} fill="none" />
        <Label x={22} y={48} fill="#45566b" size={8}>{formatSI(Math.round(ldrOhms(light) / 100) * 100, "Ω")}</Label>
      </g>;
    }
    case "dht22":
      return <g>
        <Legs type={part.type} from={66} />
        <rect x={4} y={2} width={52} height={66} rx={4} fill="#f2f2f2" stroke="#b6bcc4" />
        {[0, 1, 2, 3].map((r) => [0, 1, 2].map((c) => <rect key={`${r}-${c}`} x={12 + c * 13} y={7 + r * 9} width={10} height={5} rx={2} fill="#9aa5b1" />))}
        <Label x={30} y={52} fill="#0e3462" size={8}>{Number(p.celsius ?? 24)}°C</Label>
        <Label x={30} y={62} fill="#0e3462" size={8}>{Number(p.humidity ?? 55)}%</Label>
        {view?.powered ? <circle cx={50} cy={8} r={2.5} fill="#30d158" /> : null}
      </g>;
    case "stepper": {
      const angle = view?.angle ?? 0;
      return <g>
        <Board w={w} h={h} colour={PCB_GREEN} title="28BYJ-48 · ULN2003" />
        <circle cx={44} cy={48} r={32} fill="#c7ccd3" stroke="#6b7380" strokeWidth={2} />
        <circle cx={44} cy={48} r={24} fill="#d9dee5" stroke="#9aa5b1" />
        <g transform={`rotate(${angle} 44 48)`}>
          <path d="M44 48 L44 20" stroke="#0172e5" strokeWidth={6} strokeLinecap="round" />
          <circle cx={44} cy={48} r={5} fill="#ffcc00" stroke="#9a7400" />
        </g>
        <rect x={90} y={14} width={38} height={56} rx={3} fill="#151515" />
        <Label x={109} y={46} size={7}>ULN2003</Label>
        <Label x={44} y={92} size={8}>{angle}°</Label>
      </g>;
    }
    case "dc-motor": {
      const speed = view?.speed ?? 0, dir = view?.direction ?? 0;
      return <g>
        <Legs type={part.type} from={56} />
        <circle cx={40} cy={30} r={27} fill="#c7ccd3" stroke="#6b7380" strokeWidth={2} />
        <g transform="translate(40 30)">
          <g className={speed > 0.02 ? (dir < 0 ? "studio-spin reverse" : "studio-spin") : undefined} style={{ animationDuration: `${Math.max(0.12, 1.2 - speed)}s` }}>
            {[0, 120, 240].map((a) => <path key={a} d="M0 0 L0 -20" stroke="#374151" strokeWidth={6} strokeLinecap="round" transform={`rotate(${a})`} />)}
          </g>
          <circle r={4} fill="#374151" />
        </g>
        <Label x={20} y={70} fill="#d32f2f" size={9}>+</Label>
        <Label x={66} y={70} fill="#45566b" size={8}>{speed > 0.02 ? `${Math.round(speed * 100)}%` : ""}</Label>
      </g>;
    }
    case "l298n": {
      return <g>
        <Board w={w} h={h} colour="#b8282e" title="L298N" />
        <rect x={64} y={24} width={82} height={44} rx={3} fill="#151515" />
        {[70, 82, 94, 106, 118, 130].map((x) => <rect key={x} x={x} y={28} width={6} height={36} fill="#2c2f33" />)}
        <circle cx={176} cy={46} r={5} fill={view?.powered ? "#ff5a4f" : "#5b1a1a"} />
        {["OUT1", "OUT2", "OUT3", "OUT4"].map((t, i) => <Label key={t} x={36 + i * 46} y={14} size={7}>{t}</Label>)}
        {["12V", "GND", "ENA", "IN1", "IN2", "IN3", "IN4", "ENB"].map((t, i) => <Label key={t} x={21 + i * 24} y={120} size={7}>{t}</Label>)}
      </g>;
    }
    case "mosfet": {
      const on = view?.brightness ?? 0;
      return <g>
        <Legs type={part.type} from={54} />
        <rect x={8} y={2} width={34} height={16} rx={2} fill="#c7ccd3" stroke="#6b7380" />
        <circle cx={25} cy={9} r={3.5} fill="#fff" stroke="#6b7380" />
        <rect x={6} y={16} width={38} height={40} rx={2} fill="#1b1b1b" stroke={on > 0.05 ? "#30d158" : "#000"} strokeWidth={on > 0.05 ? 2 : 1} />
        <Label x={25} y={32} fill="#bbb" size={6}>IRLZ44N</Label>
        <Label x={25} y={46} fill={on > 0.05 ? "#30d158" : "#777"} size={8}>{on > 0.05 ? `${Math.round(on * 100)}%` : "off"}</Label>
      </g>;
    }
    case "battery": {
      const volts = Number(p.volts ?? 6);
      return <g>
        <line x1={26} y1={42} x2={26} y2={h} stroke="#d32f2f" strokeWidth={3} />
        <line x1={70} y1={42} x2={70} y2={h} stroke="#1f2933" strokeWidth={3} />
        <rect x={2} y={4} width={92} height={40} rx={4} fill="#1b1b1b" stroke="#000" />
        <rect x={8} y={10} width={80} height={28} rx={3} fill="#2a2f36" />
        <Label x={48} y={28} fill="#ffd60a" size={11}>{volts} V</Label>
        <Label x={14} y={28} fill="#ff6b6b" size={11}>+</Label><Label x={82} y={28} fill="#9aa5b1" size={11}>−</Label>
      </g>;
    }
    case "resistor": {
      const ohms = Number(p.ohms ?? 220);
      const bands = bandsFromResistor(ohms) ?? [];
      return <g>
        <line x1={0} y1={12} x2={w} y2={12} stroke="#9aa5b1" strokeWidth={2} />
        <rect x={24} y={3} width={48} height={18} rx={8} fill="#e8d3a9" stroke="#b89b6a" />
        {bands.map((band, i) => <rect key={i} x={30 + i * 9 + (i === 3 ? 6 : 0)} y={3} width={5} height={18} fill={BAND_COLOURS[band].hex} />)}
        <Label x={48} y={-3} fill="#45566b" size={9}>{formatSI(ohms, "Ω")}</Label>
      </g>;
    }
    case "breadboard": {
      const split = Boolean(p.splitRails);
      const firstX = columnX(railColumn(1)) - 8, lastX = columnX(railColumn(25)) + 8, splitX = (columnX(railColumn(RAIL_SPLIT_AFTER)) + columnX(railColumn(RAIL_SPLIT_AFTER + 1))) / 2;
      const railLine = (y: number, colour: string) => split
        ? <g><line x1={firstX} x2={splitX - 6} y1={y} y2={y} stroke={colour} strokeWidth={2} /><line x1={splitX + 6} x2={lastX} y1={y} y2={y} stroke={colour} strokeWidth={2} /></g>
        : <line x1={firstX} x2={lastX} y1={y} y2={y} stroke={colour} strokeWidth={2} />;
      return <g>
        <rect x={0} y={0} width={w} height={h} rx={6} fill="#f4f1ea" stroke="#cfc8b8" strokeWidth={1.5} />
        <rect x={6} y={138} width={w - 12} height={8} rx={2} fill="#e3ddcf" />
        {railLine(6, "#d32f2f")}{railLine(39, "#1f6fd1")}{railLine(240, "#1f6fd1")}{railLine(273, "#d32f2f")}
        {def.pins.map((pin) => <rect key={pin.id} x={pin.x - 2.5} y={pin.y - 2.5} width={5} height={5} rx={1} fill="#3d3a33" />)}
        {Array.from({ length: BB_COLUMNS }, (_, i) => i + 1).filter((c) => c === 1 || c % 5 === 0).map((c) => <g key={c}><Label x={columnX(c)} y={50} fill="#8a8170" size={7}>{c}</Label><Label x={columnX(c)} y={238} fill="#8a8170" size={7}>{c}</Label></g>)}
        {[...BB_ROWS_TOP, ...BB_ROWS_BOTTOM].map((r) => <Label key={r} x={11} y={rowY(r) + 3} fill="#8a8170" size={7}>{r}</Label>)}
        <Label x={10} y={17} fill="#d32f2f" size={10}>+</Label><Label x={10} y={33} fill="#1f6fd1" size={10}>−</Label>
        <Label x={10} y={251} fill="#1f6fd1" size={10}>−</Label><Label x={10} y={267} fill="#d32f2f" size={10}>+</Label>
      </g>;
    }
  }
}
