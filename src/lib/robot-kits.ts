// Robot kits for the Robot Builder: parts, the wiring each kit needs (with the reason for every
// wire), a top-view driving model for its arena, and the matching Arduino sketch.
// Pure functions so the behaviour can be unit-tested without a browser.

export type KitId = "line-follower" | "pid-line-follower" | "light-seeker" | "bluetooth-car" | "sumo" | "robot-arm";
export type KitPart = { id: string; name: string; image: string; x: number; y: number; w: number; h: number; pins: string[] };
export type KitConnection = { a: string; b: string; why: string };
export type RobotKit = {
  id: KitId; title: string; level: string; summary: string; learn: string[];
  parts: KitPart[]; connections: KitConnection[]; sketch: string; arena: "line" | "pid-line" | "light" | "remote" | "sumo" | "arm";
  /** Picture for the robot's card. */
  cover: string;
};

const uno = (pins: string[]): KitPart => ({ id: "uno", name: "Arduino Uno", image: "/images/cad/uno.webp", x: 150, y: 128, w: 70, h: 52, pins: ["5V", "GND", ...pins] });
const common: KitPart[] = [
  { id: "chassis", name: "Robot chassis", image: "/images/cad/chassis.webp", x: 200, y: 150, w: 170, h: 230, pins: [] },
  { id: "motorL", name: "Left motor", image: "/images/cad/motor.webp", x: 98, y: 190, w: 56, h: 40, pins: ["+", "−"] },
  { id: "motorR", name: "Right motor", image: "/images/cad/motor.webp", x: 302, y: 190, w: 56, h: 40, pins: ["+", "−"] },
  { id: "wheels", name: "Wheels and caster", image: "/images/cad/wheel.webp", x: 200, y: 268, w: 60, h: 36, pins: [] },
  { id: "driver", name: "L298N motor driver", image: "/images/cad/l298n.webp", x: 250, y: 128, w: 64, h: 52, pins: ["VS", "GND", "IN1", "IN2", "IN3", "IN4", "OUT1", "OUT2", "OUT3", "OUT4"] },
  { id: "battery", name: "Motor battery pack", image: "/images/cad/battery.webp", x: 200, y: 212, w: 64, h: 40, pins: ["+", "−"] },
];
const drive: KitConnection[] = [
  { a: "uno:D4", b: "driver:IN1", why: "Left motor direction, first input." },
  { a: "uno:D5", b: "driver:IN2", why: "Left motor direction, second input. IN1 HIGH + IN2 LOW = forward." },
  { a: "uno:D6", b: "driver:IN3", why: "Right motor direction, first input." },
  { a: "uno:D7", b: "driver:IN4", why: "Right motor direction, second input." },
  { a: "driver:OUT1", b: "motorL:+", why: "The driver, not the Uno, powers the left motor." },
  { a: "driver:OUT2", b: "motorL:−", why: "Completes the left motor's circuit. Swap OUT1/OUT2 to reverse it." },
  { a: "driver:OUT3", b: "motorR:+", why: "The driver powers the right motor." },
  { a: "driver:OUT4", b: "motorR:−", why: "Completes the right motor's circuit." },
  { a: "battery:+", b: "driver:VS", why: "Motors get their own battery: they need far more current than the Uno can give." },
  { a: "battery:−", b: "driver:GND", why: "Battery return." },
  { a: "uno:GND", b: "driver:GND", why: "Common ground: the driver must share 0 V with the Uno to understand its signals." },
];
const motorsFn = `void motors(int left, int right) {                 // 1 = forward, 0 = stop, -1 = reverse
  digitalWrite(IN1, left > 0);  digitalWrite(IN2, left < 0);
  digitalWrite(IN3, right > 0); digitalWrite(IN4, right < 0);
}`;
/** Power and ground for a sensor module. */
const sensorWires = (id: string, what: string): KitConnection[] => [
  { a: "uno:5V", b: `${id}:VCC`, why: `Powers the ${what}.` },
  { a: "uno:GND", b: `${id}:GND`, why: `${what[0].toUpperCase()}${what.slice(1)} ground.` },
];
// The PID robot sets each motor's speed with PWM, so the driver's ENA/ENB jumpers come off.
const speedDriver = common.map((p) => (p.id === "driver" ? { ...p, name: "L298N motor driver", pins: [...p.pins, "ENA", "ENB"] } : p));

