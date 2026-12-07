// Coding exercises with hidden tests, the way real CI checks code. JavaScript runs in a sandboxed
// Web Worker in the browser (a real JS engine, with a time limit); Python runs in Pyodide, which is
// CPython compiled to WebAssembly. The same test cases are used for both languages.

export type Lang = "js" | "py";
export type TestCase = { name: string; call: string; expect: unknown; hidden?: boolean; tolerance?: number };
export type Exercise = {
  id: string; title: string; level: "Beginner" | "Intermediate" | "Advanced"; kind: "write" | "debug";
  brief: string; fn: string;
  starter: Record<Lang, string>;
  solution: Record<Lang, string>;
  tests: TestCase[];
  why: string;
};

export const EXERCISES: Exercise[] = [
  {
    id: "fahrenheit", title: "Convert a sensor reading", level: "Beginner", kind: "write", fn: "toFahrenheit",
    brief: "A temperature sensor reports °C. Write toFahrenheit(c) that returns °F (F = C × 9/5 + 32).",
    starter: { js: "function toFahrenheit(c) {\n  // your code here\n}\n", py: "def toFahrenheit(c):\n    # your code here\n    pass\n" },
    solution: { js: "function toFahrenheit(c) {\n  return c * 9 / 5 + 32;\n}\n", py: "def toFahrenheit(c):\n    return c * 9 / 5 + 32\n" },
    tests: [{ name: "freezing", call: "toFahrenheit(0)", expect: 32 }, { name: "boiling", call: "toFahrenheit(100)", expect: 212 }, { name: "room", call: "toFahrenheit(25)", expect: 77 }, { name: "negative", call: "toFahrenheit(-40)", expect: -40, hidden: true }],
    why: "Unit conversion is the first thing firmware and dashboards do with raw sensor data.",
  },
  {
    id: "average", title: "Average readings safely", level: "Beginner", kind: "write", fn: "average",
    brief: "Write average(values) returning the mean of a list of numbers. An empty list must return null (not crash, not NaN).",
    starter: { js: "function average(values) {\n  \n}\n", py: "def average(values):\n    pass\n" },
    solution: { js: "function average(values) {\n  if (values.length === 0) return null;\n  return values.reduce((a, b) => a + b, 0) / values.length;\n}\n", py: "def average(values):\n    if len(values) == 0:\n        return None\n    return sum(values) / len(values)\n" },
    tests: [{ name: "simple", call: "average([1, 2, 3])", expect: 2 }, { name: "decimals", call: "average([20.5, 21.5])", expect: 21 }, { name: "empty list", call: "average([])", expect: null, hidden: true }],
    why: "Real data arrives empty, late or broken. Handling the empty case is what separates working code from code that crashes in the field.",
  },
  {
    id: "moving", title: "Smooth a noisy sensor", level: "Intermediate", kind: "write", fn: "movingAverage",
    brief: "Write movingAverage(values, n): for each position i ≥ n−1, the mean of the n values ending at i. Return the list of averages.",
    starter: { js: "function movingAverage(values, n) {\n  const out = [];\n  \n  return out;\n}\n", py: "def movingAverage(values, n):\n    out = []\n    \n    return out\n" },
    solution: { js: "function movingAverage(values, n) {\n  const out = [];\n  for (let i = n - 1; i < values.length; i++) {\n    let s = 0;\n    for (let k = i - n + 1; k <= i; k++) s += values[k];\n    out.push(s / n);\n  }\n  return out;\n}\n", py: "def movingAverage(values, n):\n    out = []\n    for i in range(n - 1, len(values)):\n        out.append(sum(values[i - n + 1:i + 1]) / n)\n    return out\n" },
    tests: [{ name: "window of 3", call: "movingAverage([1, 2, 3, 4, 5], 3)", expect: [2, 3, 4] }, { name: "window of 1 is the data", call: "movingAverage([5, 7], 1)", expect: [5, 7] }, { name: "spike is softened", call: "movingAverage([10, 10, 40, 10, 10], 5)", expect: [16], hidden: true }, { name: "too few values", call: "movingAverage([1, 2], 3)", expect: [], hidden: true }],
    why: "A moving average is the simplest low-pass filter, used on current sensors, ultrasonic distance and anything noisy.",
  },
  {
    id: "parse", title: "Parse a serial line", level: "Intermediate", kind: "write", fn: "parseReading",
    brief: "A board prints lines like \"temp:23.5,hum:61\". Write parseReading(line) returning an object/dict of numbers, e.g. {temp: 23.5, hum: 61}. Return null for a line with no valid pairs.",
    starter: { js: "function parseReading(line) {\n  \n}\n", py: "def parseReading(line):\n    pass\n" },
    solution: { js: "function parseReading(line) {\n  const out = {};\n  for (const part of line.split(',')) {\n    const [k, v] = part.split(':');\n    if (k && v !== undefined && v.trim() !== '' && !isNaN(Number(v))) out[k.trim()] = Number(v);\n  }\n  return Object.keys(out).length ? out : null;\n}\n", py: "def parseReading(line):\n    out = {}\n    for part in line.split(','):\n        if ':' not in part:\n            continue\n        k, v = part.split(':', 1)\n        try:\n            out[k.strip()] = float(v) if '.' in v else int(v)\n        except ValueError:\n            pass\n    return out or None\n" },
    tests: [{ name: "two values", call: "parseReading('temp:23.5,hum:61')", expect: { temp: 23.5, hum: 61 } }, { name: "spaces", call: "parseReading('temp: 20 , hum: 55')", expect: { temp: 20, hum: 55 } }, { name: "garbage", call: "parseReading('Booting...')", expect: null, hidden: true }, { name: "skips bad pair", call: "parseReading('temp:abc,hum:50')", expect: { hum: 50 }, hidden: true }],
    why: "This is exactly what the Live hardware monitor and the Serial Plotter do with your Arduino's Serial.print output.",
  },
  {
    id: "ipv4", title: "Validate an IPv4 address", level: "Intermediate", kind: "write", fn: "isValidIPv4",
    brief: "Write isValidIPv4(text): true for four numbers 0–255 separated by dots, with no leading zeros (\"010\" is invalid) and nothing else.",
    starter: { js: "function isValidIPv4(text) {\n  \n}\n", py: "def isValidIPv4(text):\n    pass\n" },
    solution: { js: "function isValidIPv4(text) {\n  const parts = text.split('.');\n  return parts.length === 4 && parts.every((p) => /^(0|[1-9]\\d{0,2})$/.test(p) && Number(p) <= 255);\n}\n", py: "import re\n\ndef isValidIPv4(text):\n    parts = text.split('.')\n    return len(parts) == 4 and all(re.fullmatch(r'0|[1-9]\\d{0,2}', p) and int(p) <= 255 for p in parts)\n" },
    tests: [{ name: "valid", call: "isValidIPv4('192.168.1.10')", expect: true }, { name: "too big", call: "isValidIPv4('256.1.1.1')", expect: false }, { name: "too short", call: "isValidIPv4('10.0.1')", expect: false }, { name: "leading zero", call: "isValidIPv4('10.01.1.1')", expect: false, hidden: true }, { name: "letters", call: "isValidIPv4('a.b.c.d')", expect: false, hidden: true }, { name: "zeros ok", call: "isValidIPv4('0.0.0.0')", expect: true, hidden: true }],
    why: "Input validation stops bad configuration reaching devices, the same checks the Network lab does on your settings.",
  },
  {
    id: "battery", title: "Debug: battery life is wrong", level: "Intermediate", kind: "debug", fn: "batteryDays",
    brief: "batteryDays(capacityMah, averageMa) should return how many DAYS a battery lasts. Users say a 3000 mAh battery at 5 mA shows 600 days instead of 25. Find and fix the bug.",
    starter: { js: "function batteryDays(capacityMah, averageMa) {\n  const hours = capacityMah / averageMa;\n  return hours;\n}\n", py: "def batteryDays(capacityMah, averageMa):\n    hours = capacityMah / averageMa\n    return hours\n" },
    solution: { js: "function batteryDays(capacityMah, averageMa) {\n  const hours = capacityMah / averageMa;\n  return hours / 24;\n}\n", py: "def batteryDays(capacityMah, averageMa):\n    hours = capacityMah / averageMa\n    return hours / 24\n" },
    tests: [{ name: "3000 mAh at 5 mA", call: "batteryDays(3000, 5)", expect: 25 }, { name: "2400 mAh at 1 mA", call: "batteryDays(2400, 1)", expect: 100, hidden: true }],
    why: "Unit mistakes (hours vs days, mA vs A) are among the most common real bugs. Tests with known answers catch them.",
  },
  {
    id: "topic", title: "Match MQTT topics", level: "Advanced", kind: "write", fn: "topicMatches",
    brief: "Write topicMatches(filter, topic) using MQTT rules: levels split by '/', '+' matches exactly one level, '#' (only as the last level) matches the rest including the parent level.",
    starter: { js: "function topicMatches(filter, topic) {\n  \n}\n", py: "def topicMatches(filter, topic):\n    pass\n" },
    solution: { js: "function topicMatches(filter, topic) {\n  const f = filter.split('/'), t = topic.split('/');\n  for (let i = 0; i < f.length; i++) {\n    if (f[i] === '#') return true;\n    if (i >= t.length) return false;\n    if (f[i] !== '+' && f[i] !== t[i]) return false;\n  }\n  return f.length === t.length;\n}\n", py: "def topicMatches(filter, topic):\n    f, t = filter.split('/'), topic.split('/')\n    for i, level in enumerate(f):\n        if level == '#':\n            return True\n        if i >= len(t):\n            return False\n        if level != '+' and level != t[i]:\n            return False\n    return len(f) == len(t)\n" },
    tests: [{ name: "exact", call: "topicMatches('farm/soil1/moisture', 'farm/soil1/moisture')", expect: true }, { name: "plus", call: "topicMatches('farm/+/moisture', 'farm/soil2/moisture')", expect: true }, { name: "hash", call: "topicMatches('farm/#', 'farm/tank1/level')", expect: true }, { name: "plus is one level", call: "topicMatches('farm/+', 'farm/soil1/moisture')", expect: false, hidden: true }, { name: "hash matches parent", call: "topicMatches('farm/#', 'farm')", expect: true, hidden: true }, { name: "different", call: "topicMatches('farm/a', 'farm/b')", expect: false, hidden: true }],
    why: "Every MQTT broker runs this exact algorithm on every message. Here you write it yourself.",
  },
];

