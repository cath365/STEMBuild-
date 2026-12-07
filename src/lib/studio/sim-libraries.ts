// Arduino libraries the browser toolchain does not ship, written for the simulator with the same API
// as the popular originals so sketches copied from tutorials compile unchanged. Each replaces its
// #include line, followed by a #line directive so compiler errors keep the learner's line numbers.

const LIQUID_CRYSTAL_I2C = String.raw`
#include <Wire.h>
#include <Print.h>
// LiquidCrystal_I2C (STEMBuild simulator edition): an HD44780 16x2 LCD behind a PCF8574 backpack,
// driven in 4-bit mode. P0 = RS, P2 = EN, P3 = backlight, P4-P7 = D4-D7.
class LiquidCrystal_I2C : public Print {
 public:
  LiquidCrystal_I2C(uint8_t addr, uint8_t cols, uint8_t rows) : _addr(addr), _cols(cols), _rows(rows), _backlight(0), _control(0x04), _entry(0x02) {}
  void init() { begin(); }
  void begin(uint8_t cols = 0, uint8_t rows = 0, uint8_t charsize = 0) {
    (void)cols; (void)rows; (void)charsize;
    Wire.begin();
    delay(50);
    expander(0);
    send4(0x30, 0); delayMicroseconds(4500);
    send4(0x30, 0); delayMicroseconds(4500);
    send4(0x30, 0); delayMicroseconds(150);
    send4(0x20, 0);
    command(0x28);
    command(0x08 | _control);
    clear();
    command(0x04 | _entry);
  }
  void clear() { command(0x01); delayMicroseconds(2000); }
  void home() { command(0x02); delayMicroseconds(2000); }
  void setCursor(uint8_t col, uint8_t row) {
    static const uint8_t offsets[] = { 0x00, 0x40, 0x14, 0x54 };
    if (row > 3) row = 3;
    command(0x80 | (col + offsets[row]));
  }
  void noDisplay() { _control &= ~0x04; command(0x08 | _control); }
  void display() { _control |= 0x04; command(0x08 | _control); }
  void noCursor() { _control &= ~0x02; command(0x08 | _control); }
  void cursor() { _control |= 0x02; command(0x08 | _control); }
  void noBlink() { _control &= ~0x01; command(0x08 | _control); }
  void blink() { _control |= 0x01; command(0x08 | _control); }
  void scrollDisplayLeft() { command(0x18); }
  void scrollDisplayRight() { command(0x1C); }
  void leftToRight() { _entry |= 0x02; command(0x04 | _entry); }
  void rightToLeft() { _entry &= ~0x02; command(0x04 | _entry); }
  void backlight() { _backlight = 0x08; expander(0); }
  void noBacklight() { _backlight = 0; expander(0); }
  void setBacklight(uint8_t on) { if (on) backlight(); else noBacklight(); }
  void createChar(uint8_t location, uint8_t charmap[]) {
    command(0x40 | ((location & 7) << 3));
    for (int i = 0; i < 8; i++) write(charmap[i]);
  }
  void command(uint8_t value) { send(value, 0); }
  virtual size_t write(uint8_t value) { send(value, 0x01); return 1; }
  using Print::write;
 private:
  void send(uint8_t value, uint8_t mode) { send4(value & 0xF0, mode); send4((value << 4) & 0xF0, mode); }
  void send4(uint8_t nibble, uint8_t mode) { expander(nibble | mode | 0x04); delayMicroseconds(1); expander(nibble | mode); delayMicroseconds(40); }
  void expander(uint8_t data) { Wire.beginTransmission(_addr); Wire.write(data | _backlight); Wire.endTransmission(); }
  uint8_t _addr, _cols, _rows, _backlight, _control, _entry;
};
`;

