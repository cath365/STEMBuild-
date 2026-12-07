// Web projects: HTML, CSS and JavaScript rendered live in a sandboxed frame (a real browser page,
// with no access to STEMBuild or your account). Checks run inside that page after it loads and
// report back, the way end-to-end tests check a real website.

export type WebFiles = { html: string; css: string; js: string };
export type WebCheck = { name: string; test: string; hint: string; delayMs?: number };
export type WebProject = {
  id: string; title: string; track: "web" | "games" | "mobile" | "security"; level: "Beginner" | "Intermediate" | "Advanced";
  brief: string; files: WebFiles; checks: WebCheck[]; why: string;
};

export const WEB_PROJECTS: WebProject[] = [
  {
    id: "profile", title: "Your first web page", track: "web", level: "Beginner",
    brief: "Make a profile page: an <h1> with your name, a paragraph about you, a list (<ul>) of at least three things you like, and a link (<a href>) to a website.",
    files: { html: "<h1>My name</h1>\n<p>Write about yourself here.</p>\n", css: "body {\n  font-family: system-ui, sans-serif;\n  max-width: 40rem;\n  margin: 2rem auto;\n  padding: 0 1rem;\n}\n", js: "" },
    checks: [
      { name: "has a heading", test: "const h = document.querySelector('h1'); return !!h && h.textContent.trim().length > 0 && h.textContent.trim() !== 'My name';", hint: "Put your own name in the <h1>." },
      { name: "has a paragraph", test: "return [...document.querySelectorAll('p')].some((p) => p.textContent.trim().length > 20 && !/Write about yourself/.test(p.textContent));", hint: "Write a sentence or two in a <p>." },
      { name: "list of three", test: "return [...document.querySelectorAll('ul')].some((u) => u.querySelectorAll(':scope > li').length >= 3);", hint: "Use <ul> with three <li> items inside." },
      { name: "a working link", test: "return [...document.querySelectorAll('a[href]')].some((a) => /^https?:\\/\\//.test(a.getAttribute('href')));", hint: "Add <a href=\"https://…\">text</a>." },
    ],
    why: "Every website, app and dashboard is built from these same elements.",
  },
  {
    id: "card", title: "Style a product card with CSS", track: "web", level: "Beginner",
    brief: "Style the card: give .card a border-radius, a box-shadow and padding; make the .price text bold; make the button change colour when hovered (a :hover rule).",
    files: { html: "<div class=\"card\">\n  <h2>Soil moisture kit</h2>\n  <p class=\"price\">K 250</p>\n  <button>Add to cart</button>\n</div>\n", css: ".card {\n  max-width: 260px;\n  font-family: system-ui, sans-serif;\n}\n", js: "" },
    checks: [
      { name: "rounded corners", test: "return parseFloat(getComputedStyle(document.querySelector('.card')).borderTopLeftRadius) > 0;", hint: "border-radius: 12px;" },
      { name: "shadow", test: "return getComputedStyle(document.querySelector('.card')).boxShadow !== 'none';", hint: "box-shadow: 0 4px 12px rgba(0,0,0,.15);" },
      { name: "padding", test: "return parseFloat(getComputedStyle(document.querySelector('.card')).paddingTop) >= 8;", hint: "padding: 16px;" },
      { name: "bold price", test: "return Number(getComputedStyle(document.querySelector('.price')).fontWeight) >= 600;", hint: ".price { font-weight: bold; }" },
      { name: "hover rule", test: "return [...document.styleSheets].some((s) => [...s.cssRules].some((r) => /button[^{]*:hover/.test(r.selectorText || '')));", hint: "button:hover { background: … }" },
    ],
    why: "CSS is the difference between a page that works and a page people want to use.",
  },
  {
    id: "counter", title: "Make it interactive with JavaScript", track: "web", level: "Beginner",
    brief: "Make the + button add 1 to the number shown in #count, and the Reset button set it back to 0.",
    files: { html: "<p>Visitors: <span id=\"count\">0</span></p>\n<button id=\"plus\">+</button>\n<button id=\"reset\">Reset</button>\n", css: "button { font-size: 1.2rem; }\n", js: "const count = document.querySelector('#count');\n// your code here\n" },
    checks: [
      { name: "+ counts up", test: "const c = document.querySelector('#count'); const b = document.querySelector('#plus'); const before = Number(c.textContent); b.click(); b.click(); return Number(c.textContent) === before + 2;", hint: "plus.addEventListener('click', () => { … })" },
      { name: "reset", test: "document.querySelector('#plus').click(); document.querySelector('#reset').click(); return document.querySelector('#count').textContent.trim() === '0';", hint: "Set count.textContent = 0 on Reset." },
    ],
    why: "Events and the DOM are how every web app reacts to people.",
  },
  {
    id: "responsive", title: "Responsive layout (works on phones)", track: "mobile", level: "Intermediate",
    brief: "The three .tile boxes must sit in a row on a wide screen and stack in one column on a phone. Use CSS grid or flexbox and a media query (or auto-fit). Press the Phone and Desktop buttons to see both.",
    files: { html: "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n<main class=\"tiles\">\n  <div class=\"tile\">Temperature<br><b>24 °C</b></div>\n  <div class=\"tile\">Humidity<br><b>61 %</b></div>\n  <div class=\"tile\">Soil<br><b>33 %</b></div>\n</main>\n", css: "body { font-family: system-ui, sans-serif; margin: 0; padding: 12px; }\n.tile { background: #eef4ff; border-radius: 10px; padding: 16px; }\n", js: "" },
    checks: [
      { name: "row on desktop (1000px)", test: "if (innerWidth < 700) return 'skip'; const t = [...document.querySelectorAll('.tile')].map((e) => e.getBoundingClientRect()); return Math.abs(t[0].top - t[2].top) < 2 && t[2].left > t[0].left;", hint: ".tiles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }" },
      { name: "column on phone (375px)", test: "if (innerWidth >= 700) return 'skip'; const t = [...document.querySelectorAll('.tile')].map((e) => e.getBoundingClientRect()); return t[1].top > t[0].bottom - 1 && t[2].top > t[1].bottom - 1;", hint: "@media (max-width: 600px) { .tiles { grid-template-columns: 1fr; } }" },
    ],
    why: "Most people in Africa reach the web on a phone first. Mobile-first layout is a core job skill.",
  },
  {
    id: "todo", title: "A to-do app that remembers", track: "mobile", level: "Intermediate",
    brief: "Typing in #task and pressing Add must add an <li> to #list. Clicking an item removes it. The list must survive a page reload (save it in localStorage under the key 'todos' as a JSON array of strings).",
    files: { html: "<h1>To do</h1>\n<input id=\"task\" placeholder=\"New task\">\n<button id=\"add\">Add</button>\n<ul id=\"list\"></ul>\n", css: "li { cursor: pointer; padding: 4px 0; }\nli:hover { text-decoration: line-through; }\n", js: "const input = document.querySelector('#task');\nconst list = document.querySelector('#list');\nlet todos = JSON.parse(localStorage.getItem('todos') || '[]');\n\nfunction render() {\n  list.innerHTML = '';\n  // show each todo as an <li>\n}\n\nrender();\n" },
    checks: [
      { name: "adds an item", test: "localStorage.removeItem('todos'); const i = document.querySelector('#task'); i.value = 'Water the seedlings'; document.querySelector('#add').click(); return [...document.querySelectorAll('#list li')].some((li) => li.textContent.includes('Water the seedlings'));", hint: "On click: todos.push(input.value); save(); render();" },
      { name: "saves to localStorage", test: "const s = JSON.parse(localStorage.getItem('todos') || '[]'); return Array.isArray(s) && s.some((t) => String(t).includes('Water the seedlings'));", hint: "localStorage.setItem('todos', JSON.stringify(todos));" },
      { name: "click removes", test: "const li = [...document.querySelectorAll('#list li')].find((l) => l.textContent.includes('Water the seedlings')); if (!li) return false; li.click(); return ![...document.querySelectorAll('#list li')].some((l) => l.textContent.includes('Water the seedlings'));", hint: "li.addEventListener('click', () => { todos.splice(index, 1); save(); render(); })" },
    ],
    why: "Saving state on the device is how apps work offline: the same idea as an Android app's local database.",
  },
  {
    id: "fetch", title: "Load data from an API", track: "web", level: "Advanced",
    brief: "When the page loads, fetch the JSON at the address in API_URL and show each sensor's name and value as an <li> in #sensors. While it loads, show 'Loading…'; if it fails, show 'Could not load'.",
    files: { html: "<h1>Farm sensors</h1>\n<p id=\"status\"></p>\n<ul id=\"sensors\"></ul>\n", css: "", js: "// A practice API answers here with: [{\"name\": \"Greenhouse\", \"value\": 26.5}, …]\nconst API_URL = 'data:application/json,' + encodeURIComponent(JSON.stringify([{ name: 'Greenhouse', value: 26.5 }, { name: 'Field', value: 18 }]));\n\nasync function load() {\n  // your code: fetch, then show the list\n}\nload();\n" },
    checks: [
      { name: "shows both sensors", delayMs: 800, test: "const t = document.querySelector('#sensors').textContent; return /Greenhouse/.test(t) && /26\\.5/.test(t) && /Field/.test(t);", hint: "const data = await (await fetch(API_URL)).json(); data.forEach(…)" },
      { name: "one <li> per sensor", delayMs: 800, test: "return document.querySelectorAll('#sensors li').length === 2;", hint: "Create an <li> for each item." },
    ],
    why: "Almost every app is a front end that fetches JSON from an API. This is the core loop of web development.",
  },
  {
    id: "game", title: "A canvas game: catch the falling fruit", track: "games", level: "Intermediate",
    brief: "Finish the game: move the basket with the ← and → keys (or the on-screen buttons), add 1 to score when the fruit lands in the basket, and reset the fruit to the top. The game loop already runs 60 times a second.",
    files: {
      html: "<canvas id=\"game\" width=\"320\" height=\"400\"></canvas>\n<p>Score: <b id=\"score\">0</b></p>\n<button id=\"left\">←</button> <button id=\"right\">→</button>\n",
      css: "canvas { background: #dff3ff; border-radius: 8px; display: block; }\nbody { font-family: system-ui, sans-serif; }\n",
      js: "const ctx = document.querySelector('#game').getContext('2d');\nconst basket = { x: 130, y: 370, w: 60, h: 14 };\nconst fruit = { x: 150, y: 0, r: 10, speed: 3 };\nlet score = 0;\nconst keys = {};\naddEventListener('keydown', (e) => keys[e.key] = true);\naddEventListener('keyup', (e) => keys[e.key] = false);\n\nfunction moveBasket(dx) {\n  // TODO: move the basket by dx, keeping it on the canvas (0 to 320 - basket.w)\n}\ndocument.querySelector('#left').onclick = () => moveBasket(-30);\ndocument.querySelector('#right').onclick = () => moveBasket(30);\n\nfunction update() {\n  if (keys.ArrowLeft) moveBasket(-5);\n  if (keys.ArrowRight) moveBasket(5);\n  fruit.y += fruit.speed;\n  // TODO: if the fruit reaches the basket's height and is inside it: score++, show it, reset the fruit\n  if (fruit.y > 400) { fruit.y = 0; fruit.x = 20 + Math.random() * 280; }\n}\n\nfunction draw() {\n  ctx.clearRect(0, 0, 320, 400);\n  ctx.fillStyle = '#e4572e';\n  ctx.beginPath(); ctx.arc(fruit.x, fruit.y, fruit.r, 0, Math.PI * 2); ctx.fill();\n  ctx.fillStyle = '#7a4a1e';\n  ctx.fillRect(basket.x, basket.y, basket.w, basket.h);\n}\n\nfunction loop() { update(); draw(); requestAnimationFrame(loop); }\nloop();\n",
    },
    checks: [
      { name: "→ moves the basket", test: "const before = basket.x; document.querySelector('#right').click(); return basket.x > before;", hint: "basket.x += dx;" },
      { name: "stays on the canvas", test: "for (let i = 0; i < 30; i++) document.querySelector('#right').click(); return basket.x <= 320 - basket.w && basket.x >= 0;", hint: "basket.x = Math.max(0, Math.min(320 - basket.w, basket.x + dx));" },
      { name: "catching scores", delayMs: 100, test: "basket.x = 100; fruit.x = 130; fruit.y = basket.y - 6; const s = score; update(); update(); update(); return score === s + 1 && document.querySelector('#score').textContent === String(score) && fruit.y < 100;", hint: "if (fruit.y >= basket.y && fruit.x > basket.x && fruit.x < basket.x + basket.w) { score++; … }" },
    ],
    why: "Every game is a loop: read input, update the world, draw it, 60 times a second.",
  },
  {
    id: "xss", title: "Security: stop a script injection (XSS)", track: "security", level: "Advanced",
    brief: "This comment box puts whatever people type straight into the page with innerHTML, so a comment like <img src=x onerror=alert(1)> runs code. Fix showComment so comments are shown as plain text, while still showing normal comments.",
    files: { html: "<h2>Comments</h2>\n<div id=\"comments\"></div>\n", css: ".comment { border-bottom: 1px solid #ddd; padding: 6px 0; }\n", js: "function showComment(text) {\n  const div = document.createElement('div');\n  div.className = 'comment';\n  div.innerHTML = text;   // ← the bug\n  document.querySelector('#comments').appendChild(div);\n}\nshowComment('Great project!');\n" },
    checks: [
      { name: "normal comment shows", test: "showComment('Nice work'); return document.querySelector('#comments').textContent.includes('Nice work');", hint: "Keep showing the text." },
      { name: "attack is shown as text, not run", test: "window.__pwned = false; showComment('<img src=x onerror=\"window.__pwned=true\">'); return new Promise((r) => setTimeout(() => r(!window.__pwned && !document.querySelector('#comments img') && document.querySelector('#comments').textContent.includes('<img')), 300));", hint: "Use div.textContent = text instead of innerHTML." },
    ],
    why: "Cross-site scripting is one of the most common web vulnerabilities (OWASP Top 10). The fix is one line.",
  },
];