export const ROBOT_KITS: RobotKit[] = [
  {
    id: "line-follower", title: "Line-following robot", level: "Beginner", arena: "line", cover: "/images/cad/ir.webp",
    summary: "Two infrared sensors look down at the floor. When the line slides under one of them, the robot turns that way.",
    learn: ["Digital sensors", "If / else decisions", "Differential steering"],
    parts: [uno(["D2", "D3", "D4", "D5", "D6", "D7"]), ...common,
      { id: "irL", name: "Left line sensor", image: "/images/cad/ir.webp", x: 168, y: 40, w: 46, h: 36, pins: ["VCC", "GND", "OUT"] },
      { id: "irR", name: "Right line sensor", image: "/images/cad/ir.webp", x: 232, y: 40, w: 46, h: 36, pins: ["VCC", "GND", "OUT"] }],
    connections: [
      { a: "uno:5V", b: "irL:VCC", why: "Powers the left sensor." }, { a: "uno:GND", b: "irL:GND", why: "Left sensor ground." },
      { a: "uno:D2", b: "irL:OUT", why: "The Uno reads the left sensor on D2: HIGH means it sees the black line." },
      { a: "uno:5V", b: "irR:VCC", why: "Powers the right sensor." }, { a: "uno:GND", b: "irR:GND", why: "Right sensor ground." },
      { a: "uno:D3", b: "irR:OUT", why: "The Uno reads the right sensor on D3." },
      ...drive,
    ],
    sketch: `// STEMBuild line follower: two IR line sensors and an L298N (ENA/ENB jumpers fitted).
const int LEFT_SENSOR = 2, RIGHT_SENSOR = 3;      // HIGH over the black line
const int IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7;

${motorsFn}

void setup() {
  pinMode(LEFT_SENSOR, INPUT);
  pinMode(RIGHT_SENSOR, INPUT);
  for (int pin = IN1; pin <= IN4; pin++) pinMode(pin, OUTPUT);
}

void loop() {
  bool left = digitalRead(LEFT_SENSOR) == HIGH;
  bool right = digitalRead(RIGHT_SENSOR) == HIGH;
  if (left && !right) motors(0, 1);         // line under the left sensor: turn left
  else if (right && !left) motors(1, 0);    // line under the right sensor: turn right
  else motors(1, 1);                         // line between the sensors: straight on
}
`,
  },
  {
    id: "pid-line-follower", title: "Smooth line follower (PID)", level: "Intermediate", arena: "pid-line", cover: "/images/cad/ir.webp",
    summary: "Three sensors measure how far the line is from the centre, and PID control sets each wheel's speed, so the robot glides round instead of zig-zagging.",
    learn: ["Error and feedback", "PID control (P and D terms)", "PWM motor speed"],
    parts: [uno(["D2", "D3", "D8", "D4", "D5", "D6", "D7", "D9", "D10"]), ...speedDriver,
      { id: "irL", name: "Left line sensor", image: "/images/cad/ir.webp", x: 150, y: 44, w: 42, h: 32, pins: ["VCC", "GND", "OUT"] },
      { id: "irC", name: "Centre line sensor", image: "/images/cad/ir.webp", x: 200, y: 36, w: 42, h: 32, pins: ["VCC", "GND", "OUT"] },
      { id: "irR", name: "Right line sensor", image: "/images/cad/ir.webp", x: 250, y: 44, w: 42, h: 32, pins: ["VCC", "GND", "OUT"] }],
    connections: [
      ...sensorWires("irL", "left sensor"), { a: "uno:D2", b: "irL:OUT", why: "D2 reads the left sensor: HIGH over the black line." },
      ...sensorWires("irC", "centre sensor"), { a: "uno:D3", b: "irC:OUT", why: "D3 reads the centre sensor. Three sensors tell the robot how far off-centre it is, not just which side." },
      ...sensorWires("irR", "right sensor"), { a: "uno:D8", b: "irR:OUT", why: "D8 reads the right sensor." },
      ...drive,
      { a: "uno:D9", b: "driver:ENA", why: "PWM on ENA sets the left motor's speed (take the ENA jumper off)." },
      { a: "uno:D10", b: "driver:ENB", why: "PWM on ENB sets the right motor's speed. Different speeds steer the robot smoothly." },
    ],
    sketch: `// STEMBuild smooth line follower: three IR sensors and PID steering on an L298N.
// Take the ENA and ENB jumpers off the driver so D9 and D10 can set each motor's speed.
const int LEFT = 2, CENTRE = 3, RIGHT = 8;        // HIGH over the black line
const int IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7;
const int ENA = 9, ENB = 10;
const int BASE = 160;                              // cruising speed, 0..255
const float KP = 70, KI = 0, KD = 120;             // tune KP first, then KD to stop the wobble
float lastError = 0, integral = 0;

void drive(int left, int right) {                  // -255..255 for each side
  digitalWrite(IN1, left >= 0);  digitalWrite(IN2, left < 0);
  digitalWrite(IN3, right >= 0); digitalWrite(IN4, right < 0);
  analogWrite(ENA, constrain(abs(left), 0, 255));
  analogWrite(ENB, constrain(abs(right), 0, 255));
}

// How far the line is from the centre: negative = to the left, positive = to the right.
float readError() {
  bool l = digitalRead(LEFT), c = digitalRead(CENTRE), r = digitalRead(RIGHT);
  if (l && !c && !r) return -2;
  if (l && c && !r) return -1;
  if (!l && c && !r) return 0;
  if (!l && c && r) return 1;
  if (!l && !c && r) return 2;
  return lastError < 0 ? -3 : 3;                   // lost the line: keep turning the way it went
}

void setup() {
  for (int pin = IN1; pin <= IN4; pin++) pinMode(pin, OUTPUT);
  pinMode(ENA, OUTPUT);
  pinMode(ENB, OUTPUT);
}

void loop() {
  float error = readError();
  integral = constrain(integral + error, -50, 50);
  float correction = KP * error + KI * integral + KD * (error - lastError);
  lastError = error;
  drive(BASE + correction, BASE - correction);     // line to the right: speed up the left wheel
  delay(5);
}
`,
  },
  {
    id: "light-seeker", title: "Light-seeking robot", level: "Intermediate", arena: "light", cover: "/images/cad/ldr.webp",
    summary: "Two light sensors angled left and right. The robot turns toward whichever side is brighter and stops when it reaches the light.",
    learn: ["Analog sensors (analogRead)", "Comparing two readings", "Thresholds"],
    parts: [uno(["A0", "A1", "D4", "D5", "D6", "D7"]), ...common,
      { id: "ldrL", name: "Left light sensor", image: "/images/cad/ldr.webp", x: 160, y: 40, w: 46, h: 36, pins: ["VCC", "GND", "AO"] },
      { id: "ldrR", name: "Right light sensor", image: "/images/cad/ldr.webp", x: 240, y: 40, w: 46, h: 36, pins: ["VCC", "GND", "AO"] }],
    connections: [
      { a: "uno:5V", b: "ldrL:VCC", why: "Powers the left light sensor." }, { a: "uno:GND", b: "ldrL:GND", why: "Left sensor ground." },
      { a: "uno:A0", b: "ldrL:AO", why: "Analog pin A0 measures the left brightness (0–1023)." },
      { a: "uno:5V", b: "ldrR:VCC", why: "Powers the right light sensor." }, { a: "uno:GND", b: "ldrR:GND", why: "Right sensor ground." },
      { a: "uno:A1", b: "ldrR:AO", why: "A1 measures the right brightness." },
      ...drive,
    ],
    sketch: `// STEMBuild light seeker: two LDR modules (AO rises with light) and an L298N.
const int LEFT_EYE = A0, RIGHT_EYE = A1;
const int IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7;
const int ARRIVED = 700, DARK = 120, MARGIN = 40;   // ARRIVED is compared with the average of both eyes

${motorsFn}

void setup() {
  for (int pin = IN1; pin <= IN4; pin++) pinMode(pin, OUTPUT);
  Serial.begin(115200);
}

void loop() {
  int left = analogRead(LEFT_EYE), right = analogRead(RIGHT_EYE);
  Serial.print("left:"); Serial.print(left); Serial.print(" right:"); Serial.println(right);
  if ((left + right) / 2 > ARRIVED) motors(0, 0);       // both eyes bright: reached the light
  else if (max(left, right) < DARK) motors(-1, 1);       // too dark: spin to search
  else if (left > right + MARGIN) motors(0, 1);          // brighter on the left: turn left
  else if (right > left + MARGIN) motors(1, 0);          // brighter on the right: turn right
  else motors(1, 1);
  delay(20);
}
`,
  },
  {
    id: "bluetooth-car", title: "Bluetooth remote-control car", level: "Intermediate", arena: "remote", cover: "/images/cad/hc05.webp",
    summary: "An HC-05 Bluetooth module receives letters from a phone app: F, B, L, R and S drive the car.",
    learn: ["Serial communication (UART)", "Commands and switch statements", "3.3 V signal safety"],
    parts: [uno(["D4", "D5", "D6", "D7", "D10", "D11"]), ...common,
      { id: "bt", name: "HC-05 Bluetooth module", image: "/images/cad/hc05.webp", x: 200, y: 48, w: 56, h: 36, pins: ["VCC", "GND", "TXD", "RXD"] }],
    connections: [
      { a: "uno:5V", b: "bt:VCC", why: "Powers the Bluetooth module (its board accepts 5 V)." }, { a: "uno:GND", b: "bt:GND", why: "Module ground." },
      { a: "bt:TXD", b: "uno:D10", why: "What the phone sends arrives on D10 (SoftwareSerial RX). Transmit goes to receive." },
      { a: "uno:D11", b: "bt:RXD", why: "D11 sends replies back. On a real robot put a 1 kΩ / 2 kΩ divider here: RXD takes 3.3 V." },
      ...drive,
    ],
    sketch: `// STEMBuild Bluetooth car: HC-05 on SoftwareSerial (D10 RX, D11 TX) and an L298N.
// Pair your phone with HC-05 (PIN 1234), then send F, B, L, R or S from a Bluetooth terminal app.
#include <SoftwareSerial.h>
SoftwareSerial bt(10, 11);   // RX, TX
const int IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7;

${motorsFn}

void setup() {
  for (int pin = IN1; pin <= IN4; pin++) pinMode(pin, OUTPUT);
  bt.begin(9600);
}

void loop() {
  if (!bt.available()) return;
  switch (bt.read()) {
    case 'F': motors(1, 1); break;
    case 'B': motors(-1, -1); break;
    case 'L': motors(-1, 1); break;
    case 'R': motors(1, -1); break;
    case 'S': motors(0, 0); break;
  }
}
`,
  },
  {
    id: "sumo", title: "Sumo robot", level: "Intermediate", arena: "sumo", cover: "/images/cad/hcsr04.webp",
    summary: "An ultrasonic sensor finds the opponent and the robot charges to push it out of the ring, while two sensors underneath watch for the white edge so it never drives out itself.",
    learn: ["Sensor priorities (safety first)", "Timed manoeuvres", "Search and attack strategy"],
    parts: [uno(["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9"]), ...common,
      { id: "sonar", name: "HC-SR04 distance sensor", image: "/images/cad/hcsr04.webp", x: 200, y: 40, w: 60, h: 34, pins: ["VCC", "TRIG", "ECHO", "GND"] },
      { id: "edgeL", name: "Left edge sensor", image: "/images/cad/ir.webp", x: 130, y: 70, w: 42, h: 32, pins: ["VCC", "GND", "OUT"] },
      { id: "edgeR", name: "Right edge sensor", image: "/images/cad/ir.webp", x: 270, y: 70, w: 42, h: 32, pins: ["VCC", "GND", "OUT"] }],
    connections: [
      { a: "uno:5V", b: "sonar:VCC", why: "Powers the distance sensor." }, { a: "uno:GND", b: "sonar:GND", why: "Distance sensor ground." },
      { a: "uno:D8", b: "sonar:TRIG", why: "A 10 µs pulse on TRIG sends out an ultrasonic ping." },
      { a: "uno:D9", b: "sonar:ECHO", why: "ECHO stays HIGH for 58 µs per centimetre: pulseIn() on D9 measures how far away the opponent is." },
      ...sensorWires("edgeL", "left edge sensor"), { a: "uno:D2", b: "edgeL:OUT", why: "D2 reads the left edge sensor: LOW over the white edge of the ring." },
      ...sensorWires("edgeR", "right edge sensor"), { a: "uno:D3", b: "edgeR:OUT", why: "D3 reads the right edge sensor." },
      ...drive,
    ],
    sketch: `// STEMBuild sumo robot: an HC-SR04 finds the opponent; two IR sensors watch for the white edge.
const int EDGE_LEFT = 2, EDGE_RIGHT = 3;           // LOW over the white edge, HIGH on the black ring
const int TRIG = 8, ECHO = 9;
const int IN1 = 4, IN2 = 5, IN3 = 6, IN4 = 7;
const int ATTACK_CM = 100;                         // the ring is 154 cm across: anything nearer is the opponent

${motorsFn}

long distanceCm() {
  digitalWrite(TRIG, LOW);  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH); delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  long us = pulseIn(ECHO, HIGH, 20000);            // no echo within 20 ms: nothing in range
  return us == 0 ? 999 : us / 58;
}

void setup() {
  pinMode(EDGE_LEFT, INPUT);
  pinMode(EDGE_RIGHT, INPUT);
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  for (int pin = IN1; pin <= IN4; pin++) pinMode(pin, OUTPUT);
  delay(5000);                                     // sumo rules: wait 5 s after the start
}

void loop() {
  long distance = distanceCm();
  bool edgeLeft = digitalRead(EDGE_LEFT) == LOW;
  bool edgeRight = digitalRead(EDGE_RIGHT) == LOW;
  bool pushing = distance < 15;                    // already shoving the opponent: finish the push
  if ((edgeLeft || edgeRight) && !pushing) {       // otherwise safety first: back off the edge
    motors(-1, -1);
    delay(300);
    if (edgeLeft) motors(1, -1);                   // then turn away from it
    else motors(-1, 1);
    delay(250);
    return;
  }
  if (distance < ATTACK_CM) motors(1, 1);          // opponent ahead: charge!
  else motors(1, -1);                              // nothing seen: spin to search
  delay(10);
}
`,
  },
  {
    id: "robot-arm", title: "Robotic arm", level: "Intermediate", arena: "arm", cover: "/images/cad/servo.webp",
    summary: "Four servos make a base, shoulder, elbow and gripper. Two joysticks steer them: pick up the block and drop it in the cup.",
    learn: ["Servo angles", "Joints and reach", "Separate power for motors"],
    parts: [uno(["D3", "D5", "D6", "D9", "A0", "A1", "A2", "A3"]),
      { id: "chassis", name: "Acrylic base plate", image: "/images/cad/chassis.webp", x: 200, y: 150, w: 170, h: 230, pins: [] },
      { id: "servoBase", name: "Base servo", image: "/images/cad/servo.webp", x: 200, y: 250, w: 56, h: 40, pins: ["SIG", "+", "−"] },
      { id: "servoShoulder", name: "Shoulder servo", image: "/images/cad/servo.webp", x: 200, y: 196, w: 56, h: 40, pins: ["SIG", "+", "−"] },
      { id: "servoElbow", name: "Elbow servo", image: "/images/cad/servo.webp", x: 270, y: 140, w: 56, h: 40, pins: ["SIG", "+", "−"] },
      { id: "servoGrip", name: "Gripper servo", image: "/images/cad/servo.webp", x: 330, y: 84, w: 56, h: 40, pins: ["SIG", "+", "−"] },
      { id: "stickL", name: "Left joystick", image: "/images/cad/joystick.webp", x: 70, y: 220, w: 50, h: 46, pins: ["VCC", "GND", "VRx", "VRy"] },
      { id: "stickR", name: "Right joystick", image: "/images/cad/joystick.webp", x: 70, y: 70, w: 50, h: 46, pins: ["VCC", "GND", "VRx", "VRy"] },
      { id: "supply", name: "5 V servo power supply (2 A)", image: "/images/cad/buck.webp", x: 330, y: 250, w: 56, h: 40, pins: ["+", "−"] }],
    connections: [
      { a: "uno:5V", b: "stickL:VCC", why: "Powers the left joystick's two potentiometers." }, { a: "uno:GND", b: "stickL:GND", why: "Left joystick ground." },
      { a: "uno:A0", b: "stickL:VRx", why: "Left stick sideways turns the base: A0 reads about 512 in the middle." },
      { a: "uno:A1", b: "stickL:VRy", why: "Left stick up and down moves the shoulder." },
      { a: "uno:5V", b: "stickR:VCC", why: "Powers the right joystick." }, { a: "uno:GND", b: "stickR:GND", why: "Right joystick ground." },
      { a: "uno:A2", b: "stickR:VRy", why: "Right stick up and down bends the elbow." },
      { a: "uno:A3", b: "stickR:VRx", why: "Right stick sideways opens and closes the gripper." },
      { a: "uno:D3", b: "servoBase:SIG", why: "D3 sends the base servo its position as a pulse 50 times a second." },
      { a: "uno:D5", b: "servoShoulder:SIG", why: "D5 controls the shoulder servo." },
      { a: "uno:D6", b: "servoElbow:SIG", why: "D6 controls the elbow servo." },
      { a: "uno:D9", b: "servoGrip:SIG", why: "D9 controls the gripper servo." },
      { a: "supply:+", b: "servoBase:+", why: "Servos get their own 5 V supply: four moving together can draw 2 A, enough to reset the Uno." },
      { a: "supply:+", b: "servoShoulder:+", why: "Shoulder servo power from the servo supply." },
      { a: "supply:+", b: "servoElbow:+", why: "Elbow servo power." },
      { a: "supply:+", b: "servoGrip:+", why: "Gripper servo power." },
      { a: "supply:−", b: "servoBase:−", why: "Base servo ground." },
      { a: "supply:−", b: "servoShoulder:−", why: "Shoulder servo ground." },
      { a: "supply:−", b: "servoElbow:−", why: "Elbow servo ground." },
      { a: "supply:−", b: "servoGrip:−", why: "Gripper servo ground." },
      { a: "uno:GND", b: "supply:−", why: "Common ground: each servo measures its signal pulse against the Uno's 0 V." },
    ],
    sketch: `// STEMBuild robotic arm: two joysticks steer four servos. Hold a stick to move a joint;
// let go and the joint stays where it is.
#include <Servo.h>

Servo base, shoulder, elbow, gripper;
Servo* joints[4] = {&base, &shoulder, &elbow, &gripper};
const int STICKS[4] = {A0, A1, A2, A3};               // left X, left Y, right Y, right X
const int LOWEST[4] = {0, 15, 0, 20}, HIGHEST[4] = {180, 165, 180, 110};
int angle[4] = {90, 90, 90, 90};                      // start: centred, gripper half open

void setup() {
  base.attach(3);
  shoulder.attach(5);
  elbow.attach(6);
  gripper.attach(9);
  for (int i = 0; i < 4; i++) joints[i]->write(angle[i]);
}

void loop() {
  for (int i = 0; i < 4; i++) {
    int push = analogRead(STICKS[i]) - 512;            // about -512..511, 0 when centred
    if (abs(push) > 100) {                             // dead zone: ignore small wobbles
      angle[i] = constrain(angle[i] + (push > 0 ? 1 : -1), LOWEST[i], HIGHEST[i]);
      joints[i]->write(angle[i]);
    }
  }
  delay(15);                                           // 1 degree every 15 ms: about 65 degrees a second
}
`,
  },
];

