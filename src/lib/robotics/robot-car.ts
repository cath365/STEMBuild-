// The ready-made robot car: the Robot Builder's obstacle robot as Workshop CAD (chassis, brackets and
// all), with its electronics wired, its wheels driven by their motors, the obstacle sketch loaded, and
// an arena with three boxes to drive in. Everything in it can be changed like any other project.

import { obstacleLayout } from "@/lib/parts3d/robot-layout";
import { robotWorkshopProject } from "@/lib/parts3d/workshop-robot";
import { robotSketch } from "@/lib/robot-arena";
import { wid, type Body, type WorkshopProject } from "@/lib/workshop/project";
import { connect, linkElectronics } from "@/lib/workshop/wiring";
import { ARENA } from "./arena";
import { findRobot } from "./robot";

const RED = "#e5484d", BLACK = "#3b4048", YELLOW = "#e6b422", BLUE = "#3b82f6", GREEN = "#30a46c";

export function robotCarProject(): WorkshopProject {
  let p = robotWorkshopProject(obstacleLayout(), "Robot car");
  p = { ...p, name: "Robot car", circuit: { ...p.circuit, name: "Robot car", code: robotSketch(25) }, revisions: [{ at: Date.now(), note: "Created from the ready-made robot car" }] };
  for (const b of p.bodies) p = linkElectronics(p, b).project;
  const stock = (id: string) => p.bodies.filter((b): b is Extract<Body, { kind: "stock" }> => b.kind === "stock" && b.stockId === id);
  const part = (b: Body) => (b as { studioPartId: string }).studioPartId;
  const motors = stock("kit-motor");
  // Each wheel turns all the way round, driven by the motor it sits on.
  p = { ...p, joints: p.joints.map((j) => { const m = motors.find((x) => x.id === j.parent); return m && j.type === "revolute" ? { ...j, drive: { studioPartId: part(m), kind: "motor-speed" as const, sign: 1 as const } } : j; }) };

  const driver = part(stock("kit-l298n")[0]), battery = part(stock("kit-battery")[0]), sonar = part(stock("kit-hcsr04")[0]);
  const wire = (a: string, b: string, colour: string) => { const r = connect(p, a, b, colour); if (r.error) throw new Error(r.error); p = r.project; };
  wire(`${battery}:plus`, `${driver}:vs`, RED); wire(`${battery}:minus`, `${driver}:gnd`, BLACK); wire("uno:GND_B1", `${driver}:gnd`, BLACK);
  ["D4", "D5", "D6", "D7"].forEach((pin, i) => wire(`uno:${pin}`, `${driver}:in${i + 1}`, YELLOW));
  wire("uno:5V", `${sonar}:vcc`, RED); wire("uno:GND_B2", `${sonar}:gnd`, BLACK); wire("uno:D9", `${sonar}:trig`, BLUE); wire("uno:D8", `${sonar}:echo`, GREEN);
  // IN1 HIGH must drive the left wheel forwards. Which motor tab that needs depends on which way round the motor is mounted.
  // (The printed parts have no shape yet here, so only the wheels' places and directions are used.)
  for (const w of findRobot(p, {}).wheels ?? []) {
    const [a, b] = w.y > 0 ? ["out1", "out2"] : ["out3", "out4"], [first, second] = w.sign > 0 ? ["plus", "minus"] : ["minus", "plus"];
    wire(`${driver}:${a}`, `${w.motor}:${first}`, RED); wire(`${driver}:${b}`, `${w.motor}:${second}`, BLACK);
  }
  const box = (n: number, x: number, y: number): Body => ({ id: wid("b"), kind: "stock", stockId: "test-object", name: `Box ${n}`, t: { pos: [x, y, 0], rot: [0, 0, 0] } });
  return { ...p, arena: { size: ARENA.normal }, bodies: [...p.bodies, box(1, -60, 620), box(2, 520, 150), box(3, -620, -250)] };
}
