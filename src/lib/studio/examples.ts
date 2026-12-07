// Ready-made Maker Studio projects: wired circuits with working code, as starting points to modify.
import type { PlacedPart, StudioDoc, StudioWire } from "@/lib/studio/circuit";

const part = (id: string, type: PlacedPart["type"], x: number, y: number, props: PlacedPart["props"] = {}): PlacedPart => ({ id, type, x, y, props });
const w = (id: string, a: string, b: string, colour = "blue"): StudioWire => ({ id, a, b, colour });

export type StudioExample = { id: string; name: string; level: string; summary: string; doc: StudioDoc };

const blinkCode = `// Blink: the first program on every new board.
const int LED_PIN = 13;

void setup() {
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  delay(500);
  digitalWrite(LED_PIN, LOW);
  delay(500);
}
`;

export const EMPTY_DOC: StudioDoc = { version: 1, parts: [], wires: [], code: `void setup() {
  // runs once
}

void loop() {
  // runs forever
}
` };

export const STUDIO_EXAMPLES: StudioExample[] = [
  {
    id: "blink", name: "Blink an LED", level: "Beginner", summary: "D13 → 220 Ω → LED → GND. Change the delays and press Run again.",
    doc: { version: 1, code: blinkCode,
      parts: [part("r1", "resistor", 560, 190, { ohms: 220 }), part("led1", "led", 700, 120, { colour: "red" })],
      wires: [w("w1", "uno:D13", "r1:a", "orange"), w("w2", "r1:b", "led1:anode", "orange"), w("w3", "led1:cathode", "uno:GND_T", "black")] },
  },
  {
    id: "traffic", name: "Traffic light", level: "Beginner", summary: "Three LEDs in sequence on D10, D9 and D8.",
    doc: { version: 1,
      code: `const int RED = 10, AMBER = 9, GREEN = 8;

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(AMBER, OUTPUT);
  pinMode(GREEN, OUTPUT);
}

void show(int red, int amber, int green, int ms) {
  digitalWrite(RED, red);
  digitalWrite(AMBER, amber);
  digitalWrite(GREEN, green);
  delay(ms);
}

void loop() {
  show(HIGH, LOW, LOW, 2000);   // stop
  show(HIGH, HIGH, LOW, 800);   // get ready
  show(LOW, LOW, HIGH, 2000);   // go
  show(LOW, HIGH, LOW, 800);    // slow down
}
`,
      parts: [part("r1", "resistor", 520, 110, { ohms: 220 }), part("r2", "resistor", 520, 170, { ohms: 220 }), part("r3", "resistor", 520, 230, { ohms: 220 }),
        part("led1", "led", 680, 60, { colour: "red" }), part("led2", "led", 750, 60, { colour: "yellow" }), part("led3", "led", 820, 60, { colour: "green" })],
      wires: [w("w1", "uno:D10", "r1:a", "red"), w("w2", "uno:D9", "r2:a", "yellow"), w("w3", "uno:D8", "r3:a", "green"),
        w("w4", "r1:b", "led1:anode", "red"), w("w5", "r2:b", "led2:anode", "yellow"), w("w6", "r3:b", "led3:anode", "green"),
        w("w7", "led1:cathode", "uno:GND_T", "black"), w("w8", "led2:cathode", "led1:cathode", "black"), w("w9", "led3:cathode", "led2:cathode", "black")] },
  },
  {
    id: "night-light", name: "Night light", level: "Intermediate", summary: "Light sensor on A0 switches an LED on when it gets dark. Drag the light slider.",
    doc: { version: 1,
      code: `const int LED_PIN = 9;
const int THRESHOLD = 400;   // tune this with the Serial monitor

void setup() {
  pinMode(LED_PIN, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(A0);
  Serial.print("light:");
  Serial.println(light);
  digitalWrite(LED_PIN, light < THRESHOLD ? HIGH : LOW);
  delay(200);
}
`,
      parts: [part("s1", "light-sensor", 600, 620, { light: 0.7 }), part("r1", "resistor", 560, 190, { ohms: 330 }), part("led1", "led", 700, 120, { colour: "white" })],
      wires: [w("w1", "s1:vcc", "uno:5V", "red"), w("w2", "s1:gnd", "uno:GND_B1", "black"), w("w3", "s1:ao", "uno:A0", "yellow"),
        w("w4", "uno:D9", "r1:a", "blue"), w("w5", "r1:b", "led1:anode", "blue"), w("w6", "led1:cathode", "uno:GND_T", "black")] },
  },
  {
    id: "parking", name: "Parking sensor", level: "Intermediate", summary: "HC-SR04 measures distance; the buzzer beeps faster as you get closer.",
    doc: { version: 1,
      code: `const int TRIG = 7, ECHO = 6, BUZZER = 8;

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  Serial.begin(9600);
}

long readCm() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  return pulseIn(ECHO, HIGH, 30000) / 58;
}

void loop() {
  long cm = readCm();
  Serial.print("cm:");
  Serial.println(cm);
  if (cm > 0 && cm < 30) {
    tone(BUZZER, 1000, 60);
    delay(cm * 10);
  } else {
    noTone(BUZZER);
    delay(100);
  }
}
`,
      parts: [part("u1", "ultrasonic", 560, 120, { distance: 60 }), part("z1", "buzzer", 760, 120)],
      wires: [w("w1", "u1:vcc", "uno:5V", "red"), w("w2", "u1:gnd", "uno:GND_B2", "black"), w("w3", "u1:trig", "uno:D7", "green"), w("w4", "u1:echo", "uno:D6", "yellow"),
        w("w5", "z1:plus", "uno:D8", "blue"), w("w6", "z1:minus", "uno:GND_T", "black")] },
  },
  {
    id: "servo-knob", name: "Servo controlled by a knob", level: "Advanced", summary: "Potentiometer on A0 sets the servo angle on D9.",
    doc: { version: 1,
      code: `#include <Servo.h>

Servo arm;

void setup() {
  arm.attach(9);
}

void loop() {
  int raw = analogRead(A0);              // 0..1023
  int angle = map(raw, 0, 1023, 0, 180);  // 0..180 degrees
  arm.write(angle);
  delay(15);
}
`,
      parts: [part("p1", "potentiometer", 600, 620, { position: 0.3 }), part("s1", "servo", 600, 120)],
      wires: [w("w1", "p1:end1", "uno:GND_B1", "black"), w("w2", "p1:end2", "uno:5V", "red"), w("w3", "p1:wiper", "uno:A0", "yellow"),
        w("w4", "s1:gnd", "uno:GND_T", "black"), w("w5", "s1:vcc", "uno:5V", "red"), w("w6", "s1:signal", "uno:D9", "orange")] },
  },
  {
    id: "motor", name: "Motor speed and direction", level: "Advanced", summary: "H-bridge on D7/D6 sets direction; PWM on D5 sets speed from the knob.",
    doc: { version: 1,
      code: `const int IN1 = 7, IN2 = 6, EN = 5;

void setup() {
  pinMode(IN1, OUTPUT);
  pinMode(IN2, OUTPUT);
  pinMode(EN, OUTPUT);
}

void loop() {
  int raw = analogRead(A0);
  int speed = map(abs(raw - 512), 0, 512, 0, 255);
  // Left half of the knob: reverse. Right half: forward.
  digitalWrite(IN1, raw > 512 ? HIGH : LOW);
  digitalWrite(IN2, raw > 512 ? LOW : HIGH);
  analogWrite(EN, speed);
  delay(20);
}
`,
      parts: [part("m1", "motor-driver", 600, 110), part("p1", "potentiometer", 600, 620, { position: 0.8 })],
      wires: [w("w1", "m1:vcc", "uno:5V", "red"), w("w2", "m1:gnd", "uno:GND_B2", "black"), w("w3", "m1:in1", "uno:D7", "green"), w("w4", "m1:in2", "uno:D6", "yellow"), w("w5", "m1:en", "uno:D5", "blue"),
        w("w6", "p1:end1", "uno:GND_B1", "black"), w("w7", "p1:end2", "uno:5V", "red"), w("w8", "p1:wiper", "uno:A0", "orange")] },
  },
  {
    id: "fan-speed", name: "Fan speed with a MOSFET", level: "Intermediate", summary: "A battery-powered motor switched by a MOSFET; the knob on A0 sets the PWM on its gate (D9).",
    doc: { version: 1,
      code: `// Fan speed: the knob sets the PWM on the MOSFET's gate, and the MOSFET
// switches the motor's battery current, far more than a pin could give.
const int GATE_PIN = 9;

void setup() {
  pinMode(GATE_PIN, OUTPUT);
}

void loop() {
  int speed = analogRead(A0) / 4;   // 0..1023 → 0..255
  analogWrite(GATE_PIN, speed);
  delay(20);
}
`,
      parts: [part("b1", "battery", 900, 330, { volts: 6 }), part("m1", "dc-motor", 860, 60), part("q1", "mosfet", 700, 90), part("r1", "resistor", 560, 230, { ohms: 10_000 }), part("p1", "potentiometer", 600, 620, { position: 0.6 })],
      wires: [w("w1", "q1:g", "uno:D9", "blue"), w("w2", "q1:g", "r1:b", "blue"), w("w3", "r1:a", "uno:GND_T", "black"), w("w4", "q1:s", "uno:GND_B1", "black"),
        w("w5", "q1:d", "m1:minus", "orange"), w("w6", "m1:plus", "b1:plus", "red"), w("w7", "b1:minus", "uno:GND_B2", "black"),
        w("w8", "p1:end1", "uno:GND_B2", "black"), w("w9", "p1:end2", "uno:5V", "red"), w("w10", "p1:wiper", "uno:A0", "green")] },
  },
  {
    id: "colour-dial", name: "Colour dial", level: "Intermediate", summary: "Turn the rotary encoder to spin a rainbow round the NeoPixel ring; press it to switch the ring off and on.",
    doc: { version: 1,
      code: `#include <Adafruit_NeoPixel.h>

const int CLK = 2, DT = 3, SW = 4, RING_PIN = 6;
Adafruit_NeoPixel ring(12, RING_PIN, NEO_GRB + NEO_KHZ800);
int lastClk = HIGH, position = 0;
bool on = true, lastSw = HIGH;

void show() {
  for (int i = 0; i < ring.numPixels(); i++) {
    uint16_t hue = position * 2730L + i * 65536L / ring.numPixels();   // 24 clicks = once round
    ring.setPixelColor(i, on ? ring.ColorHSV(hue) : 0);
  }
  ring.show();
}

void setup() {
  pinMode(CLK, INPUT);
  pinMode(DT, INPUT);
  pinMode(SW, INPUT_PULLUP);
  ring.begin();
  ring.setBrightness(60);
  show();
}

void loop() {
  int clk = digitalRead(CLK);
  if (clk != lastClk && clk == LOW) {            // one click of the knob
    position += digitalRead(DT) != clk ? 1 : -1;  // CLK changed first: clockwise
    show();
  }
  lastClk = clk;
  bool sw = digitalRead(SW);
  if (sw == LOW && lastSw == HIGH) { on = !on; show(); }
  lastSw = sw;
  delay(1);
}
`,
      parts: [part("e1", "rotary-encoder", 560, 80), part("n1", "neopixel", 780, 60, { count: 12 })],
      wires: [w("w1", "e1:clk", "uno:D2", "blue"), w("w2", "e1:dt", "uno:D3", "green"), w("w3", "e1:sw", "uno:D4", "yellow"), w("w4", "e1:vcc", "uno:5V", "red"), w("w5", "e1:gnd", "uno:GND_T", "black"),
        w("w6", "n1:din", "uno:D6", "orange"), w("w7", "n1:vcc", "uno:5V", "red"), w("w8", "n1:gnd", "uno:GND_B1", "black")] },
  },
  {
    id: "weather-station", name: "Weather station", level: "Advanced", summary: "A DHT22 on D7 measures temperature and humidity; an I2C OLED on A4/A5 shows them.",
    doc: { version: 1,
      code: `#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <DHT.h>

Adafruit_SSD1306 display(128, 64, &Wire, -1);
DHT dht(7, DHT22);

void setup() {
  Serial.begin(9600);
  dht.begin();
  if (!display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) {
    Serial.println(F("OLED not found: check SDA to A4, SCL to A5 and power"));
    while (true) {}
  }
  display.setTextColor(SSD1306_WHITE);
}

void loop() {
  float celsius = dht.readTemperature();   // the DHT22 needs 2 s between readings
  float humidity = dht.readHumidity();
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println(F("Weather station"));
  if (isnan(celsius)) {
    display.setCursor(0, 28);
    display.println(F("Sensor error"));
  } else {
    display.setTextSize(2);
    display.setCursor(0, 18);
    display.print(celsius, 1);
    display.println(F(" C"));
    display.setCursor(0, 42);
    display.print(humidity, 0);
    display.println(F(" %RH"));
    Serial.print(F("temp:")); Serial.print(celsius); Serial.print(F(" humidity:")); Serial.println(humidity);
  }
  display.display();
  delay(2000);
}
`,
      parts: [part("o1", "oled", 560, 70), part("t1", "dht22", 760, 70, { celsius: 23.5, humidity: 48 })],
      wires: [w("w1", "o1:gnd", "uno:GND_B1", "black"), w("w2", "o1:vcc", "uno:5V", "red"), w("w3", "o1:sda", "uno:A4", "blue"), w("w4", "o1:scl", "uno:A5", "yellow"),
        w("w5", "t1:vcc", "uno:5V", "red"), w("w6", "t1:gnd", "uno:GND_T", "black"), w("w7", "t1:data", "uno:D7", "green")] },
  },
  {
    id: "keypad-lock", name: "Keypad code lock", level: "Advanced", summary: "Type 1234 then # on the keypad: the LCD says Unlocked and the green LED lights. * starts again.",
    doc: { version: 1,
      code: `#include <Keypad.h>
#include <LiquidCrystal_I2C.h>

const byte ROWS = 4, COLS = 4;
char keys[ROWS][COLS] = {
  {'1', '2', '3', 'A'},
  {'4', '5', '6', 'B'},
  {'7', '8', '9', 'C'},
  {'*', '0', '#', 'D'},
};
byte rowPins[ROWS] = {9, 8, 7, 6};
byte colPins[COLS] = {5, 4, 3, 2};
Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);
LiquidCrystal_I2C lcd(0x27, 16, 2);

const char SECRET[] = "1234";
const int GREEN_LED = 12;
char entered[5];
byte count = 0;

void prompt() {
  lcd.clear();
  lcd.print(F("Enter code:"));
  lcd.setCursor(0, 1);
  count = 0;
}

void setup() {
  pinMode(GREEN_LED, OUTPUT);
  lcd.init();
  lcd.backlight();
  prompt();
}

void loop() {
  char key = keypad.getKey();
  if (!key) return;
  if (key == '*') { prompt(); return; }    // * starts again
  if (key == '#') {                        // # checks the code
    entered[count] = '\\0';
    lcd.clear();
    if (strcmp(entered, SECRET) == 0) {
      lcd.print(F("Unlocked!"));
      digitalWrite(GREEN_LED, HIGH);
    } else {
      lcd.print(F("Wrong code"));
    }
    delay(2000);
    digitalWrite(GREEN_LED, LOW);
    prompt();
    return;
  }
  if (count < 4) {
    entered[count++] = key;
    lcd.print('*');                        // hide the digits as they are typed
  }
}
`,
      parts: [part("k1", "keypad", 520, 40), part("l1", "lcd1602", 720, 60), part("r1", "resistor", 760, 230, { ohms: 220 }), part("g1", "led", 900, 200, { colour: "green" })],
      wires: [...["r1", "r2", "r3", "r4", "c1", "c2", "c3", "c4"].map((pin, i) => w(`k${i}`, `k1:${pin}`, `uno:D${9 - i}`, i < 4 ? "blue" : "green")),
        w("w1", "l1:gnd", "uno:GND_B1", "black"), w("w2", "l1:vcc", "uno:5V", "red"), w("w3", "l1:sda", "uno:A4", "orange"), w("w4", "l1:scl", "uno:A5", "yellow"),
        w("w5", "uno:D12", "r1:a", "white"), w("w6", "r1:b", "g1:anode", "white"), w("w7", "g1:cathode", "uno:GND_T", "black")] },
  },
];