/** Deep equality with an optional numeric tolerance, as test frameworks do. */
export function deepEqual(a: unknown, b: unknown, tol = 1e-9): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tol;
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object), kb = Object.keys(b as object);
  return ka.length === kb.length && ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], tol));
}

export type TestResult = { name: string; pass: boolean; got: string; expected: string; hidden: boolean; error?: string };

/**
 * Run JavaScript tests in-process. In the browser this runs inside a Web Worker (see
 * WORKER_SOURCE); in unit tests it runs directly. Each test calls the learner's function.
 */
export function runJsTests(code: string, tests: TestCase[]): { results: TestResult[]; logs: string[] } {
  const logs: string[] = [];
  const show = (x: unknown) => (typeof x === "string" ? x : x === undefined ? "undefined" : typeof x === "function" ? "[Function]" : JSON.stringify(x));
  const consoleShim = { log: (...a: unknown[]) => logs.push(a.map(show).join(" ")) };
  const results = tests.map((t) => {
    try {
      const value = new Function("console", `${code}\n;return (${t.call});`)(consoleShim);
      return { name: t.name, pass: deepEqual(value, t.expect, t.tolerance), got: JSON.stringify(value) ?? "undefined", expected: JSON.stringify(t.expect), hidden: !!t.hidden };
    } catch (e) {
      return { name: t.name, pass: false, got: "error", expected: JSON.stringify(t.expect), hidden: !!t.hidden, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) };
    }
  });
  return { results, logs };
}

