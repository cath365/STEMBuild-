// The browser toolchain links every bundled library into every sketch, which costs about 550 bytes of
// the Uno's 2 KB RAM even when a sketch uses none of them (Firmata alone keeps big buffers alive).
// Like the Arduino IDE, link a library's precompiled object only when the sketch includes it.

const included = (source: string, headers: string) => new RegExp(`#\\s*include\\s*[<"](?:${headers})\\.h[>"]`).test(source);

/** Which optional library objects a sketch needs, by object file name. Core objects are always kept. */
export function libraryObjects(source: string): Record<string, boolean> {
  const oled = included(source, "Adafruit_SSD1306|Adafruit_GFX");
  const bmp = included(source, "Adafruit_BMP085");
  const busIO = oled || bmp || included(source, "Adafruit_I2CDevice|Adafruit_SPIDevice|Adafruit_BusIO_Register");
  const wire = busIO || included(source, "Wire|VL53L0X");
  const firmata = included(source, "Firmata");
  return {
    "lib_Wire.o": wire,
    "lib_twi.o": wire,
    "lib_SPI.o": busIO || included(source, "SPI"),
    "lib_I2CDevice.o": busIO,
    "lib_SPIDevice.o": busIO,
    "lib_BusIO_Register.o": busIO,
    "lib_BMP085.o": bmp,
    "lib_DHT.o": included(source, "DHT|DHT_U"),
    "lib_Servo.o": included(source, "Servo"),
    "lib_Firmata.o": firmata,
    "lib_FirmataMarshaller.o": firmata,
    "lib_FirmataParser.o": firmata,
  };
}

type Manifest = { objectGroups: { base: string[] } & Record<string, string[]> } & Record<string, unknown>;

/** The toolchain manifest with unused library objects left out of the always-linked group. */
export function tailorManifest<T extends Manifest>(manifest: T, source: string): T {
  const keep = libraryObjects(source);
  const base = manifest.objectGroups.base.filter((path) => keep[path.split("/").pop() ?? ""] ?? true);
  return { ...manifest, objectGroups: { ...manifest.objectGroups, base } };
}