const KEYPAD = String.raw`
// Keypad (STEMBuild simulator edition): scans a matrix keypad the standard way. Rows are inputs with
// pull-ups; each column in turn is driven LOW, and a held key pulls its row LOW.
#define makeKeymap(x) ((char*)x)
#define NO_KEY '\0'
typedef enum { IDLE, PRESSED, HOLD, RELEASED } KeyState;
class Keypad {
 public:
  Keypad(char* keymap, byte* rowPins, byte* colPins, byte numRows, byte numCols)
    : _keymap(keymap), _rowPins(rowPins), _colPins(colPins), _rows(numRows), _cols(numCols), _last(NO_KEY), _state(IDLE), _scanTime(0), _debounce(10) {}
  char getKey() {
    if (millis() - _scanTime < _debounce) return NO_KEY;
    _scanTime = millis();
    char now = scan();
    char result = NO_KEY;
    if (now != _last) {
      _state = now != NO_KEY ? PRESSED : RELEASED;
      if (now != NO_KEY) result = now;
      _last = now;
    } else {
      _state = now != NO_KEY ? HOLD : IDLE;
    }
    return result;
  }
  char waitForKey() { char key; while ((key = getKey()) == NO_KEY) {} return key; }
  KeyState getState() { return _state; }
  bool isPressed(char key) { return scan() == key; }
  void setDebounceTime(unsigned int ms) { _debounce = ms < 1 ? 1 : ms; }
  void setHoldTime(unsigned int ms) { (void)ms; }
  void begin(char* keymap) { _keymap = keymap; }
 private:
  char scan() {
    for (byte r = 0; r < _rows; r++) pinMode(_rowPins[r], INPUT_PULLUP);
    char found = NO_KEY;
    for (byte c = 0; c < _cols; c++) {
      pinMode(_colPins[c], OUTPUT);
      digitalWrite(_colPins[c], LOW);
      for (byte r = 0; r < _rows; r++) if (found == NO_KEY && digitalRead(_rowPins[r]) == LOW) found = _keymap[r * _cols + c];
      digitalWrite(_colPins[c], HIGH);
      pinMode(_colPins[c], INPUT);
    }
    return found;
  }
  char* _keymap; byte* _rowPins; byte* _colPins; byte _rows, _cols;
  char _last; KeyState _state; unsigned long _scanTime; unsigned int _debounce;
};
`;

const STEPPER = String.raw`
// Stepper (STEMBuild simulator edition): the 4-wire full-step sequence of the Arduino Stepper library.
// For a 28BYJ-48 on a ULN2003 board use Stepper(2048, IN1, IN3, IN2, IN4).
class Stepper {
 public:
  Stepper(int stepsPerRevolution, int pin1, int pin2, int pin3, int pin4) : _steps(stepsPerRevolution), _delayUs(10000), _index(0) {
    _pins[0] = pin1; _pins[1] = pin2; _pins[2] = pin3; _pins[3] = pin4;
    for (int i = 0; i < 4; i++) pinMode(_pins[i], OUTPUT);
  }
  void setSpeed(long rpm) { if (rpm > 0) _delayUs = 60UL * 1000UL * 1000UL / (unsigned long)_steps / (unsigned long)rpm; }
  void step(int count) {
    int direction = count > 0 ? 1 : -1;
    unsigned int left = count > 0 ? count : -count;
    while (left-- > 0) {
      unsigned long start = micros();
      _index = (_index + direction + 4) % 4;
      drive(_index);
      while (micros() - start < _delayUs) {}
    }
  }
  int version() { return 5; }
 private:
  void drive(int phase) {
    static const uint8_t PATTERN[4] = { 0b1010, 0b0110, 0b0101, 0b1001 };
    for (int i = 0; i < 4; i++) digitalWrite(_pins[i], (PATTERN[phase] >> (3 - i)) & 1);
  }
  int _steps; unsigned long _delayUs; int _index; int _pins[4];
};
`;

