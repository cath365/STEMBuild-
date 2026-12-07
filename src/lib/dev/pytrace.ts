// A step-through debugger for Python: the program really runs in Pyodide under sys.settrace, which
// records every line executed with the variables at that moment and the output so far. The page
// then lets you step forwards and backwards through that recording.

export type TraceStep = { line: number; event: "line" | "return" | "exception"; func: string; depth: number; vars: Record<string, string>; out: string; ret?: string; error?: string };
export type Trace = { steps: TraceStep[]; truncated: boolean; error?: string; out: string };
export const MAX_STEPS = 1500;

export const DEBUG_SAMPLES: { id: string; title: string; code: string }[] = [
  { id: "loop", title: "A loop that adds up", code: "readings = [21, 23, 22, 30]\ntotal = 0\nfor r in readings:\n    total = total + r\naverage = total / len(readings)\nprint('average', average)\n" },
  { id: "func", title: "Calling a function", code: "def to_fahrenheit(c):\n    f = c * 9 / 5 + 32\n    return f\n\nfor c in [0, 25, 100]:\n    print(c, '->', to_fahrenheit(c))\n" },
  { id: "bug", title: "Find the bug (largest value)", code: "def largest(values):\n    best = 0\n    for v in values:\n        if v > best:\n            best = v\n    return best\n\n# Night temperatures in °C: the answer should be -2\nprint(largest([-5, -2, -9]))\n" },
  { id: "recursion", title: "Recursion", code: "def factorial(n):\n    if n <= 1:\n        return 1\n    return n * factorial(n - 1)\n\nprint(factorial(4))\n" },
];

export function traceHarness(code: string): string {
  return `
import sys, json, io, contextlib
_src = ${JSON.stringify(code)}
_steps = []
_buf = io.StringIO()
_truncated = False
_MAX = ${MAX_STEPS}
def _show(v):
    try:
        s = repr(v)
    except Exception:
        s = '<unprintable>'
    return s if len(s) <= 120 else s[:117] + '...'
def _vars(frame):
    return {k: _show(v) for k, v in frame.f_locals.items() if not k.startswith('__') and not callable(v) and type(v).__name__ != 'module'}
def _depth(frame):
    d = 0
    f = frame
    while f is not None and f.f_code.co_filename == '<program>':
        d += 1
        f = f.f_back
    return d - 1
class _Stop(Exception):
    pass
def _tracer(frame, event, arg):
    global _truncated
    if frame.f_code.co_filename != '<program>':
        return _tracer
    if len(_steps) >= _MAX:
        _truncated = True
        raise _Stop()
    name = frame.f_code.co_name
    step = {'line': frame.f_lineno, 'event': event, 'func': '(main)' if name == '<module>' else name, 'depth': _depth(frame), 'vars': _vars(frame), 'out': _buf.getvalue()}
    if event == 'line':
        _steps.append(step)
    elif event == 'return':
        step['ret'] = _show(arg)
        _steps.append(step)
    elif event == 'exception':
        step['error'] = arg[0].__name__ + ': ' + str(arg[1])
        _steps.append(step)
    return _tracer
_error = None
_g = {'__name__': '__main__'}
try:
    _code = compile(_src, '<program>', 'exec')
    with contextlib.redirect_stdout(_buf):
        sys.settrace(_tracer)
        try:
            exec(_code, _g)
        finally:
            sys.settrace(None)
except _Stop:
    pass
except SyntaxError as e:
    _error = 'SyntaxError: ' + str(e.msg) + ' (line ' + str(e.lineno) + ')'
except Exception as e:
    _error = type(e).__name__ + ': ' + str(e)
json.dumps({'steps': _steps, 'truncated': _truncated, 'error': _error, 'out': _buf.getvalue()})
`;
}