export const KIT_BY_ID = Object.fromEntries(ROBOT_KITS.map((k) => [k.id, k])) as Record<KitId, RobotKit>;

// ---------- Wiring ----------

/** Checks a kit's wires: every required connection made, nothing joined that should not be. */
export function checkKitWiring(kit: RobotKit, wires: { a: string; b: string }[]) {
  const pins = kit.parts.flatMap((p) => p.pins.map((pin) => `${p.id}:${pin}`));
  const find = (parent: Map<string, string>, x: string): string => { const p = parent.get(x) ?? x; if (p === x) return x; const r = find(parent, p); parent.set(x, r); return r; };
  const allowed = new Map(pins.map((p) => [p, p]));
  for (const c of kit.connections) allowed.set(find(allowed, c.a), find(allowed, c.b));
  const made = new Map(pins.map((p) => [p, p]));
  for (const w of wires) made.set(find(made, w.a), find(made, w.b));
  const missing = kit.connections.filter((c) => find(made, c.a) !== find(made, c.b));
  const wrong = wires.filter((w) => !allowed.has(w.a) || !allowed.has(w.b) || find(allowed, w.a) !== find(allowed, w.b));
  return { ok: !missing.length && !wrong.length, missing, wrong, next: missing[0] ?? null };
}

/** Whether joining two pins is allowed (they belong to the same electrical net in the kit's design). */
export function canJoin(kit: RobotKit, a: string, b: string) {
  return checkKitWiring(kit, [{ a, b }]).wrong.length === 0 && a !== b;
}

