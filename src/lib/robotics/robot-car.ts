// The ready-made robot cars: the Robot Builder's robots as Workshop CAD (chassis, brackets and all), with
// their electronics wired, their wheels driven by their motors, a sketch loaded and an arena to drive in.
// One finds its way round boxes with an HC-SR04; the other follows a black line with two line sensors.
// Everything in them can be changed like any other project.

import { obstacleLayout, robotLayout, type RobotLayout } from "@/lib/parts3d/robot-layout";
import { robotWorkshopProject } from "@/lib/parts3d/workshop-robot";
import { wid, type Body, type WorkshopProject } from "@/lib/workshop/project";
import { drivePresets } from "@/lib/workshop/scenarios";
import { connect, linkElectronics } from "@/lib/workshop/wiring";
import { ARENA } from "./arena";
import { GOAL } from "./referee";
import { findRobot } from "./robot";

const RED = "#e5484d", BLACK = "#3b4048", YELLOW = "#e6b422", BLUE = "#3b82f6", ORANGE = "#f08c3a", GREEN = "#30a46c";

/** With the ready-made driving tests for its arena. */
const withTests = (p: WorkshopProject): WorkshopProject => ({ ...p, tests: drivePresets(p).map((t) => ({ ...t, id: wid("sc") })) });

type Wire = (a: string, b: string, colour: string) => void;
const stockParts = (p: WorkshopProject, id: string) => p.bodies.filter((b): b is Extract<Body, { kind: "stock" }> => b.kind === "stock" && b.stockId === id).map((b) => b.studioPartId!);

/** A two-wheeled robot with its battery, driver and motors wired; `sensors` wires the rest. */
function wiredCar(layout: RobotLayout, title: string, code: string, sensors: (wire: Wire, parts: (stockId: string) => string[]) => void): WorkshopProject {
  let p = robotWorkshopProject(layout, title);
  p = { ...p, name: title, circuit: { ...p.circuit, name: title, code }, revisions: [{ at: Date.now(), note: `Created from the ready-made ${title.toLowerCase()}` }] };
  for (const b of p.bodies) p = linkElectronics(p, b).project;
  const motors = p.bodies.filter((b): b is Extract<Body, { kind: "stock" }> => b.kind === "stock" && b.stockId === "kit-motor");
  // Each wheel turns all the way round, driven by the motor it sits on.
  p = { ...p, joints: p.joints.map((j) => { const m = motors.find((x) => x.id === j.parent); return m && j.type === "revolute" ? { ...j, drive: { studioPartId: m.studioPartId!, kind: "motor-speed" as const, sign: 1 as const } } : j; }) };

  const [driver] = stockParts(p, "kit-l298n"), [battery] = stockParts(p, "kit-battery");
  const wire: Wire = (a, b, colour) => { const r = connect(p, a, b, colour); if (r.error) throw new Error(r.error); p = r.project; };
  wire(`${battery}:plus`, `${driver}:vs`, RED); wire(`${battery}:minus`, `${driver}:gnd`, BLACK); wire("uno:GND_B1", `${driver}:gnd`, BLACK);
  ["D4", "D5", "D6", "D7"].forEach((pin, i) => wire(`uno:${pin}`, `${driver}:in${i + 1}`, YELLOW));
  sensors(wire, (id) => stockParts(p, id));
  // IN1 HIGH must drive the left wheel forwards. Which motor tab that needs depends on which way round the motor is mounted.
  // (The printed parts have no shape yet here, so only the wheels' places and directions are used.)
  for (const w of findRobot(p, {}).wheels ?? []) {
    const [a, b] = w.y > 0 ? ["out1", "out2"] : ["out3", "out4"], [first, second] = w.sign > 0 ? ["plus", "minus"] : ["minus", "plus"];
    wire(`${driver}:${a}`, `${w.motor}:${first}`, RED); wire(`${driver}:${b}`, `${w.motor}:${second}`, BLACK);
  }
  return p;
}

/**
 * Stops and looks to both sides before every short drive. One fixed sensor looks along a beam narrower than
 * the robot, so a robot that only looks straight ahead clips the corners of boxes it never saw.
 */