/** The page put in the sandboxed frame: the learner's files plus, when checking, the check runner. */
export function webDocument(f: WebFiles, checks: WebCheck[] | null, runId: string, storage: Record<string, string> = {}): string {
  // The frame has no origin of its own (sandboxed), so the browser refuses it real localStorage.
  // This stand-in behaves the same and is kept by STEMBuild between reloads of the preview.
  const store = `<script>(function(){var data=${JSON.stringify(storage).replace(/</g, "\\u003c")};
function save(){parent.postMessage({ stembuildWeb: ${JSON.stringify(runId)}, storage: data }, '*');}
var s={getItem:function(k){k=String(k);return Object.prototype.hasOwnProperty.call(data,k)?data[k]:null;},setItem:function(k,v){data[String(k)]=String(v);save();},removeItem:function(k){delete data[String(k)];save();},clear:function(){data={};save();},key:function(i){return Object.keys(data)[i]||null;}};
Object.defineProperty(s,'length',{get:function(){return Object.keys(data).length;}});
try{Object.defineProperty(window,'localStorage',{value:s,configurable:true});}catch(e){}})();</script>`;
  const runner = checks ? `<script>
(function () {
  var checks = ${JSON.stringify(checks.map((c) => ({ name: c.name, test: c.test, delay: c.delayMs || 0 })))};
  function send(msg) { parent.postMessage(Object.assign({ stembuildWeb: ${JSON.stringify(runId)} }, msg), '*'); }
  window.addEventListener('load', function () {
    setTimeout(async function () {
      var results = [];
      for (var i = 0; i < checks.length; i++) {
        var c = checks[i];
        if (c.delay) await new Promise(function (r) { setTimeout(r, c.delay); });
        try { var v = await (new Function(c.test))(); results.push({ name: c.name, pass: v === true, skipped: v === 'skip' }); }
        catch (e) { results.push({ name: c.name, pass: false, error: String(e && e.message || e) }); }
      }
      send({ results: results });
    }, 50);
  });
})();
</script>` : "";
  const errors = `<script>(function(){function send(m){parent.postMessage({ stembuildWeb: ${JSON.stringify(runId)}, log: m }, '*');}
window.addEventListener('error', function (e) { send('Error: ' + e.message + (e.lineno > JS_LINE ? ' (JavaScript line ' + (e.lineno - JS_LINE) + ')' : '')); });
var log = console.log; console.log = function () { send([].map.call(arguments, function (a) { try { return typeof a === 'string' ? a : JSON.stringify(a); } catch (x) { return String(a); } }).join(' ')); log.apply(console, arguments); };})();</script>`;
  const head = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${store}${errors}<style>${f.css}</style></head><body>${f.html}<script>\n`;
  const jsLine = head.split("\n").length - 1; // the line just before the learner's first line of JavaScript
  return `${head.replaceAll("JS_LINE", String(jsLine))}${f.js}\n</script>${runner}</body></html>`;
}