const NEOPIXEL = String.raw`
// Adafruit_NeoPixel (STEMBuild simulator edition): same API; show() hands the colours to the
// simulator through the GPIOR registers instead of the 800 kHz WS2812 waveform.
typedef uint16_t neoPixelType;
#define NEO_RGB ((0 << 6) | (0 << 4) | (1 << 2) | (2))
#define NEO_GRB ((1 << 6) | (1 << 4) | (0 << 2) | (2))
#define NEO_RGBW ((3 << 6) | (0 << 4) | (1 << 2) | (2))
#define NEO_GRBW ((3 << 6) | (1 << 4) | (0 << 2) | (2))
#define NEO_KHZ800 0x0000
#define NEO_KHZ400 0x0100
class Adafruit_NeoPixel {
 public:
  Adafruit_NeoPixel(uint16_t n, int16_t pin = 6, neoPixelType type = NEO_GRB + NEO_KHZ800) : _n(0), _pin(pin), _brightness(0), _pixels(NULL) { (void)type; updateLength(n); }
  Adafruit_NeoPixel() : _n(0), _pin(-1), _brightness(0), _pixels(NULL) {}
  ~Adafruit_NeoPixel() { free(_pixels); }
  void begin() { if (_pin >= 0) { pinMode(_pin, OUTPUT); digitalWrite(_pin, LOW); } }
  void show() {
    if (!_pixels || _pin < 0) return;
    GPIOR1 = (uint8_t)_pin;
    for (uint16_t i = 0; i < _n * 3; i++) {
      uint8_t value = _pixels[i];
      if (_brightness) value = ((uint16_t)value * _brightness) >> 8;
      GPIOR0 = value;
    }
    GPIOR2 = 1;
    delayMicroseconds(50);
  }
  void setPin(int16_t pin) { _pin = pin; begin(); }
  void setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b) { if (n < _n) { _pixels[n * 3] = r; _pixels[n * 3 + 1] = g; _pixels[n * 3 + 2] = b; } }
  void setPixelColor(uint16_t n, uint8_t r, uint8_t g, uint8_t b, uint8_t w) { (void)w; setPixelColor(n, r, g, b); }
  void setPixelColor(uint16_t n, uint32_t c) { setPixelColor(n, (uint8_t)(c >> 16), (uint8_t)(c >> 8), (uint8_t)c); }
  void fill(uint32_t c = 0, uint16_t first = 0, uint16_t count = 0) {
    uint16_t end = (count == 0 || first + count > _n) ? _n : first + count;
    for (uint16_t i = first; i < end; i++) setPixelColor(i, c);
  }
  void setBrightness(uint8_t b) { _brightness = b + 1; }
  uint8_t getBrightness() const { return _brightness - 1; }
  void clear() { if (_pixels) memset(_pixels, 0, _n * 3); }
  void updateLength(uint16_t n) { free(_pixels); _pixels = (uint8_t*)calloc(n, 3); _n = _pixels ? n : 0; }
  void updateType(neoPixelType type) { (void)type; }
  uint16_t numPixels() const { return _n; }
  uint32_t getPixelColor(uint16_t n) const { return n < _n ? ((uint32_t)_pixels[n * 3] << 16) | ((uint32_t)_pixels[n * 3 + 1] << 8) | _pixels[n * 3 + 2] : 0; }
  uint8_t* getPixels() const { return _pixels; }
  int16_t getPin() const { return _pin; }
  bool canShow() { return true; }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b) { return ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
  static uint32_t Color(uint8_t r, uint8_t g, uint8_t b, uint8_t w) { return ((uint32_t)w << 24) | Color(r, g, b); }
  // hue 0-65535 goes once round the colour wheel: red, yellow, green, cyan, blue, magenta, red.
  static uint32_t ColorHSV(uint16_t hue, uint8_t sat = 255, uint8_t val = 255) {
    uint32_t h = (uint32_t)hue * 6;
    uint8_t sector = h >> 16, f = (h >> 8) & 0xFF;
    uint8_t p = (uint16_t)val * (255 - sat) / 255;
    uint8_t q = (uint16_t)val * (255 - (uint16_t)sat * f / 255) / 255;
    uint8_t t = (uint16_t)val * (255 - (uint16_t)sat * (255 - f) / 255) / 255;
    switch (sector) {
      case 0: return Color(val, t, p);
      case 1: return Color(q, val, p);
      case 2: return Color(p, val, t);
      case 3: return Color(p, q, val);
      case 4: return Color(t, p, val);
      default: return Color(val, p, q);
    }
  }
  static uint8_t gamma8(uint8_t x) { return ((uint16_t)x * x + 255) >> 8; }
  static uint32_t gamma32(uint32_t c) { return Color(gamma8(c >> 16), gamma8(c >> 8), gamma8(c)); }
 private:
  uint16_t _n; int16_t _pin; uint8_t _brightness; uint8_t* _pixels;
};
`;