export const OBSTACLE_SKETCH = `// STEMBuild obstacle robot: HC-SR04 and L298N (ENA/ENB jumpers fitted).
// Its one sensor sees a beam narrower than the robot, so before each short drive
// it stops and looks to both sides. Lift the wheels for the first test on a real robot.
const int TRIG = 9, ECHO = 8;
const int IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7;
const int NEAR_CM = 30;        // anything nearer than this is in the way
const int TURN_MS = 100;       // one small turn. On your floor: change it until 12 turns make about half a circle
const int DRIVE_MS = 350;      // one short drive
int roomier = 1;               // the side with more room: 1 = left, -1 = right

void motors(int left, int right) {   // 1 = forwards, 0 = stop, -1 = backwards
  digitalWrite(IN1, left > 0);  digitalWrite(IN2, left < 0);
  digitalWrite(IN3, right > 0); digitalWrite(IN4, right < 0);
}
void turn(int side, int times) {     // small turns on the spot, standing still after each
  for (int i = 0; i < times; i++) {
    motors(-side, side); delay(TURN_MS);
    motors(0, 0); delay(100);
  }
}
int distanceCm() {                   // 0 = no echo came back
  digitalWrite(TRIG, LOW); delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10); digitalWrite(TRIG, LOW);
  return pulseIn(ECHO, HIGH, 30000) / 58;
}
void setup() {
  Serial.begin(9600);
  pinMode(TRIG, OUTPUT); pinMode(ECHO, INPUT);
  pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT); pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);
}
void loop() {
  if (distanceCm() == 0) {           // without its sensor it must not drive
    motors(0, 0);
    Serial.println("No echo: check the sensor's wires");
    delay(500);
    return;
  }
  // 1. Look from left to right.
  bool clear = true;
  long left = 0, right = 0;
  turn(1, 3);
  for (int i = -3; i <= 3; i++) {
    delay(30);
    int cm = distanceCm();
    if (cm > 100) cm = 100;          // further than a metre is simply "far"
    if (cm < NEAR_CM) clear = false;
    if (i < 0) left += cm;
    if (i > 0) right += cm;
    if (i < 3) turn(-1, 1);
  }
  turn(1, 3);                        // face forwards again
  Serial.print("left "); Serial.print(left / 3); Serial.print(" cm, right "); Serial.print(right / 3);
  Serial.println(clear ? " cm: clear, drive" : " cm: something near, turn");
  // 2. Drive a little way, or turn away.
  if (clear) {
    roomier = left > right ? 1 : -1;
    unsigned long start = millis();
    motors(1, 1);
    while (millis() - start < DRIVE_MS && distanceCm() >= NEAR_CM) delay(10);
    motors(0, 0); delay(100);
  } else turn(roomier, 4);
}
`;

/** The car that finds its way round boxes. */
export function robotCarProject(): WorkshopProject {
  const p = wiredCar(obstacleLayout(), "Robot car", OBSTACLE_SKETCH, (wire, parts) => {
    const [sonar] = parts("kit-hcsr04");
    wire("uno:5V", `${sonar}:vcc`, RED); wire("uno:GND_B2", `${sonar}:gnd`, BLACK); wire("uno:D9", `${sonar}:trig`, BLUE); wire("uno:D8", `${sonar}:echo`, GREEN);
  });
  const box = (n: number, x: number, y: number): Body => ({ id: wid("b"), kind: "stock", stockId: "test-object", name: `Box ${n}`, t: { pos: [x, y, 0], rot: [0, 0, 0] } });
  // Where the robot only gets by turning away from what is in front of it: one that ignores its sensor fails.
  return withTests({ ...p, arena: { size: ARENA.normal, goal: { x: -420, y: 480, r: GOAL.normal } }, bodies: [...p.bodies, box(1, -60, 620), box(2, 520, 150), box(3, -620, -250)] });
}

/**
 * Slow on purpose: at full speed (about 50 cm/s) the car is across a 19 mm line before its motors have
 * reacted to the sensor. When both sensors see floor it goes straight on.
 */
export const LINE_SKETCH = `// STEMBuild line follower: two IR line sensors and an L298N.
// Take the ENA and ENB jumpers off the L298N: D9 and D10 set the speed instead.
// Lift the wheels for the first test on a real robot.
const int LEFT_SENSOR = 2, RIGHT_SENSOR = 3;   // HIGH over the black line
const int IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7;
const int ENA = 9, ENB = 10;                   // speed of the left and right motor (PWM)
const int SPEED = 130;                         // 0 to 255. Too fast and it loses the line; too slow and it stands still
const int TURN = 150;

void motors(int left, int right) {             // speeds, -255 to 255
  digitalWrite(IN1, left > 0);  digitalWrite(IN2, left < 0);
  digitalWrite(IN3, right > 0); digitalWrite(IN4, right < 0);
  analogWrite(ENA, abs(left));  analogWrite(ENB, abs(right));
}
void setup() {
  pinMode(LEFT_SENSOR, INPUT); pinMode(RIGHT_SENSOR, INPUT);
  pinMode(IN1, OUTPUT); pinMode(IN2, OUTPUT); pinMode(IN3, OUTPUT); pinMode(IN4, OUTPUT);
  pinMode(ENA, OUTPUT); pinMode(ENB, OUTPUT);
}
void loop() {
  bool left = digitalRead(LEFT_SENSOR) == HIGH;
  bool right = digitalRead(RIGHT_SENSOR) == HIGH;
  if (left && !right) motors(-TURN, TURN);      // the line is under the left sensor: turn left
  else if (right && !left) motors(TURN, -TURN); // under the right sensor: turn right
  else motors(SPEED, SPEED);                    // between them: straight on
}
`;

/** The car that follows a black line on the floor with two line sensors under its nose. */
export function lineCarProject(): WorkshopProject {
  const p = wiredCar(robotLayout(["chassis", "motorL", "motorR", "wheels", "irL", "irR", "battery", "driver", "uno"]), "Line-following car", LINE_SKETCH, (wire, parts) => {
    const [left, right] = parts("kit-ir");
    wire("uno:5V", `${left}:vcc`, RED); wire("uno:5V", `${right}:vcc`, RED); wire("uno:GND_B2", `${left}:gnd`, BLACK); wire("uno:GND_T", `${right}:gnd`, BLACK);
    const [driver] = parts("kit-l298n");   // ENA and ENB on PWM pins set the speed (take the two jumpers off the board)
    wire("uno:D9", `${driver}:ena`, ORANGE); wire("uno:D10", `${driver}:enb`, ORANGE);
    wire("uno:D2", `${left}:do`, BLUE); wire("uno:D3", `${right}:do`, GREEN);
  });
  return withTests({ ...p, arena: { size: ARENA.normal, line: true } });
}