export function pinName(kit: RobotKit, endpoint: string) {
  const [part, pin] = endpoint.split(":");
  return `${kit.parts.find((p) => p.id === part)?.name ?? part} ${pin}`;
}

// ---------- Driving models (top view, centimetres; heading 0 faces +z, increasing heading turns left) ----------

export type Pose = { x: number; z: number; heading: number };
export type DriveFrame = { pose: Pose; left: number; right: number; status: string; readings: Record<string, string>; laps?: number; opponent?: { x: number; z: number } };

const TRACK_WIDTH = 14, SPEED = 20, WALL = 92;
const forward = (h: number) => ({ x: Math.sin(h), z: Math.cos(h) });
const leftOf = (h: number) => ({ x: Math.cos(h), z: -Math.sin(h) });

/** Moves a differential-drive robot (wheel speeds −1..1). Against a wall it can still turn on the
 *  spot, but it cannot move further into the wall; `bumped` reports that. */
export function driveStep(pose: Pose, left: number, right: number, dt: number): { pose: Pose; bumped: boolean } {
  const v = ((left + right) / 2) * SPEED, w = ((right - left) * SPEED) / TRACK_WIDTH;
  const heading = pose.heading + w * dt;
  const f = forward(heading);
  const next = { x: pose.x + f.x * v * dt, z: pose.z + f.z * v * dt, heading };
  if (Math.abs(next.x) > WALL || Math.abs(next.z) > WALL) return { pose: { ...pose, heading }, bumped: true };
  return { pose: next, bumped: false };
}