/**
 * Source for the browser worker: same logic as runJsTests, isolated from the page. Written as a
 * plain string (not Function.toString) so production minification cannot rename anything in it.
 */
export const WORKER_SOURCE = `
function deepEqual(a, b, tol) {
  if (tol === undefined) tol = 1e-9;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= tol;
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  var ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(function (k) { return deepEqual(a[k], b[k], tol); });
}
self.onmessage = (event) => {
  const { code, tests } = event.data;
  const logs = [];
  const show = (x) => (typeof x === "string" ? x : x === undefined ? "undefined" : typeof x === "function" ? "[Function]" : JSON.stringify(x));
  const consoleShim = { log: (...a) => logs.push(a.map(show).join(" ")) };
  const results = tests.map((t) => {
    try {
      const value = new Function("console", code + "\\n;return (" + t.call + ");")(consoleShim);
      return { name: t.name, pass: deepEqual(value, t.expect, t.tolerance), got: JSON.stringify(value) ?? "undefined", expected: JSON.stringify(t.expect), hidden: !!t.hidden };
    } catch (e) {
      return { name: t.name, pass: false, got: "error", expected: JSON.stringify(t.expect), hidden: !!t.hidden, error: e && e.name ? e.name + ": " + e.message : String(e) };
    }
  });
  self.postMessage({ results, logs });
};`;

/** Python test harness run in Pyodide: calls each test and returns JSON results. */
export function pythonHarness(code: string, tests: TestCase[]) {
  const cases = JSON.stringify(tests.map((t) => ({ name: t.name, call: t.call.replace(/\btrue\b/g, "True").replace(/\bfalse\b/g, "False").replace(/\bnull\b/g, "None"), expect: t.expect, hidden: !!t.hidden })));
  return `${code}

import json, io, contextlib
_cases = json.loads(${JSON.stringify(cases)})
_out = []
_buf = io.StringIO()
def _eq(a, b):
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
        return abs(a - b) <= 1e-9
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(_eq(x, y) for x, y in zip(a, b))
    if isinstance(a, dict) and isinstance(b, dict):
        return a.keys() == b.keys() and all(_eq(a[k], b[k]) for k in a)
    return a == b
for _c in _cases:
    try:
        with contextlib.redirect_stdout(_buf):
            _v = eval(_c["call"])
        _out.append({"name": _c["name"], "pass": bool(_eq(_v, _c["expect"])), "got": json.dumps(_v), "expected": json.dumps(_c["expect"]), "hidden": _c["hidden"]})
    except Exception as _e:
        _out.append({"name": _c["name"], "pass": False, "got": "error", "expected": json.dumps(_c["expect"]), "hidden": _c["hidden"], "error": type(_e).__name__ + ": " + str(_e)})
json.dumps({"results": _out, "logs": _buf.getvalue().splitlines()})
`;
}
