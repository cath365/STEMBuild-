// The Developer Studio exercise bank. Every exercise is checked by tests that really run:
// JavaScript and TypeScript in a sandboxed Web Worker, Python in Pyodide (CPython on WebAssembly),
// C++ compiled by avr-gcc and run on the emulated ATmega328P. The same test cases serve all of them.

import { EXERCISES as LAB_EXERCISES, type Exercise as LabExercise, type TestCase } from "@/lib/equipment/coding";

export type DevLang = "js" | "ts" | "py" | "cpp";
export const LANG_NAMES: Record<DevLang, string> = { js: "JavaScript", ts: "TypeScript", py: "Python", cpp: "C++" };
export const LANG_EXT: Record<DevLang, string> = { js: "js", ts: "ts", py: "py", cpp: "cpp" };
export type Topic = "Basics" | "Strings" | "Lists" | "Algorithms" | "Data" | "IoT" | "Security" | "Debugging" | "Games";

export type DevExercise = {
  id: string; title: string; level: "Beginner" | "Intermediate" | "Advanced"; kind: "write" | "debug"; topic: Topic;
  brief: string; fn: string; why: string;
  starter: Partial<Record<DevLang, string>>;
  solution: Partial<Record<DevLang, string>>;
  tests: TestCase[];
};

const TOPIC_OF: Record<string, Topic> = { fahrenheit: "Basics", average: "Lists", moving: "IoT", parse: "Strings", ipv4: "Security", battery: "Debugging", topic: "IoT" };
const fromLab = (e: LabExercise): DevExercise => ({ ...e, topic: TOPIC_OF[e.id] ?? "Basics", starter: { ...e.starter }, solution: { ...e.solution } });

