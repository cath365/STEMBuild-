// Parameter expressions for parametric parts: "width - 2 * wall", "max(12, d + 2)".
// A small recursive-descent parser: numbers, parameter names, + - * / ( ), unary minus and
// min / max / abs / sqrt / round / ceil / floor, and trigonometry in degrees (as in OpenSCAD):
// sin / cos / tan take degrees, asin / acos / atan / atan2 return degrees; pi is 3.14159…
// User text is never passed to eval or Function.

export type Value = number | string;
export type Params = Record<string, number>;

const RAD = Math.PI / 180;
const FUNCS: Record<string, (...a: number[]) => number> = {
  min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, round: Math.round, ceil: Math.ceil, floor: Math.floor,
  sin: (d) => Math.sin(d * RAD), cos: (d) => Math.cos(d * RAD), tan: (d) => Math.tan(d * RAD),
  asin: (v) => Math.asin(v) / RAD, acos: (v) => Math.acos(v) / RAD, atan: (v) => Math.atan(v) / RAD, atan2: (y, x) => Math.atan2(y, x) / RAD,
};
const CONSTS: Record<string, number> = { pi: Math.PI };

export class ExprError extends Error {}

export function evaluate(expr: Value, params: Params): number {
  if (typeof expr === "number") { if (!Number.isFinite(expr)) throw new ExprError("Not a number"); return expr; }
  const src = expr.trim();
  if (src.length > 200) throw new ExprError("Expression too long");
  let i = 0;
  const peek = () => src[i];
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const fail = (msg: string): never => { throw new ExprError(`${msg} in “${src}”`); };
  function primary(): number {
    ws();
    const c = peek();
    if (c === "(") { i++; const v = sum(); ws(); if (peek() !== ")") fail("Missing )"); i++; return v; }
    if (c === "-") { i++; return -primary(); }
    if (c === "+") { i++; return primary(); }
    const num = /^\d*\.?\d+(?:e[+-]?\d+)?/i.exec(src.slice(i));
    if (num) { i += num[0].length; return Number(num[0]); }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i));
    if (name) {
      i += name[0].length; ws();
      if (peek() === "(") {
        const fn = Object.prototype.hasOwnProperty.call(FUNCS, name[0]) ? FUNCS[name[0]] : undefined;
        if (!fn) fail(`Unknown function ${name[0]}`);
        i++;
        const args: number[] = [];
        ws();
        if (peek() !== ")") for (;;) { args.push(sum()); ws(); if (peek() === ",") { i++; continue; } break; }
        if (peek() !== ")") fail("Missing )");
        i++;
        return fn!(...args);
      }
      if (Object.prototype.hasOwnProperty.call(params, name[0])) return params[name[0]];
      if (Object.prototype.hasOwnProperty.call(CONSTS, name[0])) return CONSTS[name[0]];
      return fail(`Unknown parameter ${name[0]}`);
    }
    return fail(c === undefined ? "Unexpected end" : `Unexpected “${c}”`);
  }
  function product(): number {
    let v = primary();
    for (;;) {
      ws();
      const c = peek();
      if (c === "*") { i++; v *= primary(); }
      else if (c === "/") { i++; const d = primary(); if (d === 0) fail("Division by zero"); v /= d; }
      else return v;
    }
  }
  function sum(): number {
    let v = product();
    for (;;) { ws(); const c = peek(); if (c === "+") { i++; v += product(); } else if (c === "-") { i++; v -= product(); } else return v; }
  }
  const v = sum();
  ws();
  if (i < src.length) fail(`Unexpected “${src[i]}”`);
  if (!Number.isFinite(v)) fail("Result is not a finite number");
  return v;
}

/** Evaluate parameters that may refer to earlier parameters, in order. */
export function resolveParams(defs: { name: string; value: Value }[]): Params {
  const out: Params = {};
  for (const d of defs) {
    if (!/^[A-Za-z_][A-Za-z0-9_]{0,30}$/.test(d.name)) throw new ExprError(`Bad parameter name “${d.name}”`);
    out[d.name] = evaluate(d.value, out);
  }
  return out;
}