// Line track: an ellipse, sampled once so distance checks are fast.
export const TRACK = { rx: 70, rz: 50, halfWidth: 2.2 };
const TRACK_POINTS = Array.from({ length: 720 }, (_, i) => { const t = (i / 720) * Math.PI * 2; return { x: TRACK.rx * Math.cos(t), z: TRACK.rz * Math.sin(t) }; });
export function onLine(x: number, z: number) {
  let best = Infinity;
  for (const p of TRACK_POINTS) { const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) best = d; }
  return Math.sqrt(best) <= TRACK.halfWidth;
}
export const LINE_START: Pose = { x: 0, z: TRACK.rz, heading: Math.PI / 2 };

export function sensorPoints(pose: Pose, ahead: number, apart: number) {
  const f = forward(pose.heading), l = leftOf(pose.heading);
  const front = { x: pose.x + f.x * ahead, z: pose.z + f.z * ahead };
  return { left: { x: front.x + l.x * apart, z: front.z + l.z * apart }, right: { x: front.x - l.x * apart, z: front.z - l.z * apart } };
}

/** Laps: the angle travelled around the track's centre, one lap per full turn. */
function aroundTrack(from: Pose, to: Pose) {
  let delta = Math.atan2(to.z, to.x) - Math.atan2(from.z, from.x);
  if (delta > Math.PI) delta -= 2 * Math.PI;
  if (delta < -Math.PI) delta += 2 * Math.PI;
  return delta;
}
const lapsOf = (travelled: number) => Math.floor(Math.abs(travelled) / (2 * Math.PI));
/** Drive on the line track and count laps (used when the real sketch decides the wheel speeds). */
export function advanceOnTrack(pose: Pose, left: number, right: number, dt: number, travelled: number) {
  const { pose: moved, bumped } = driveStep(pose, left, right, dt);
  const total = travelled + aroundTrack(pose, moved);
  return { pose: moved, travelled: total, laps: lapsOf(total), bumped };
}
/** What the two line sensors (D2, D3) of the line follower see. */
export function lineSensors(pose: Pose) {
  const s = sensorPoints(pose, 10, 3);
  return { left: onLine(s.left.x, s.left.z), right: onLine(s.right.x, s.right.z) };
}