const NEW: DevExercise[] = [
  {
    id: "fizzbuzz", title: "FizzBuzz", level: "Beginner", kind: "write", topic: "Basics", fn: "fizzbuzz",
    brief: "Write fizzbuzz(n) returning a string: \"Fizz\" if n is divisible by 3, \"Buzz\" if by 5, \"FizzBuzz\" if by both, otherwise the number as text.",
    starter: { js: "function fizzbuzz(n) {\n  \n}\n", py: "def fizzbuzz(n):\n    pass\n", ts: "function fizzbuzz(n: number): string {\n  return \"\";\n}\n", cpp: "String fizzbuzz(int n) {\n  return \"\";\n}\n" },
    solution: { js: "function fizzbuzz(n) {\n  if (n % 15 === 0) return 'FizzBuzz';\n  if (n % 3 === 0) return 'Fizz';\n  if (n % 5 === 0) return 'Buzz';\n  return String(n);\n}\n", py: "def fizzbuzz(n):\n    if n % 15 == 0: return 'FizzBuzz'\n    if n % 3 == 0: return 'Fizz'\n    if n % 5 == 0: return 'Buzz'\n    return str(n)\n", ts: "function fizzbuzz(n: number): string {\n  if (n % 15 === 0) return 'FizzBuzz';\n  if (n % 3 === 0) return 'Fizz';\n  if (n % 5 === 0) return 'Buzz';\n  return String(n);\n}\n", cpp: "String fizzbuzz(int n) {\n  if (n % 15 == 0) return \"FizzBuzz\";\n  if (n % 3 == 0) return \"Fizz\";\n  if (n % 5 == 0) return \"Buzz\";\n  return String(n);\n}\n" },
    tests: [{ name: "3", call: "fizzbuzz(3)", expect: "Fizz" }, { name: "10", call: "fizzbuzz(10)", expect: "Buzz" }, { name: "15", call: "fizzbuzz(15)", expect: "FizzBuzz" }, { name: "7", call: "fizzbuzz(7)", expect: "7" }, { name: "30", call: "fizzbuzz(30)", expect: "FizzBuzz", hidden: true }, { name: "1", call: "fizzbuzz(1)", expect: "1", hidden: true }],
    why: "A classic interview warm-up: conditions in the right order. Checking 15 first is the whole trick.",
  },
  {
    id: "largest", title: "Find the largest reading", level: "Beginner", kind: "write", topic: "Lists", fn: "largest",
    brief: "Write largest(values) returning the biggest number in the list without using a built-in max function. Return null for an empty list.",
    starter: { js: "function largest(values) {\n  \n}\n", py: "def largest(values):\n    pass\n", ts: "function largest(values: number[]): number | null {\n  return null;\n}\n" },
    solution: { js: "function largest(values) {\n  if (!values.length) return null;\n  let best = values[0];\n  for (const v of values) if (v > best) best = v;\n  return best;\n}\n", py: "def largest(values):\n    if not values: return None\n    best = values[0]\n    for v in values:\n        if v > best: best = v\n    return best\n", ts: "function largest(values: number[]): number | null {\n  if (!values.length) return null;\n  let best = values[0];\n  for (const v of values) if (v > best) best = v;\n  return best;\n}\n" },
    tests: [{ name: "simple", call: "largest([3, 9, 2])", expect: 9 }, { name: "negatives", call: "largest([-5, -2, -9])", expect: -2 }, { name: "empty", call: "largest([])", expect: null, hidden: true }, { name: "one value", call: "largest([4])", expect: 4, hidden: true }],
    why: "Starting from the first value (not 0) is what makes it work for negative temperatures.",
  },
  {
    id: "palindrome", title: "Palindrome checker", level: "Beginner", kind: "write", topic: "Strings", fn: "isPalindrome",
    brief: "Write isPalindrome(text): true if the text reads the same backwards, ignoring case, spaces and punctuation (\"Never odd or even\" is true).",
    starter: { js: "function isPalindrome(text) {\n  \n}\n", py: "def isPalindrome(text):\n    pass\n", ts: "function isPalindrome(text: string): boolean {\n  return false;\n}\n" },
    solution: { js: "function isPalindrome(text) {\n  const s = text.toLowerCase().replace(/[^a-z0-9]/g, '');\n  return s === [...s].reverse().join('');\n}\n", py: "def isPalindrome(text):\n    s = ''.join(c for c in text.lower() if c.isalnum())\n    return s == s[::-1]\n", ts: "function isPalindrome(text: string): boolean {\n  const s = text.toLowerCase().replace(/[^a-z0-9]/g, '');\n  return s === [...s].reverse().join('');\n}\n" },
    tests: [{ name: "racecar", call: "isPalindrome('racecar')", expect: true }, { name: "sentence", call: "isPalindrome('Never odd or even')", expect: true }, { name: "not one", call: "isPalindrome('hello')", expect: false }, { name: "punctuation", call: "isPalindrome('A man, a plan, a canal: Panama!')", expect: true, hidden: true }, { name: "empty", call: "isPalindrome('')", expect: true, hidden: true }],
    why: "Cleaning text before comparing it is the same step search engines and form validators take.",
  },
  {
    id: "wordcount", title: "Count words", level: "Beginner", kind: "write", topic: "Strings", fn: "wordCounts",
    brief: "Write wordCounts(text) returning an object/dict of how many times each lower-case word appears. Words are separated by spaces; ignore extra spaces.",
    starter: { js: "function wordCounts(text) {\n  const counts = {};\n  \n  return counts;\n}\n", py: "def wordCounts(text):\n    counts = {}\n    \n    return counts\n", ts: "function wordCounts(text: string): Record<string, number> {\n  const counts: Record<string, number> = {};\n  \n  return counts;\n}\n" },
    solution: { js: "function wordCounts(text) {\n  const counts = {};\n  for (const w of text.toLowerCase().split(' ')) if (w) counts[w] = (counts[w] || 0) + 1;\n  return counts;\n}\n", py: "def wordCounts(text):\n    counts = {}\n    for w in text.lower().split():\n        counts[w] = counts.get(w, 0) + 1\n    return counts\n", ts: "function wordCounts(text: string): Record<string, number> {\n  const counts: Record<string, number> = {};\n  for (const w of text.toLowerCase().split(' ')) if (w) counts[w] = (counts[w] || 0) + 1;\n  return counts;\n}\n" },
    tests: [{ name: "simple", call: "wordCounts('the cat the dog')", expect: { the: 2, cat: 1, dog: 1 } }, { name: "case", call: "wordCounts('Go go GO')", expect: { go: 3 } }, { name: "extra spaces", call: "wordCounts('  a  b ')", expect: { a: 1, b: 1 }, hidden: true }, { name: "empty", call: "wordCounts('')", expect: {}, hidden: true }],
    why: "Counting with a dictionary (hash map) is the most used data-processing pattern there is.",
  },
  {
    id: "binsearch", title: "Binary search", level: "Intermediate", kind: "write", topic: "Algorithms", fn: "binarySearch",
    brief: "Write binarySearch(sorted, target) returning the index of target in the sorted list, or -1. It must halve the search range each step (O(log n)).",
    starter: { js: "function binarySearch(sorted, target) {\n  let lo = 0, hi = sorted.length - 1;\n  \n  return -1;\n}\n", py: "def binarySearch(sorted, target):\n    lo, hi = 0, len(sorted) - 1\n    \n    return -1\n", ts: "function binarySearch(sorted: number[], target: number): number {\n  let lo = 0, hi = sorted.length - 1;\n  \n  return -1;\n}\n" },
    solution: { js: "function binarySearch(sorted, target) {\n  let lo = 0, hi = sorted.length - 1;\n  while (lo <= hi) {\n    const mid = (lo + hi) >> 1;\n    if (sorted[mid] === target) return mid;\n    if (sorted[mid] < target) lo = mid + 1; else hi = mid - 1;\n  }\n  return -1;\n}\n", py: "def binarySearch(sorted, target):\n    lo, hi = 0, len(sorted) - 1\n    while lo <= hi:\n        mid = (lo + hi) // 2\n        if sorted[mid] == target: return mid\n        if sorted[mid] < target: lo = mid + 1\n        else: hi = mid - 1\n    return -1\n", ts: "function binarySearch(sorted: number[], target: number): number {\n  let lo = 0, hi = sorted.length - 1;\n  while (lo <= hi) {\n    const mid = (lo + hi) >> 1;\n    if (sorted[mid] === target) return mid;\n    if (sorted[mid] < target) lo = mid + 1; else hi = mid - 1;\n  }\n  return -1;\n}\n" },
    tests: [{ name: "middle", call: "binarySearch([1, 3, 5, 7, 9], 5)", expect: 2 }, { name: "first", call: "binarySearch([1, 3, 5, 7, 9], 1)", expect: 0 }, { name: "missing", call: "binarySearch([1, 3, 5, 7, 9], 4)", expect: -1 }, { name: "last", call: "binarySearch([2, 4, 6, 8], 8)", expect: 3, hidden: true }, { name: "empty", call: "binarySearch([], 3)", expect: -1, hidden: true }],
    why: "Searching a million sorted items takes 20 steps instead of a million. Databases index on this idea.",
  },
  {
    id: "sort", title: "Sort without .sort()", level: "Intermediate", kind: "write", topic: "Algorithms", fn: "sortNumbers",
    brief: "Write sortNumbers(values) returning a new list sorted smallest first, using your own algorithm (insertion sort is a good start). Do not change the original list.",
    starter: { js: "function sortNumbers(values) {\n  const out = [...values];\n  \n  return out;\n}\n", py: "def sortNumbers(values):\n    out = list(values)\n    \n    return out\n", ts: "function sortNumbers(values: number[]): number[] {\n  const out = [...values];\n  \n  return out;\n}\n" },
    solution: { js: "function sortNumbers(values) {\n  const out = [...values];\n  for (let i = 1; i < out.length; i++) {\n    const v = out[i];\n    let j = i - 1;\n    while (j >= 0 && out[j] > v) { out[j + 1] = out[j]; j--; }\n    out[j + 1] = v;\n  }\n  return out;\n}\n", py: "def sortNumbers(values):\n    out = list(values)\n    for i in range(1, len(out)):\n        v = out[i]\n        j = i - 1\n        while j >= 0 and out[j] > v:\n            out[j + 1] = out[j]\n            j -= 1\n        out[j + 1] = v\n    return out\n", ts: "function sortNumbers(values: number[]): number[] {\n  const out = [...values];\n  for (let i = 1; i < out.length; i++) {\n    const v = out[i];\n    let j = i - 1;\n    while (j >= 0 && out[j] > v) { out[j + 1] = out[j]; j--; }\n    out[j + 1] = v;\n  }\n  return out;\n}\n" },
    tests: [{ name: "small", call: "sortNumbers([3, 1, 2])", expect: [1, 2, 3] }, { name: "negatives", call: "sortNumbers([0, -4, 9, -1])", expect: [-4, -1, 0, 9] }, { name: "numbers not text", call: "sortNumbers([10, 9, 100])", expect: [9, 10, 100], hidden: true }, { name: "duplicates", call: "sortNumbers([2, 2, 1])", expect: [1, 2, 2], hidden: true }],
    why: "JavaScript's default .sort() sorts 10 before 9 because it compares text, a real bug the hidden test catches.",
  },
  {
    id: "brackets", title: "Balanced brackets", level: "Intermediate", kind: "write", topic: "Algorithms", fn: "balanced",
    brief: "Write balanced(code): true if every (, [ and { is closed by the matching bracket in the right order. Other characters are ignored. Use a stack.",
    starter: { js: "function balanced(code) {\n  const stack = [];\n  \n}\n", py: "def balanced(code):\n    stack = []\n    \n", ts: "function balanced(code: string): boolean {\n  const stack: string[] = [];\n  return false;\n}\n" },
    solution: { js: "function balanced(code) {\n  const stack = [], pair = { ')': '(', ']': '[', '}': '{' };\n  for (const c of code) {\n    if ('([{'.includes(c)) stack.push(c);\n    else if (c in pair && stack.pop() !== pair[c]) return false;\n  }\n  return stack.length === 0;\n}\n", py: "def balanced(code):\n    stack, pair = [], {')': '(', ']': '[', '}': '{'}\n    for c in code:\n        if c in '([{': stack.append(c)\n        elif c in pair:\n            if not stack or stack.pop() != pair[c]: return False\n    return not stack\n", ts: "function balanced(code: string): boolean {\n  const stack: string[] = [], pair: Record<string, string> = { ')': '(', ']': '[', '}': '{' };\n  for (const c of code) {\n    if ('([{'.includes(c)) stack.push(c);\n    else if (c in pair && stack.pop() !== pair[c]) return false;\n  }\n  return stack.length === 0;\n}\n" },
    tests: [{ name: "simple", call: "balanced('(a[b]{c})')", expect: true }, { name: "wrong order", call: "balanced('([)]')", expect: false }, { name: "unclosed", call: "balanced('{{')", expect: false }, { name: "extra close", call: "balanced('())')", expect: false, hidden: true }, { name: "code", call: "balanced('if (x) { y[0] = f(1); }')", expect: true, hidden: true }],
    why: "Every compiler and code editor does this to highlight your missing bracket.",
  },
  {
    id: "csv", title: "Read a CSV log", level: "Intermediate", kind: "write", topic: "Data", fn: "csvColumn",
    brief: "A data logger saves CSV text: a header line, then rows. Write csvColumn(csv, name) returning that column's values as numbers. Skip blank lines; return [] if the column does not exist.",
    starter: { js: "function csvColumn(csv, name) {\n  \n}\n", py: "def csvColumn(csv, name):\n    pass\n", ts: "function csvColumn(csv: string, name: string): number[] {\n  return [];\n}\n" },
    solution: { js: "function csvColumn(csv, name) {\n  const rows = csv.split('\\n').filter((l) => l.trim());\n  const col = rows[0].split(',').map((h) => h.trim()).indexOf(name);\n  if (col < 0) return [];\n  return rows.slice(1).map((r) => Number(r.split(',')[col]));\n}\n", py: "def csvColumn(csv, name):\n    rows = [l for l in csv.split('\\n') if l.strip()]\n    head = [h.strip() for h in rows[0].split(',')]\n    if name not in head: return []\n    col = head.index(name)\n    return [float(r.split(',')[col]) for r in rows[1:]]\n", ts: "function csvColumn(csv: string, name: string): number[] {\n  const rows = csv.split('\\n').filter((l) => l.trim());\n  const col = rows[0].split(',').map((h) => h.trim()).indexOf(name);\n  if (col < 0) return [];\n  return rows.slice(1).map((r) => Number(r.split(',')[col]));\n}\n" },
    tests: [{ name: "temp column", call: "csvColumn('time,temp\\n1,20.5\\n2,21', 'temp')", expect: [20.5, 21] }, { name: "missing column", call: "csvColumn('time,temp\\n1,20', 'hum')", expect: [] }, { name: "blank lines", call: "csvColumn('a,b\\n\\n1,2\\n\\n3,4\\n', 'b')", expect: [2, 4], hidden: true }],
    why: "CSV is how loggers, spreadsheets and data scientists swap data. Blank trailing lines break naive code.",
  },
  {
    id: "stats", title: "Statistics for an experiment", level: "Intermediate", kind: "write", topic: "Data", fn: "stats",
    brief: "Write stats(values) returning {min, max, mean, median} for a non-empty list. The median of an even-sized list is the mean of the two middle values (sort a copy first).",
    starter: { js: "function stats(values) {\n  \n}\n", py: "def stats(values):\n    pass\n", ts: "function stats(values: number[]): { min: number; max: number; mean: number; median: number } {\n  throw new Error('todo');\n}\n" },
    solution: { js: "function stats(values) {\n  const s = [...values].sort((a, b) => a - b), n = s.length;\n  const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;\n  return { min: s[0], max: s[n - 1], mean: s.reduce((a, b) => a + b, 0) / n, median };\n}\n", py: "def stats(values):\n    s = sorted(values)\n    n = len(s)\n    median = s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2\n    return {'min': s[0], 'max': s[-1], 'mean': sum(s) / n, 'median': median}\n", ts: "function stats(values: number[]) {\n  const s = [...values].sort((a, b) => a - b), n = s.length;\n  const median = n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;\n  return { min: s[0], max: s[n - 1], mean: s.reduce((a, b) => a + b, 0) / n, median };\n}\n" },
    tests: [{ name: "odd", call: "stats([3, 1, 2])", expect: { min: 1, max: 3, mean: 2, median: 2 } }, { name: "even", call: "stats([4, 1, 3, 2])", expect: { min: 1, max: 4, mean: 2.5, median: 2.5 } }, { name: "one", call: "stats([7])", expect: { min: 7, max: 7, mean: 7, median: 7 }, hidden: true }],
    why: "Mean and median together tell you whether a few outliers are skewing your sensor data.",
  },
  {
    id: "regression", title: "Fit a straight line (machine learning 101)", level: "Advanced", kind: "write", topic: "Data", fn: "fitLine",
    brief: "Write fitLine(xs, ys) returning {slope, intercept} of the least-squares line y = slope·x + intercept. slope = Σ(x−x̄)(y−ȳ) / Σ(x−x̄)².",
    starter: { js: "function fitLine(xs, ys) {\n  \n}\n", py: "def fitLine(xs, ys):\n    pass\n", ts: "function fitLine(xs: number[], ys: number[]): { slope: number; intercept: number } {\n  throw new Error('todo');\n}\n" },
    solution: { js: "function fitLine(xs, ys) {\n  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;\n  let num = 0, den = 0;\n  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }\n  const slope = num / den;\n  return { slope, intercept: my - slope * mx };\n}\n", py: "def fitLine(xs, ys):\n    n = len(xs)\n    mx, my = sum(xs) / n, sum(ys) / n\n    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))\n    den = sum((x - mx) ** 2 for x in xs)\n    slope = num / den\n    return {'slope': slope, 'intercept': my - slope * mx}\n", ts: "function fitLine(xs: number[], ys: number[]) {\n  const n = xs.length, mx = xs.reduce((a, b) => a + b) / n, my = ys.reduce((a, b) => a + b) / n;\n  let num = 0, den = 0;\n  for (let i = 0; i < n; i++) { num += (xs[i] - mx) * (ys[i] - my); den += (xs[i] - mx) ** 2; }\n  const slope = num / den;\n  return { slope, intercept: my - slope * mx };\n}\n" },
    tests: [{ name: "exact line", call: "fitLine([0, 1, 2], [1, 3, 5])", expect: { slope: 2, intercept: 1 } }, { name: "sensor calibration", call: "fitLine([0, 50, 100], [0.5, 25.5, 50.5])", expect: { slope: 0.5, intercept: 0.5 } }, { name: "noisy", call: "fitLine([1, 2, 3, 4], [2, 4, 5, 8])", expect: { slope: 1.9, intercept: 0 }, hidden: true, tolerance: 1e-9 }],
    why: "Linear regression is the first machine-learning model, and how sensors are calibrated against a reference.",
  },
  {
    id: "knn", title: "Classify with nearest neighbours (AI)", level: "Advanced", kind: "write", topic: "Data", fn: "classify",
    brief: "Write classify(examples, point, k): examples are [[x, y, label], …]. Return the most common label among the k examples closest to point [x, y] (straight-line distance).",
    starter: { js: "function classify(examples, point, k) {\n  \n}\n", py: "def classify(examples, point, k):\n    pass\n", ts: "function classify(examples: [number, number, string][], point: [number, number], k: number): string {\n  return '';\n}\n" },
    solution: { js: "function classify(examples, point, k) {\n  const near = [...examples].sort((a, b) => Math.hypot(a[0] - point[0], a[1] - point[1]) - Math.hypot(b[0] - point[0], b[1] - point[1])).slice(0, k);\n  const votes = {};\n  for (const e of near) votes[e[2]] = (votes[e[2]] || 0) + 1;\n  return Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];\n}\n", py: "import math\n\ndef classify(examples, point, k):\n    near = sorted(examples, key=lambda e: math.hypot(e[0] - point[0], e[1] - point[1]))[:k]\n    votes = {}\n    for e in near:\n        votes[e[2]] = votes.get(e[2], 0) + 1\n    return max(votes, key=votes.get)\n", ts: "function classify(examples: [number, number, string][], point: [number, number], k: number): string {\n  const d = (e: [number, number, string]) => Math.hypot(e[0] - point[0], e[1] - point[1]);\n  const near = [...examples].sort((a, b) => d(a) - d(b)).slice(0, k);\n  const votes: Record<string, number> = {};\n  for (const e of near) votes[e[2]] = (votes[e[2]] || 0) + 1;\n  return Object.keys(votes).sort((a, b) => votes[b] - votes[a])[0];\n}\n" },
    tests: [{ name: "near ripe", call: "classify([[1, 1, 'unripe'], [1, 2, 'unripe'], [8, 8, 'ripe'], [9, 8, 'ripe'], [8, 9, 'ripe']], [7, 7], 3)", expect: "ripe" }, { name: "near unripe", call: "classify([[1, 1, 'unripe'], [1, 2, 'unripe'], [2, 1, 'unripe'], [8, 8, 'ripe']], [2, 2], 3)", expect: "unripe" }, { name: "k = 1", call: "classify([[0, 0, 'a'], [10, 10, 'b']], [9, 9], 1)", expect: "b", hidden: true }],
    why: "k-nearest-neighbours is a real AI classifier with no magic: measure distance, take a vote.",
  },
  {
    id: "caesar", title: "Caesar cipher", level: "Beginner", kind: "write", topic: "Security", fn: "caesar",
    brief: "Write caesar(text, shift) shifting each letter by shift places (wrapping Z to A, keeping upper/lower case). Leave other characters unchanged. A negative shift decodes.",
    starter: { js: "function caesar(text, shift) {\n  \n}\n", py: "def caesar(text, shift):\n    pass\n", ts: "function caesar(text: string, shift: number): string {\n  return text;\n}\n" },
    solution: { js: "function caesar(text, shift) {\n  return text.replace(/[a-z]/gi, (c) => {\n    const base = c <= 'Z' ? 65 : 97;\n    return String.fromCharCode(((c.charCodeAt(0) - base + shift) % 26 + 26) % 26 + base);\n  });\n}\n", py: "def caesar(text, shift):\n    out = ''\n    for c in text:\n        if c.isalpha() and c.isascii():\n            base = 65 if c.isupper() else 97\n            out += chr((ord(c) - base + shift) % 26 + base)\n        else:\n            out += c\n    return out\n", ts: "function caesar(text: string, shift: number): string {\n  return text.replace(/[a-z]/gi, (c) => {\n    const base = c <= 'Z' ? 65 : 97;\n    return String.fromCharCode(((c.charCodeAt(0) - base + shift) % 26 + 26) % 26 + base);\n  });\n}\n" },
    tests: [{ name: "shift 3", call: "caesar('abc', 3)", expect: "def" }, { name: "wraps", call: "caesar('xyz', 3)", expect: "abc" }, { name: "case and spaces", call: "caesar('Hello, World', 1)", expect: "Ifmmp, Xpsme" }, { name: "decode", call: "caesar('def', -3)", expect: "abc", hidden: true }],
    why: "The oldest cipher, and why modern security never relies on secret methods: there are only 25 keys to try.",
  },
  {
    id: "password", title: "Password strength", level: "Intermediate", kind: "write", topic: "Security", fn: "passwordScore",
    brief: "Write passwordScore(pw) returning 0–5: one point each for length ≥ 8, length ≥ 12, a lower-case letter, an upper-case letter, and a digit or symbol. Any password in the list ['password', '12345678', 'qwerty123'] (any case) scores 0.",
    starter: { js: "function passwordScore(pw) {\n  \n}\n", py: "def passwordScore(pw):\n    pass\n", ts: "function passwordScore(pw: string): number {\n  return 0;\n}\n" },
    solution: { js: "function passwordScore(pw) {\n  if (['password', '12345678', 'qwerty123'].includes(pw.toLowerCase())) return 0;\n  return [pw.length >= 8, pw.length >= 12, /[a-z]/.test(pw), /[A-Z]/.test(pw), /[^a-zA-Z]/.test(pw)].filter(Boolean).length;\n}\n", py: "import re\n\ndef passwordScore(pw):\n    if pw.lower() in ['password', '12345678', 'qwerty123']: return 0\n    return sum([len(pw) >= 8, len(pw) >= 12, bool(re.search('[a-z]', pw)), bool(re.search('[A-Z]', pw)), bool(re.search('[^a-zA-Z]', pw))])\n", ts: "function passwordScore(pw: string): number {\n  if (['password', '12345678', 'qwerty123'].includes(pw.toLowerCase())) return 0;\n  return [pw.length >= 8, pw.length >= 12, /[a-z]/.test(pw), /[A-Z]/.test(pw), /[^a-zA-Z]/.test(pw)].filter(Boolean).length;\n}\n" },
    tests: [{ name: "short", call: "passwordScore('abc')", expect: 1 }, { name: "strong", call: "passwordScore('Tall-Mango-2026')", expect: 5 }, { name: "common", call: "passwordScore('Password')", expect: 0 }, { name: "medium", call: "passwordScore('sunshine99')", expect: 3, hidden: true }],
    why: "Length beats complexity, and blocking known leaked passwords matters more than any rule.",
  },
  {
    id: "debug-loop", title: "Debug: the total is too small", level: "Beginner", kind: "debug", topic: "Debugging", fn: "total",
    brief: "total(values) should add up every number in the list. A user says total([5, 5, 5]) returns 10. Find the off-by-one bug.",
    starter: { js: "function total(values) {\n  let sum = 0;\n  for (let i = 1; i < values.length; i++) {\n    sum += values[i];\n  }\n  return sum;\n}\n", py: "def total(values):\n    sum = 0\n    for i in range(1, len(values)):\n        sum += values[i]\n    return sum\n", ts: "function total(values: number[]): number {\n  let sum = 0;\n  for (let i = 1; i < values.length; i++) {\n    sum += values[i];\n  }\n  return sum;\n}\n", cpp: "long total(const int *values, int n) {\n  long sum = 0;\n  for (int i = 1; i < n; i++) {\n    sum += values[i];\n  }\n  return sum;\n}\n" },
    solution: { js: "function total(values) {\n  let sum = 0;\n  for (let i = 0; i < values.length; i++) sum += values[i];\n  return sum;\n}\n", py: "def total(values):\n    sum = 0\n    for i in range(0, len(values)):\n        sum += values[i]\n    return sum\n", ts: "function total(values: number[]): number {\n  let sum = 0;\n  for (let i = 0; i < values.length; i++) sum += values[i];\n  return sum;\n}\n", cpp: "long total(const int *values, int n) {\n  long sum = 0;\n  for (int i = 0; i < n; i++) sum += values[i];\n  return sum;\n}\n" },
    tests: [{ name: "three fives", call: "total([5, 5, 5])", expect: 15 }, { name: "one value", call: "total([7])", expect: 7 }, { name: "empty", call: "total([])", expect: 0, hidden: true }],
    why: "Off-by-one errors (starting at 1, or <= instead of <) are the most common loop bug in every language.",
  },
  {
    id: "debug-compare", title: "Debug: the alarm never sounds", level: "Intermediate", kind: "debug", topic: "Debugging", fn: "alarm",
    brief: "alarm(tempC, limitC) should return \"ALARM\" when the temperature is at or above the limit, otherwise \"ok\". It returns \"ok\" at exactly the limit. Fix it.",
    starter: { js: "function alarm(tempC, limitC) {\n  if (tempC > limitC) return 'ALARM';\n  return 'ok';\n}\n", py: "def alarm(tempC, limitC):\n    if tempC > limitC:\n        return 'ALARM'\n    return 'ok'\n", ts: "function alarm(tempC: number, limitC: number): string {\n  if (tempC > limitC) return 'ALARM';\n  return 'ok';\n}\n", cpp: "String alarm(float tempC, float limitC) {\n  if (tempC > limitC) return \"ALARM\";\n  return \"ok\";\n}\n" },
    solution: { js: "function alarm(tempC, limitC) {\n  if (tempC >= limitC) return 'ALARM';\n  return 'ok';\n}\n", py: "def alarm(tempC, limitC):\n    if tempC >= limitC:\n        return 'ALARM'\n    return 'ok'\n", ts: "function alarm(tempC: number, limitC: number): string {\n  if (tempC >= limitC) return 'ALARM';\n  return 'ok';\n}\n", cpp: "String alarm(float tempC, float limitC) {\n  if (tempC >= limitC) return \"ALARM\";\n  return \"ok\";\n}\n" },
    tests: [{ name: "hot", call: "alarm(80, 60)", expect: "ALARM" }, { name: "cool", call: "alarm(20, 60)", expect: "ok" }, { name: "exactly at limit", call: "alarm(60, 60)", expect: "ALARM", hidden: true }],
    why: "Boundary values are where specifications say \"at or above\" and code says \"above\". Always test the exact limit.",
  },
  {
    id: "gcd", title: "Greatest common divisor", level: "Intermediate", kind: "write", topic: "Algorithms", fn: "gcd",
    brief: "Write gcd(a, b) using Euclid's algorithm: while b is not 0, replace (a, b) with (b, a mod b). Return a.",
    starter: { js: "function gcd(a, b) {\n  \n}\n", py: "def gcd(a, b):\n    pass\n", ts: "function gcd(a: number, b: number): number {\n  return 0;\n}\n", cpp: "long gcd(long a, long b) {\n  return 0;\n}\n" },
    solution: { js: "function gcd(a, b) {\n  while (b !== 0) [a, b] = [b, a % b];\n  return a;\n}\n", py: "def gcd(a, b):\n    while b != 0:\n        a, b = b, a % b\n    return a\n", ts: "function gcd(a: number, b: number): number {\n  while (b !== 0) [a, b] = [b, a % b];\n  return a;\n}\n", cpp: "long gcd(long a, long b) {\n  while (b != 0) { long t = a % b; a = b; b = t; }\n  return a;\n}\n" },
    tests: [{ name: "12 and 18", call: "gcd(12, 18)", expect: 6 }, { name: "primes", call: "gcd(13, 7)", expect: 1 }, { name: "gear ratio", call: "gcd(48, 36)", expect: 12 }, { name: "zero", call: "gcd(9, 0)", expect: 9, hidden: true }],
    why: "The oldest algorithm still in use (300 BC). Engineers use it to simplify gear ratios and timer dividers.",
  },
  {
    id: "collide", title: "Game: do two boxes collide?", level: "Beginner", kind: "write", topic: "Games", fn: "collide",
    brief: "Each box is {x, y, w, h} (top-left corner, width, height). Write collide(a, b): true if the boxes overlap. Boxes that only touch edges do not collide.",
    starter: { js: "function collide(a, b) {\n  \n}\n", py: "def collide(a, b):\n    pass\n", ts: "type Box = { x: number; y: number; w: number; h: number };\nfunction collide(a: Box, b: Box): boolean {\n  return false;\n}\n" },
    solution: { js: "function collide(a, b) {\n  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;\n}\n", py: "def collide(a, b):\n    return a['x'] < b['x'] + b['w'] and b['x'] < a['x'] + a['w'] and a['y'] < b['y'] + b['h'] and b['y'] < a['y'] + a['h']\n", ts: "type Box = { x: number; y: number; w: number; h: number };\nfunction collide(a: Box, b: Box): boolean {\n  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;\n}\n" },
    tests: [{ name: "overlap", call: "collide({x: 0, y: 0, w: 10, h: 10}, {x: 5, y: 5, w: 10, h: 10})", expect: true }, { name: "apart", call: "collide({x: 0, y: 0, w: 10, h: 10}, {x: 20, y: 0, w: 5, h: 5})", expect: false }, { name: "touching edges", call: "collide({x: 0, y: 0, w: 10, h: 10}, {x: 10, y: 0, w: 10, h: 10})", expect: false, hidden: true }, { name: "inside", call: "collide({x: 0, y: 0, w: 100, h: 100}, {x: 40, y: 40, w: 5, h: 5})", expect: true, hidden: true }],
    why: "Axis-aligned bounding-box tests run thousands of times a second in every 2D game engine.",
  },
  {
    id: "debounce", title: "Debounce a button", level: "Advanced", kind: "write", topic: "IoT", fn: "debounce",
    brief: "A button's raw readings (1 = pressed) bounce for a few samples. Write debounce(samples, n): the output starts at 0 and changes only after the raw value has been different from the output for n samples in a row. Return the list of outputs.",
    starter: { js: "function debounce(samples, n) {\n  const out = [];\n  \n  return out;\n}\n", py: "def debounce(samples, n):\n    out = []\n    \n    return out\n", ts: "function debounce(samples: number[], n: number): number[] {\n  const out: number[] = [];\n  \n  return out;\n}\n" },
    solution: { js: "function debounce(samples, n) {\n  const out = [];\n  let state = 0, count = 0;\n  for (const s of samples) {\n    count = s !== state ? count + 1 : 0;\n    if (count >= n) { state = s; count = 0; }\n    out.push(state);\n  }\n  return out;\n}\n", py: "def debounce(samples, n):\n    out, state, count = [], 0, 0\n    for s in samples:\n        count = count + 1 if s != state else 0\n        if count >= n:\n            state, count = s, 0\n        out.append(state)\n    return out\n", ts: "function debounce(samples: number[], n: number): number[] {\n  const out: number[] = [];\n  let state = 0, count = 0;\n  for (const s of samples) {\n    count = s !== state ? count + 1 : 0;\n    if (count >= n) { state = s; count = 0; }\n    out.push(state);\n  }\n  return out;\n}\n" },
    tests: [{ name: "bouncy press", call: "debounce([0, 1, 0, 1, 1, 1, 1], 3)", expect: [0, 0, 0, 0, 0, 1, 1] }, { name: "glitch ignored", call: "debounce([0, 1, 0, 0], 2)", expect: [0, 0, 0, 0] }, { name: "press and release", call: "debounce([1, 1, 0, 0], 2)", expect: [0, 1, 1, 0], hidden: true }],
    why: "Mechanical switches bounce for milliseconds. Without debouncing, one press counts as five.",
  },
];

