// The realistic hardware library used by the Robot Builder, CAD Workspace and Circuit Builder.

import { arduinoUno, buckModule, hc05, hcsr04, irLineSensor, joystick, l298n, ldrModule } from "./boards";
import { armLink, ballCaster, batteryHolder, jaw, motorBracket, servoCradle, servoSG90, sonarBracket, ttMotor, turntable, wheel } from "./mech";
import type { PartModel } from "./kit";

export type PartKind = "uno" | "l298n" | "hcsr04" | "ir" | "ldr" | "hc05" | "joystick" | "buck" | "motor" | "wheel" | "caster" | "battery" | "bracket" | "servo" | "sonarBracket" | "turntable" | "link80" | "link70" | "cradle" | "jaw";
export const PART_BUILDERS: Record<PartKind, () => PartModel> = {
  uno: arduinoUno, l298n: () => l298n(), hcsr04, ir: irLineSensor, ldr: ldrModule, hc05, joystick, buck: buckModule,
  motor: () => ttMotor(), wheel, caster: () => ballCaster(), battery: batteryHolder, bracket: motorBracket, servo: servoSG90, sonarBracket, turntable, link80: () => armLink(80), link70: () => armLink(70), cradle: servoCradle, jaw,
};
export function buildPart(kind: PartKind): PartModel { return PART_BUILDERS[kind](); }
export { createStudio, frame } from "./studio";
export { cable, cableColourFor, CABLE_COLOURS } from "./wires";
export { screwM3, nutM3, standoffM3 } from "./kit";
export type { Anchor, PartModel, V3 } from "./kit";