const SOFTWARE_SERIAL = String.raw`
#include <Stream.h>
// SoftwareSerial (STEMBuild simulator edition): same API as the Arduino library. Receiving watches the
// RX pin for a start bit whenever the sketch calls available(), read() or peek(), then samples each
// bit in its middle, timed with micros(); sending bit-bangs 8N1 frames on TX.
class SoftwareSerial : public Stream {
 public:
  SoftwareSerial(uint8_t rx, uint8_t tx, bool inverse = false) : _rx(rx), _tx(tx), _bitUs(104), _head(0), _tail(0) { (void)inverse; }
  void begin(long baud) { _bitUs = 1000000L / baud; pinMode(_rx, INPUT_PULLUP); pinMode(_tx, OUTPUT); digitalWrite(_tx, HIGH); }
  bool listen() { return true; }
  bool isListening() { return true; }
  int available() override { poll(); return (uint8_t)(_head - _tail + 64) % 64; }
  int read() override { poll(); if (_head == _tail) return -1; uint8_t c = _buf[_tail]; _tail = (_tail + 1) % 64; return c; }
  int peek() override { poll(); return _head == _tail ? -1 : _buf[_tail]; }
  size_t write(uint8_t b) override {
    digitalWrite(_tx, LOW); delayMicroseconds(_bitUs);
    for (uint8_t i = 0; i < 8; i++) { digitalWrite(_tx, (b >> i) & 1); delayMicroseconds(_bitUs); }
    digitalWrite(_tx, HIGH); delayMicroseconds(_bitUs);
    return 1;
  }
  using Print::write;
 private:
  void poll() {
    while (digitalRead(_rx) == LOW) {
      unsigned long t0 = micros();
      uint8_t v = 0;
      for (uint8_t i = 0; i < 8; i++) {
        while (micros() - t0 < (unsigned long)_bitUs * (i + 1) + _bitUs / 2) {}
        if (digitalRead(_rx)) v |= (1 << i);
      }
      while (micros() - t0 < (unsigned long)_bitUs * 10) {}
      uint8_t next = (_head + 1) % 64;
      if (next != _tail) { _buf[_head] = v; _head = next; }
    }
  }
  uint8_t _rx, _tx;
  unsigned int _bitUs;
  volatile uint8_t _head, _tail;
  uint8_t _buf[64];
};
`;

export const SIM_LIBRARIES: Record<string, string> = {
  SoftwareSerial: SOFTWARE_SERIAL,
  LiquidCrystal_I2C: LIQUID_CRYSTAL_I2C,
  Keypad: KEYPAD,
  Stepper: STEPPER,
  Adafruit_NeoPixel: NEOPIXEL,
};

const INCLUDE = /^\s*#\s*include\s*[<"](LiquidCrystal_I2C|Keypad|Stepper|Adafruit_NeoPixel|SoftwareSerial)\.h[>"]/;

/** Replaces each supported #include with the library itself, keeping the following line numbers. */
export function injectSimLibraries(source: string) {
  const lines = source.split("\n");
  const done = new Set<string>();
  let changed = false;
  const out = lines.map((line, index) => {
    const name = line.match(INCLUDE)?.[1];
    if (!name) return line;
    changed = true;
    if (done.has(name)) return "";
    done.add(name);
    return `${SIM_LIBRARIES[name].trim()}\n#line ${index + 2}`;
  });
  return changed ? out.join("\n") : source;
}
