// What a test report may claim. Three lists for every virtual test, built from the parts this project
// really has: what the computer worked out, the values it had to take on trust, and what the test does
// not show. The numbers come from the constants the simulation uses, so the two cannot drift apart.

import { ARENA, BOX_DRAG, BOX_KG, TOUCH_FRICTION } from "@/lib/robotics/arena";
import { CELL_OHMS, rpm, TT_MOTOR } from "@/lib/robotics/drivetrain";
import { CASTER_DRAG, TYRE_GRIP, type Robot } from "@/lib/robotics/robot";
import { IR, LINE_MM } from "@/lib/robotics/track";
import type { WorkshopProject } from "./project";
import { SERVO_DEG_PER_S, SONAR } from "./run";

export type Evidence = { simulated: string[]; assumed: string[]; limitations: string[] };

/** `robot` is the driving robot, or null when the project was not tested in the arena. */
export function evidenceFor(p: WorkshopProject, robot: Pick<Robot, "massG" | "guessed"> | null): Evidence {
  const has = (type: string) => p.circuit.parts.some((x) => x.type === type);
  const boxes = p.bodies.some((b) => b.kind === "stock" && b.stockId === "test-object");
  const simulated = [
    "Your program, compiled by the real AVR compiler, instruction by instruction on an emulated ATmega328P at 16 MHz.",
    "Your wiring: which pin reaches which part, power, ground and short circuits.",
    ...(has("ultrasonic") ? ["The HC-SR04’s distance, measured to the 3D shapes in front of it."] : []),
    ...(robot && has("line-sensor") ? ["Each line sensor’s view of the floor, from its place under the robot."] : []),
    ...(has("dc-motor") ? ["Motor speed and current, from the battery, the driver and your program."] : []),
    ...(robot ? ["The robot’s movement: its weight, tyres that can slip, the dragging caster, and walls and boxes that push back."] : []),
  ];
  const assumed = [
    ...(has("ultrasonic") ? [`The HC-SR04 sees a ±${SONAR.halfAngle}° beam from ${SONAR.minCm} to ${SONAR.maxCm} cm and every surface gives an echo. Soft or slanted surfaces may not.`] : []),
    ...(has("servo") ? [`Servos turn at ${SERVO_DEG_PER_S}° a second, a typical speed with no load.`] : []),
    ...(has("dc-motor") ? [`Every motor is the same typical yellow gear motor: ${rpm((6 - TT_MOTOR.freeAmps * TT_MOTOR.ohms) / TT_MOTOR.ke).toFixed(0)} rpm at 6 V with no load. Two real ones always differ a little, so a real robot pulls to one side.`] : []),
    ...(has("battery") ? [`A fresh battery: ${CELL_OHMS} Ω for each 1.5 V. A used one is weaker and makes the robot slower.`] : []),
    ...(robot ? [
      `The robot weighs ${robot.massG.toFixed(0)} g: typical weights for bought parts, and printed parts as solid PLA.${robot.guessed.length ? ` Guessed from size only: ${robot.guessed.join(", ")}.` : ""}`,
      `Tyre grip ${TYRE_GRIP} and caster drag ${CASTER_DRAG}: typical values, not measured on your floor.`,
      "A perfectly flat, level and clean floor.",
      ...(has("line-sensor") && p.arena?.line ? [`A ${LINE_MM} mm black line. Each sensor sees a ${IR.spotMm} mm spot and switches when half of it is black; on a real one you set that with its trimmer.`] : []),
      ...(boxes ? [`Boxes weigh ${(BOX_KG * 1000).toFixed(0)} g and slide with a friction of ${BOX_DRAG}; things rub against the robot with ${TOUCH_FRICTION}.`] : []),
    ] : []),
  ];
  const limitations = [
    "No real hardware was tested. A pass here does not show that the real machine works.",
    "The Uno always has power here. This test does not check what supplies it.",
    ...(robot ? [`How often the sensors and motors are brought up to date depends on the computer, so a run on another computer can take a slightly different way.`, `Nothing tips over, climbs or falls, and the arena is at most ${ARENA.max / 1000} m wide.`] : []),
    ...(has("servo") ? ["Servo torque, load and supply current are not checked."] : []),
    "Loose plugs, bad solder joints, electrical noise and worn parts are not simulated.",
  ];
  return { simulated, assumed, limitations };
}
