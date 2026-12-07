// Placement: a learner picks their education level and can answer one question per roadmap stage
// to find where to start. Pure functions and plain data, so it runs in the browser, offline, and in
// unit tests on any OS.
//
// A placement result is a suggestion. It never marks anything learned unless the learner explicitly
// chooses to, and a correct answer only "passes" a stage when that stage's prerequisites also passed,
// so a lucky guess on an advanced question cannot skip the foundations.

import { parseEducationLevel, type EducationLevel } from "./levels";
import { prerequisiteStatus } from "./prerequisites";
import { ROADMAP, STAGE_ORDER, type RoadmapStage } from "./roadmap";

export const LEVEL_STORAGE_KEY = "stembuild-level-v1";

export function parseStoredLevel(raw: string | null): EducationLevel | null {
  return parseEducationLevel(raw);
}

export type PlacementQuestion = { stageId: string; prompt: string; options: string[]; answer: number; why: string };

/** One question per stage, testing the stage's central idea rather than trivia. */
export const PLACEMENT_QUESTIONS: PlacementQuestion[] = [
  {
    stageId: "first-circuits",
    prompt: "A red LED drops about 2 V. You want 15 mA through it from a 5 V pin. Which series resistor is closest?",
    options: ["33 Ω", "200 Ω", "1 kΩ", "10 kΩ"],
    answer: 1,
    why: "Ohm's law on what is left over: (5 V − 2 V) ÷ 0.015 A = 200 Ω.",
  },
  {
    stageId: "sensing",
    prompt: "An LDR and a fixed 10 kΩ resistor form a voltage divider across 5 V. In this light the LDR also measures 10 kΩ. What voltage does the middle point read?",
    options: ["0 V", "2.5 V", "5 V", "10 V"],
    answer: 1,
    why: "Equal resistors split the supply in half: 5 V × 10 kΩ ÷ (10 kΩ + 10 kΩ) = 2.5 V.",
  },
  {
    stageId: "motion",
    prompt: "Why should a small DC motor not be driven straight from a microcontroller pin?",
    options: [
      "The pin cannot supply the motor's current, and the motor's voltage spikes can damage it",
      "Motors only run on AC",
      "Microcontroller pins output too much voltage for motors",
      "Motors must be controlled over I2C",
    ],
    answer: 0,
    why: "Pins give tens of milliamps; motors need hundreds and kick back when switched off. Use a transistor or driver with a flyback diode.",
  },
  {
    stageId: "buses",
    prompt: "Two sensors on the same I2C bus both use address 0x76. What happens, and what is the fix?",
    options: [
      "They conflict; change one address (often with an address pin) or use an I2C multiplexer",
      "The bus gives the second sensor a new address automatically",
      "It works as long as the clock is fast enough",
      "It only works at 3.3 V",
    ],
    answer: 0,
    why: "Every device on an I2C bus needs a unique address. Many chips have a pin that selects an alternative address.",
  },
  {
    stageId: "connected",
    prompt: "An HC-SR04's ECHO pin outputs 5 V. What do you need before connecting it to an ESP32 input?",
    options: [
      "A voltage divider or level shifter to bring it down to 3.3 V",
      "Nothing; ESP32 inputs accept 5 V",
      "A flyback diode",
      "A larger supply capacitor",
    ],
    answer: 0,
    why: "ESP32 GPIO is 3.3 V and not 5 V tolerant, so the signal must be reduced first.",
  },
  {
    stageId: "power",
    prompt: "A device draws 20 mA on average from a 2000 mAh battery. Roughly how long will it run, ignoring losses?",
    options: ["10 hours", "40 hours", "100 hours", "1000 hours"],
    answer: 2,
    why: "Capacity ÷ current: 2000 mAh ÷ 20 mA = 100 h. Real devices get less because of regulator losses and battery ageing.",
  },
];

/** null means "not sure yet", which counts as not passed. */
export type PlacementAnswers = Record<string, number | null>;

export type PlacementResult = {
  /** Stages passed: answered correctly AND every prerequisite stage passed too. */
  passed: RoadmapStage[];
  /** Where to begin: the first stage (in prerequisite order) that is ready but not passed. */
  start: RoadmapStage;
  /** Correct answers that did not count because a prerequisite was missed. */
  heldBack: RoadmapStage[];
};

export function placementResult(answers: PlacementAnswers): PlacementResult {
  const correct = new Set(PLACEMENT_QUESTIONS.filter((q) => answers[q.stageId] === q.answer).map((q) => q.stageId));
  const passed = new Set<string>();
  for (const stage of STAGE_ORDER) {
    if (correct.has(stage.id) && stage.requires.every((r) => passed.has(r))) passed.add(stage.id);
  }
  const status = prerequisiteStatus(ROADMAP, passed);
  const start = STAGE_ORDER.find((s) => status.get(s.id) === "ready") ?? STAGE_ORDER[STAGE_ORDER.length - 1];
  return {
    passed: STAGE_ORDER.filter((s) => passed.has(s.id)),
    start,
    heldBack: STAGE_ORDER.filter((s) => correct.has(s.id) && !passed.has(s.id)),
  };
}

/** Core components of the passed stages: what "mark as learned" would add. */
export function componentsFromPlacement(result: PlacementResult) {
  return result.passed.flatMap((stage) => stage.core);
}
