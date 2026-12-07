// Software careers: what each job is, and a path of real tasks in the Developer Studio. A step is
// done when its progress key is earned by actually doing it (tests passing, a PR merged, …).

export type Tab = "code" | "web" | "sql" | "terminal" | "api" | "debug" | "careers";
export type TrackStep = { key: string; title: string; tab: Tab; open?: string; task: string };
export type Track = {
  id: string; title: string; job: string; roles: string[]; languages: string[];
  steps: TrackStep[]; next: string[]; honest?: string;
};

export const TRACKS: Track[] = [
  {
    id: "web", title: "Web developer", job: "Builds websites and web apps: the pages people see (front end) and the servers and APIs behind them (back end).",
    roles: ["Front-end developer", "Back-end developer", "Full-stack developer"], languages: ["HTML", "CSS", "JavaScript", "TypeScript", "SQL"],
    steps: [
      { key: "web:profile", title: "Build your first page", tab: "web", open: "profile", task: "Headings, paragraphs, lists and links." },
      { key: "web:card", title: "Style it with CSS", tab: "web", open: "card", task: "Borders, shadows, spacing and hover effects." },
      { key: "web:counter", title: "Make it interactive", tab: "web", open: "counter", task: "JavaScript events and the DOM." },
      { key: "ex:parse", title: "Process data in JavaScript", tab: "code", open: "parse", task: "Parse text into objects, checked by hidden tests." },
      { key: "ts:any", title: "Pass an exercise in TypeScript", tab: "code", task: "Types catch mistakes before the code runs." },
      { key: "api:post-201", title: "Create data through an API", tab: "api", task: "POST JSON to the practice API and get 201 Created." },
      { key: "web:fetch", title: "Load data from an API into a page", tab: "web", open: "fetch", task: "fetch(), JSON and loading/error states." },
      { key: "sql:join", title: "Query a database", tab: "sql", open: "join", task: "SQL JOIN across two tables." },
      { key: "git:pr-merged", title: "Ship it with a pull request", tab: "terminal", task: "Branch, commit, push, open a PR, pass CI, merge." },
    ],
    next: ["Install VS Code and Node.js (free) and rebuild your page locally", "Publish a site free on GitHub Pages, Netlify or Vercel", "Learn a framework next: React, Vue or Svelte; then Node.js or Python (Django/FastAPI) for servers"],
  },
  {
    id: "mobile", title: "Mobile app developer", job: "Builds apps for Android and iPhone: layouts that fit small screens, offline storage, and talking to servers.",
    roles: ["Android developer", "iOS developer", "Cross-platform developer (Flutter / React Native)"], languages: ["Kotlin", "Swift", "Dart", "JavaScript/TypeScript"],
    honest: "Native Android (Kotlin) and iOS (Swift) apps cannot be built inside a browser. Here you build mobile web apps with the same core skills (responsive layout, offline storage, APIs); a web app can be installed on a phone as a PWA.",
    steps: [
      { key: "web:responsive", title: "A layout that fits phones", tab: "web", open: "responsive", task: "CSS grid and media queries, checked at phone and desktop width." },
      { key: "web:todo", title: "An app that works offline", tab: "web", open: "todo", task: "Save state on the device with localStorage." },
      { key: "web:counter", title: "Respond to taps", tab: "web", open: "counter", task: "Events update the screen." },
      { key: "api:auth", title: "Log in to an API with a token", tab: "api", task: "POST /login, then call /secure/profile with the Bearer token." },
      { key: "web:fetch", title: "Show live data from a server", tab: "web", open: "fetch", task: "fetch() with loading and error states." },
      { key: "ex:debounce", title: "Handle noisy input", tab: "code", open: "debounce", task: "Debouncing, used for buttons and search boxes." },
    ],
    next: ["Android Studio (free) with Kotlin and Jetpack Compose", "Flutter (free, Dart) builds Android and iOS apps from one code base", "Turn your to-do app into a PWA with a manifest and a service worker"],
  },
  {
    id: "games", title: "Game developer", job: "Builds games: the game loop, physics and collisions, input, graphics and sound.",
    roles: ["Gameplay programmer", "Engine programmer", "Technical artist"], languages: ["C#", "C++", "JavaScript", "GDScript"],
    steps: [
      { key: "ex:collide", title: "Collision detection", tab: "code", open: "collide", task: "Bounding boxes, the core of 2D physics." },
      { key: "ex:fizzbuzz", title: "Game rules with conditions", tab: "code", open: "fizzbuzz", task: "Order your conditions correctly." },
      { key: "web:game", title: "Finish a canvas game", tab: "web", open: "game", task: "Input, update, draw, 60 times a second." },
      { key: "ex:sort", title: "Sort a high-score table", tab: "code", open: "sort", task: "Write your own sorting algorithm." },
      { key: "debug:used", title: "Step through code in the debugger", tab: "debug", task: "Watch variables change line by line." },
    ],
    next: ["Godot (free, open source) for 2D and 3D games", "Unity (C#) or Unreal (C++), both free to learn", "Enter a game jam such as Ludum Dare or Global Game Jam"],
  },
  {
    id: "data", title: "Data scientist & AI engineer", job: "Turns data into answers and predictions: cleaning data, statistics, charts, and machine-learning models.",
    roles: ["Data analyst", "Data scientist", "Machine-learning engineer"], languages: ["Python", "SQL", "R"],
    steps: [
      { key: "ex:csv", title: "Read a CSV data file", tab: "code", open: "csv", task: "Clean real-world files." },
      { key: "ex:stats", title: "Describe data with statistics", tab: "code", open: "stats", task: "Mean, median, min, max." },
      { key: "sql:avg", title: "Summarise with SQL", tab: "sql", open: "avg", task: "GROUP BY and HAVING." },
      { key: "py:pandas", title: "Analyse data with pandas", tab: "code", open: "playground-pandas", task: "Run the pandas example in Python (real pandas, in your browser)." },
      { key: "ex:regression", title: "Fit a model: linear regression", tab: "code", open: "regression", task: "Least squares from scratch." },
      { key: "ex:knn", title: "Build a classifier: k-nearest neighbours", tab: "code", open: "knn", task: "A real AI algorithm without libraries." },
    ],
    next: ["Jupyter notebooks or Google Colab (free)", "Learn pandas, matplotlib and scikit-learn", "Practise on public data sets from Kaggle or the Zambia Data Portal"],
  },
  {
    id: "security", title: "Cybersecurity analyst", job: "Protects systems and data: finding weaknesses before attackers do, and fixing them.",
    roles: ["Security analyst", "Penetration tester", "Security engineer"], languages: ["Python", "Bash", "SQL", "JavaScript"],
    steps: [
      { key: "ex:caesar", title: "Break a classic cipher", tab: "code", open: "caesar", task: "Why secret methods are not security." },
      { key: "ex:password", title: "Score password strength", tab: "code", open: "password", task: "Length, variety and leaked-password lists." },
      { key: "api:hash-cracked", title: "Crack a weak password hash", tab: "api", task: "Find which common password gives the admin's SHA-256 hash." },
      { key: "sql:injection-fixed", title: "Exploit and fix SQL injection", tab: "sql", open: "injection", task: "Log in without a password, then fix the query with parameters." },
      { key: "web:xss", title: "Stop a script injection (XSS)", tab: "web", open: "xss", task: "textContent instead of innerHTML." },
      { key: "ex:ipv4", title: "Validate input", tab: "code", open: "ipv4", task: "Reject bad input before it reaches a system." },
    ],
    next: ["TryHackMe and OverTheWire (free beginner rooms)", "Learn Linux and networking: the Network lab is a good start", "Only test systems you own or have written permission to test"],
  },
  {
    id: "devops", title: "DevOps & cloud engineer", job: "Keeps software shipping safely: version control, automated tests (CI), deployment and servers.",
    roles: ["DevOps engineer", "Site reliability engineer", "Cloud engineer"], languages: ["Bash", "Python", "YAML", "Go"],
    steps: [
      { key: "term:basics", title: "Use the terminal", tab: "terminal", task: "ls, cd, mkdir, cat and echo > file." },
      { key: "term:node", title: "Run a program from the terminal", tab: "terminal", task: "node app.js or python app.py." },
      { key: "git:commit", title: "Commit your work", tab: "terminal", task: "git init, add, commit." },
      { key: "git:push", title: "Push to a remote", tab: "terminal", task: "git remote add origin …, git push -u origin main." },
      { key: "ci:passed", title: "Pass CI on a pull request", tab: "terminal", task: "Run the tests (npm test) on a PR's code." },
      { key: "git:pr-merged", title: "Merge with branch protection", tab: "terminal", task: "Checks and review required before merging." },
      { key: "api:curl", title: "Call an API from the terminal", tab: "terminal", task: "curl the practice API." },
    ],
    next: ["Install Git and create a free GitHub account", "Write a GitHub Actions workflow that runs your tests on every push", "Learn Docker and Linux servers"],
  },
  {
    id: "embedded", title: "Embedded & IoT developer", job: "Writes the software inside devices: microcontrollers, sensors, motors and connected things.",
    roles: ["Embedded software engineer", "Firmware engineer", "IoT developer"], languages: ["C", "C++", "MicroPython", "Rust"],
    steps: [
      { key: "cpp:any", title: "Pass an exercise in C++", tab: "code", open: "gcd", task: "Compiled by GCC and run on an emulated ATmega328P." },
      { key: "ex:moving", title: "Filter a noisy sensor", tab: "code", open: "moving", task: "A moving-average filter." },
      { key: "ex:debounce", title: "Debounce a button", tab: "code", open: "debounce", task: "Stop one press counting five times." },
      { key: "ex:parse", title: "Parse serial data", tab: "code", open: "parse", task: "What a dashboard does with Serial.print." },
      { key: "ex:topic", title: "Route IoT messages", tab: "code", open: "topic", task: "MQTT topic matching." },
    ],
    next: ["The Virtual Arduino, Maker Studio and 3D Workshop on STEMBuild", "Arduino IDE or PlatformIO (free) with a real board", "ESP32 for Wi-Fi projects; MicroPython on the Raspberry Pi Pico"],
  },
];

/** Every key a step can be earned by, for checking the tracks are consistent. */
export const ALL_KEYS = [...new Set(TRACKS.flatMap((t) => t.steps.map((s) => s.key)))];