export const DEV_EXERCISES: DevExercise[] = [...LAB_EXERCISES.map(fromLab), ...NEW];

/**
 * C++ checks: a C++ expression and the exact text Serial.print shows for the right answer. C++ has
 * no list literals, so array arguments use a GCC statement expression ({ … }).
 */
export type CppTest = { name: string; expr: string; expect: string; hidden?: boolean };
export const CPP_TESTS: Record<string, CppTest[]> = {
  fizzbuzz: [{ name: "3", expr: "fizzbuzz(3)", expect: "Fizz" }, { name: "10", expr: "fizzbuzz(10)", expect: "Buzz" }, { name: "15", expr: "fizzbuzz(15)", expect: "FizzBuzz" }, { name: "7", expr: "fizzbuzz(7)", expect: "7" }, { name: "30", expr: "fizzbuzz(30)", expect: "FizzBuzz", hidden: true }, { name: "1", expr: "fizzbuzz(1)", expect: "1", hidden: true }],
  "debug-loop": [{ name: "three fives", expr: "({ static const int v[] = {5, 5, 5}; total(v, 3); })", expect: "15" }, { name: "one value", expr: "({ static const int v[] = {7}; total(v, 1); })", expect: "7" }, { name: "empty", expr: "total(nullptr, 0)", expect: "0", hidden: true }],
  "debug-compare": [{ name: "hot", expr: "alarm(80, 60)", expect: "ALARM" }, { name: "cool", expr: "alarm(20, 60)", expect: "ok" }, { name: "exactly at limit", expr: "alarm(60, 60)", expect: "ALARM", hidden: true }],
  gcd: [{ name: "12 and 18", expr: "gcd(12, 18)", expect: "6" }, { name: "primes", expr: "gcd(13, 7)", expect: "1" }, { name: "gear ratio", expr: "gcd(48, 36)", expect: "12" }, { name: "zero", expr: "gcd(9, 0)", expect: "9", hidden: true }],
};