export function stepLineFollower(pose: Pose, dt: number, travelled = 0): DriveFrame & { travelled: number } {
  const s = sensorPoints(pose, 10, 3);
  const left = onLine(s.left.x, s.left.z), right = onLine(s.right.x, s.right.z);
  const [l, r] = left && !right ? [0, 1] : right && !left ? [1, 0] : [1, 1];
  const { pose: moved, bumped } = driveStep(pose, l, r, dt);
  const total = travelled + aroundTrack(pose, moved);
  const status = bumped ? "Bumped the wall: it lost the line" : left && !right ? "Line under the left sensor: turning left" : right && !left ? "Line under the right sensor: turning right" : "Line between the sensors: straight on";
  return {
    pose: moved, left: l, right: r, status, travelled: total, laps: lapsOf(total),
    readings: { "Left sensor (D2)": left ? "HIGH · black" : "LOW · floor", "Right sensor (D3)": right ? "HIGH · black" : "LOW · floor" },
  };
}

// ---------- PID line follower: the same loop as its sketch, run every 5 ms ----------

export const PID = { base: 160, kp: 70, ki: 0, kd: 120, loopS: 0.005 };
export type PidState = { pose: Pose; travelled: number; lastError: number; integral: number; carry: number };
export const pidStart = (): PidState => ({ pose: { ...LINE_START }, travelled: 0, lastError: 0, integral: 0, carry: 0 });

/** readError() from the sketch: negative = line to the left, positive = to the right. */
export function lineError(left: boolean, centre: boolean, right: boolean, lastError: number) {
  if (left && !centre && !right) return -2;
  if (left && centre && !right) return -1;
  if (!left && centre && !right) return 0;
  if (!left && centre && right) return 1;
  if (!left && !centre && right) return 2;
  return lastError < 0 ? -3 : 3;
}

export function pidSensors(pose: Pose) {
  const f = forward(pose.heading), l = leftOf(pose.heading);
  const at = (side: number) => onLine(pose.x + f.x * 10 + l.x * side * 3, pose.z + f.z * 10 + l.z * side * 3);
  return { left: at(1), centre: at(0), right: at(-1) };
}

export function stepPidFollower(state: PidState, dt: number): DriveFrame & { state: PidState } {
  let { pose, travelled, lastError, integral, carry } = state;
  let error = lastError, sensors = pidSensors(pose);
  // Reported speeds are averaged over the frame, as the motors' inertia smooths the 5 ms D-term kicks.
  let sumLeft = 0, sumRight = 0, loops = 0;
  carry += dt;
  while (carry >= PID.loopS) {
    carry -= PID.loopS;
    sensors = pidSensors(pose);
    error = lineError(sensors.left, sensors.centre, sensors.right, lastError);
    integral = Math.max(-50, Math.min(50, integral + error));
    const correction = PID.kp * error + PID.ki * integral + PID.kd * (error - lastError);
    lastError = error;
    const leftPwm = Math.max(-255, Math.min(255, PID.base + correction)), rightPwm = Math.max(-255, Math.min(255, PID.base - correction));
    const moved = driveStep(pose, leftPwm / 255, rightPwm / 255, PID.loopS).pose;
    travelled += aroundTrack(pose, moved);
    pose = moved;
    sumLeft += leftPwm; sumRight += rightPwm; loops++;
  }
  const left = loops ? sumLeft / loops : PID.base, right = loops ? sumRight / loops : PID.base;
  const side = error < 0 ? "left" : "right";
  const status = Math.abs(error) === 3 ? "Lost the line: turning back the way it went"
    : Math.abs(error) === 2 ? `Line far to the ${side}: big correction`
    : Math.abs(error) === 1 ? `Line a little to the ${side}: small correction`
    : "Centred: both wheels at cruising speed";
  const level = (on: boolean) => (on ? "HIGH · black" : "LOW · floor");
  return {
    pose, left: left / 255, right: right / 255, status, laps: lapsOf(travelled),
    state: { pose, travelled, lastError, integral, carry },
    readings: {
      "Left (D2)": level(sensors.left), "Centre (D3)": level(sensors.centre), "Right (D8)": level(sensors.right),
      Error: String(error), "Speed L/R (PWM)": `${Math.round(left)} / ${Math.round(right)}`,
    },
  };
}

// ---------- Sumo: a black ring with a white edge, and a passive opponent to push out ----------

export const RING = { r: 77, edge: 5 };
const ROBOT_R = 10, OPPONENT_R = 10, ATTACK_CM = 100, PUSHING_CM = 15, START_DELAY = 5;
export type SumoState = { pose: Pose; opponent: { x: number; z: number }; time: number; mode: "edge-back" | "edge-turn" | "run"; until: number; turn: 1 | -1; outcome: "" | "won" | "lost" };
export const sumoStart = (opponent = { x: 0, z: -25 }): SumoState => ({ pose: { x: 0, z: 45, heading: Math.PI }, opponent, time: 0, mode: "run", until: 0, turn: 1, outcome: "" });

/**
 * What the HC-SR04 reads: distance to the opponent if any of its body is inside the ±17° beam (close
 * up, its width fills more of the beam), else 999 (no echo).
 */
export function sonarCm(pose: Pose, opponent: { x: number; z: number }) {
  const f = forward(pose.heading);
  const front = { x: pose.x + f.x * 12, z: pose.z + f.z * 12 };
  const dx = opponent.x - front.x, dz = opponent.z - front.z, d = Math.hypot(dx, dz);
  if (d <= OPPONENT_R) return 2;
  const off = Math.acos(Math.max(-1, Math.min(1, (f.x * dx + f.z * dz) / d)));
  return off < 0.3 + Math.min(0.35, Math.asin(OPPONENT_R / d)) ? Math.max(2, Math.round(d - OPPONENT_R)) : 999;
}

/** The two edge sensors: true over the white edge (the sketch reads that as LOW). */
export function edgeSensors(pose: Pose) {
  const s = sensorPoints(pose, 11, 6);
  const white = (p: { x: number; z: number }) => Math.hypot(p.x, p.z) > RING.r - RING.edge;
  return { left: white(s.left), right: white(s.right) };
}

