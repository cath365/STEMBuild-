// Watches a driving robot from the start of a run, every emulator frame, and remembers what a test needs to
// know: when it reached the goal, how far it drove, what it touched and when, and how it followed the line.
// Times are the robot's own (emulated) seconds, so a slow computer does not change what is recorded.

/** A round goal on the arena floor, mm from the middle of the arena. Reached when the middle of the robot's weight is inside it. */
export type Goal = { x: number; y: number; r: number };
export const GOAL = { min: 60, max: 400, normal: 150 };

export type Sighting = {
  t: number;
  /** Middle of the robot's weight on the floor, mm. */
  x: number; y: number;
  /** Everything touched since the last sighting. */
  touched: Iterable<string>;
  /** Distance from the middle of the line (mm) and how far round the loop (0 to 1); null when there is no line. */
  line: { mm: number; round: number } | null;
};
export type Journey = {
  /** The time of the last sighting, s. */
  t: number;
  mm: number;
  /** How often it was seen: once per emulator frame. */
  looks: number;
  /** When it first stood in the goal (0: it started there); null: not yet, or there is no goal. */
  goalAt: number | null;
  /** The nearest it came to the middle of the goal, mm. */
  nearest: number | null;
  /** Each new contact: what, and when it began. */
  touches: { t: number; id: string }[];
  /** Share of the loop covered (the sign says which way round), and when it first completed one. */
  round: number; lapAt: number | null;
  /** Furthest from the line until the lap was complete, and when. */
  off: { mm: number; t: number } | null;
};

/** A contact lost for less than this long is still the same touch. */
const SAME_TOUCH_S = 0.25;
const MOST_TOUCHES = 200;

const fresh = (): Journey => ({ t: 0, mm: 0, looks: 0, goalAt: null, nearest: null, touches: [], round: 0, lapAt: null, off: null });

export class Referee {
  private j: Journey = fresh();
  private last: Sighting | null = null;
  private lastTouch = new Map<string, number>();
  private goal: Goal | null = null;

  start(goal: Goal | null) { this.j = fresh(); this.last = null; this.lastTouch.clear(); this.goal = goal; }

  see(s: Sighting) {
    const { j, last, goal } = this;
    j.t = s.t; j.looks++;
    if (last) j.mm += Math.hypot(s.x - last.x, s.y - last.y);
    for (const id of new Set(s.touched)) {
      const before = this.lastTouch.get(id);
      if ((before === undefined || s.t - before > SAME_TOUCH_S) && j.touches.length < MOST_TOUCHES) j.touches.push({ t: s.t, id });
      this.lastTouch.set(id, s.t);
    }
    if (goal) {
      const d = Math.hypot(s.x - goal.x, s.y - goal.y);
      j.nearest = Math.min(j.nearest ?? Infinity, d);
      if (j.goalAt === null && d <= goal.r) j.goalAt = last ? s.t : 0;
    }
    if (s.line && j.lapAt === null) {
      if (last?.line) {
        // The loop closes on itself: from 0.99 to 0.01 is a small step forwards, not almost a lap back.
        let d = s.line.round - last.line.round;
        if (d > 0.5) d -= 1; if (d < -0.5) d += 1;
        j.round += d;
      }
      if (!j.off || s.line.mm > j.off.mm) j.off = { mm: s.line.mm, t: s.t };
      if (Math.abs(j.round) >= 1) j.lapAt = s.t;
    }
    this.last = { ...s, touched: [] };
  }
  journey(): Readonly<Journey> { return this.j; }
}