/** A whole Arduino sketch that runs the learner's C++ and prints each check as "@@name<TAB>value". */
export function cppHarness(code: string, tests: CppTest[]): string {
  const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `#include <Arduino.h>
#line 1 "main.cpp"
${code}
#line 1000 "checks.cpp"
template <typename T> String _show(T v) { return String(v); }
String _show(const String &v) { return v; }
String _show(const char *v) { return String(v); }
String _show(bool v) { return v ? "true" : "false"; }
void _check(const char *name, const String &got) { Serial.print("@@"); Serial.print(name); Serial.print('\\t'); Serial.println(got); }
void setup() {
  Serial.begin(115200);
${tests.map((t) => `  _check("${esc(t.name)}", _show(${t.expr}));`).join("\n")}
  Serial.println("@@DONE");
}
void loop() {}
`;
}

/** Reads the harness's serial output into test results. */
export function readCppResults(serial: string, tests: CppTest[]) {
  const got = new Map<string, string>();
  for (const line of serial.split(/\r?\n/)) { const m = /^@@(.*)\t(.*)$/.exec(line); if (m) got.set(m[1], m[2]); }
  const logs = serial.split(/\r?\n/).filter((l) => l && !l.startsWith("@@"));
  return {
    done: /@@DONE/.test(serial),
    logs,
    results: tests.map((t) => ({ name: t.name, pass: got.get(t.name) === t.expect, got: got.has(t.name) ? JSON.stringify(got.get(t.name)) : "nothing printed", expected: JSON.stringify(t.expect), hidden: !!t.hidden })),
  };
}

/** TypeScript accepts the JavaScript solution as-is; give it the JS starter when no typed one exists. */
export function starterFor(ex: DevExercise, lang: DevLang): string | null {
  if (lang === "cpp" && !CPP_TESTS[ex.id]) return null;
  return ex.starter[lang] ?? (lang === "ts" ? ex.starter.js ?? null : null);
}
export function languagesOf(ex: DevExercise): DevLang[] {
  return (["js", "ts", "py", "cpp"] as DevLang[]).filter((l) => starterFor(ex, l) !== null);
}