export function stepSumo(state: SumoState, dt: number): DriveFrame & { state: SumoState } {
  let { pose, opponent, mode, until, turn, outcome } = state;
  const time = state.time + dt;
  const edge = edgeSensors(pose);
  const distance = sonarCm(pose, opponent);
  let l = 0, r = 0, status: string;
  if (outcome) status = outcome === "won" ? "Pushed the opponent out of the ring! You win." : "Drove out of the ring: the opponent wins.";
  else if (time < START_DELAY) status = `Sumo rules: waiting ${(START_DELAY - time).toFixed(1)} s before moving`;
  else {
    // The sketch's loop: a timed back-off and turn at the edge, otherwise attack or search.
    if (mode === "edge-back" && time >= until) { mode = "edge-turn"; until = time + 0.25; }
    if (mode === "edge-turn" && time >= until) mode = "run";
    // Already shoving the opponent (closer than 15 cm): finish the push, even at the edge.
    if (mode === "run" && (edge.left || edge.right) && distance >= PUSHING_CM) { mode = "edge-back"; until = time + 0.3; turn = edge.left ? -1 : 1; }
    if (mode === "edge-back") { l = -1; r = -1; status = "White edge seen: backing off"; }
    else if (mode === "edge-turn") { [l, r] = turn < 0 ? [1, -1] : [-1, 1]; status = `Turning away from the edge (${turn < 0 ? "right" : "left"})`; }
    else if (distance < ATTACK_CM) { l = 1; r = 1; status = `Opponent ${distance} cm ahead: charging!`; }
    else { l = 1; r = -1; status = "Nothing ahead: spinning to search"; }
  }
  if (!outcome) {
    const w = sumoWorld({ pose, opponent, outcome }, l, r, dt);
    pose = w.pose; opponent = w.opponent; outcome = w.outcome;
    if (outcome) { l = 0; r = 0; status = outcome === "won" ? "Pushed the opponent out of the ring! You win." : "Drove out of the ring: the opponent wins."; }
  }
  return {
    pose, left: l, right: r, status, opponent,
    state: { pose, opponent, time, mode, until, turn, outcome },
    readings: {
      "Distance (D8/D9)": distance >= 999 ? "no echo" : `${distance} cm`,
      "Left edge (D2)": edge.left ? "LOW · white edge" : "HIGH · black ring",
      "Right edge (D3)": edge.right ? "LOW · white edge" : "HIGH · black ring",
    },
  };
}

/** The sumo ring's physics for one step: drive, shove the opponent on contact, decide a ring-out. */
export function sumoWorld(state: { pose: Pose; opponent: { x: number; z: number }; outcome: SumoState["outcome"] }, l: number, r: number, dt: number) {
  let { pose, opponent, outcome } = state;
  {
    pose = driveStep(pose, l, r, dt).pose;
    // Contact: the robot shoves the opponent; the opponent's weight slows the robot a little. The
    // flat front scoop pushes whatever is in front of it straight ahead; elsewhere it is a glancing blow.
    const dx = opponent.x - pose.x, dz = opponent.z - pose.z, d = Math.hypot(dx, dz), reach = ROBOT_R + OPPONENT_R;
    if (d < reach && d > 1e-6) {
      const f = forward(pose.heading), along = dx * f.x + dz * f.z, across = Math.sqrt(Math.max(0, d * d - along * along));
      const [ux, uz, shift] = along > d * 0.5 ? [f.x, f.z, Math.sqrt(reach * reach - across * across) - along] : [dx / d, dz / d, reach - d];
      opponent = { x: opponent.x + ux * shift * 0.7, z: opponent.z + uz * shift * 0.7 };
      pose = { ...pose, x: pose.x - ux * shift * 0.3, z: pose.z - uz * shift * 0.3 };
    }
    if (Math.hypot(opponent.x, opponent.z) > RING.r) outcome = "won";
    else if (Math.hypot(pose.x, pose.z) > RING.r) outcome = "lost";
  }
  return { pose, opponent, outcome };
}

// ---------- Robotic arm: four servos, side view (reach r, height y) and top view (yaw) ----------

export const ARM = { h0: 8, l1: 12, l2: 14, lowest: [0, 15, 0, 20], highest: [180, 165, 180, 110], stepS: 0.015, closedAt: 35, grabWithin: 3.5 };
export const CUP = { r: 17, yaw: -45, radius: 4.5 };
export type ArmState = { angles: number[]; carry: number; block: { r: number; yaw: number; y: number; held: boolean }; delivered: boolean };
export const armStart = (): ArmState => ({ angles: [90, 90, 90, 90], carry: 0, block: { r: 17, yaw: 45, y: 1.5, held: false }, delivered: false });
export const JOINTS = ["Base (D3)", "Shoulder (D5)", "Elbow (D6)", "Gripper (D9)"];

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Where the gripper is: the shoulder angle is measured from horizontal; the elbow at 180° is straight. */
export function armTip(angles: number[]) {
  const a1 = rad(angles[1]), a2 = rad(angles[1] + angles[2] - 180);
  const elbow = { r: ARM.l1 * Math.cos(a1), y: ARM.h0 + ARM.l1 * Math.sin(a1) };
  return { elbow, r: elbow.r + ARM.l2 * Math.cos(a2), y: elbow.y + ARM.l2 * Math.sin(a2), yaw: angles[0] - 90 };
}

/** Distance between two points given as (reach, yaw in degrees, height). */
function gap(a: { r: number; yaw: number; y: number }, b: { r: number; yaw: number; y: number }) {
  const ax = a.r * Math.cos(rad(a.yaw)), az = a.r * Math.sin(rad(a.yaw)), bx = b.r * Math.cos(rad(b.yaw)), bz = b.r * Math.sin(rad(b.yaw));
  return Math.hypot(ax - bx, az - bz, a.y - b.y);
}

/** One frame of the sketch: each held stick moves its joint 1° every 15 ms, within the joint's limits. */
export function stepArm(state: ArmState, sticks: number[], dt: number) {
  const angles = state.angles.slice();
  let { carry, block, delivered } = state;
  let blocked = false;
  carry += dt;
  while (carry >= ARM.stepS) {
    carry -= ARM.stepS;
    for (let i = 0; i < 4; i++) {
      if (!sticks[i]) continue;
      const before = angles[i];
      angles[i] = Math.max(ARM.lowest[i], Math.min(ARM.highest[i], angles[i] + Math.sign(sticks[i])));
      if (armTip(angles).y < 0.5) { angles[i] = before; blocked = true; }   // the gripper is on the table
      // The jaws close on the block when they shut around it.
      if (i === 3 && !block.held && before > ARM.closedAt && angles[3] <= ARM.closedAt && gap(armTip(angles), block) <= ARM.grabWithin) block = { ...block, held: true };
      if (i === 3 && block.held && angles[3] > ARM.closedAt) {
        const tip = armTip(angles);
        const inCup = gap({ ...tip, y: 0 }, { r: CUP.r, yaw: CUP.yaw, y: 0 }) <= CUP.radius;
        block = { r: inCup ? CUP.r : tip.r, yaw: inCup ? CUP.yaw : tip.yaw, y: 1.5, held: false };
        delivered = delivered || inCup;
      }
    }
  }
  const tip = armTip(angles);
  if (block.held) block = { r: tip.r, yaw: tip.yaw, y: tip.y, held: true };
  const closed = angles[3] <= ARM.closedAt;
  const status = delivered ? "The block is in the cup. Well done!"
    : block.held ? "Holding the block: swing it over the cup and open the gripper"
    : blocked ? "The gripper is touching the table"
    : gap(tip, block) <= ARM.grabWithin && !closed ? "Around the block: close the gripper"
    : "Move the gripper down around the block";
  return {
    state: { angles, carry, block, delivered },
    status,
    readings: Object.fromEntries([...JOINTS.map((name, i) => [name, `${angles[i]}°${i === 3 ? (closed ? " · closed" : " · open") : ""}`]), ["Gripper height", `${tip.y.toFixed(1)} cm`]]) as Record<string, string>,
  };
}
/**
 * The arm's world when the real sketch drives the servos: the joints move towards the angles the
 * servos are commanded to (the gripper cannot go through the table), and the jaws pick up the block
 * when they close around it and let go of it when they open (in the cup counts as delivered).
 */
export function armFollow(state: ArmState, targets: (number | null)[]) {
  const angles = state.angles.slice();
  let { block, delivered } = state;
  for (let i = 0; i < 4; i++) {
    const t = targets[i];
    if (t === null || t === undefined) continue;
    const before = angles[i];
    angles[i] = Math.max(ARM.lowest[i], Math.min(ARM.highest[i], Math.round(t)));
    if (armTip(angles).y < 0.5) angles[i] = before;
    if (i === 3 && !block.held && before > ARM.closedAt && angles[3] <= ARM.closedAt && gap(armTip(angles), block) <= ARM.grabWithin) block = { ...block, held: true };
    if (i === 3 && block.held && angles[3] > ARM.closedAt) {
      const tip = armTip(angles);
      const inCup = gap({ ...tip, y: 0 }, { r: CUP.r, yaw: CUP.yaw, y: 0 }) <= CUP.radius;
      block = { r: inCup ? CUP.r : tip.r, yaw: inCup ? CUP.yaw : tip.yaw, y: 1.5, held: false };
      delivered = delivered || inCup;
    }
  }
  const tip = armTip(angles);
  if (block.held) block = { r: tip.r, yaw: tip.yaw, y: tip.y, held: true };
  return { ...state, angles, block, delivered };
}

/** Arrival is judged on the average of both eyes, which is only high when the robot faces the light
 *  and is close (about 40 cm): a single eye looking sideways at the light cannot trigger it. */
export const ARRIVED = 700;

/** Brightness an LDR module would report (0–1023), facing 35° to one side of the robot. */
export function eyeReading(pose: Pose, side: 1 | -1, light: { x: number; z: number }) {
  const s = sensorPoints(pose, 9, 4)[side === 1 ? "left" : "right"];
  const dx = light.x - s.x, dz = light.z - s.z, d2 = dx * dx + dz * dz;
  const facing = pose.heading + side * 0.6;
  const cos = (Math.sin(facing) * dx + Math.cos(facing) * dz) / Math.sqrt(d2 || 1);
  // Falls off with distance squared; 1 m away it still reads about half of full scale facing the light.
  return Math.round(Math.min(1023, (1023 * 10000) / (d2 + 10000)) * (0.2 + 0.8 * Math.max(0, cos)));
}

export function stepLightSeeker(pose: Pose, light: { x: number; z: number }, dt: number): DriveFrame {
  const left = eyeReading(pose, 1, light), right = eyeReading(pose, -1, light);
  const brightest = Math.max(left, right), average = (left + right) / 2;
  let l = 1, r = 1, status = "Light ahead: driving straight";
  if (average > ARRIVED) { l = 0; r = 0; status = "Reached the light: stopped"; }
  else if (brightest < 120) { l = -1; r = 1; status = "Too dark: spinning to search"; }
  else if (left > right + 40) { l = 0; status = "Brighter on the left: turning left"; }
  else if (right > left + 40) { r = 0; status = "Brighter on the right: turning right"; }
  const next = driveStep(pose, l, r, dt);
  return { pose: next.pose, left: l, right: r, status: next.bumped ? "Bumped the wall: turning away" : status, readings: { "Left eye (A0)": String(left), "Right eye (A1)": String(right) } };
}

export type RemoteCommand = "F" | "B" | "L" | "R" | "S";
const COMMANDS: Record<RemoteCommand, [number, number, string]> = { F: [1, 1, "Forward"], B: [-1, -1, "Reverse"], L: [-1, 1, "Spinning left"], R: [1, -1, "Spinning right"], S: [0, 0, "Stopped"] };
export function stepRemote(pose: Pose, command: RemoteCommand, dt: number): DriveFrame {
  const [l, r, label] = COMMANDS[command];
  const next = driveStep(pose, l, r, dt);
  return { pose: next.pose, left: l, right: r, status: next.bumped ? "Bumped the wall: turn or reverse" : label, readings: { "Last command": command } };
}
