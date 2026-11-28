/* Quillix Note math solver: safe recursive-descent evaluator (no eval). Global: MathSolver.
   Handles + - * / ^ %, parentheses, factorial, degrees, constants and common functions. */
const MathSolver = (() => {
  const FN = {
    sqrt: Math.sqrt, cbrt: Math.cbrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
    sinh: Math.sinh, cosh: Math.cosh, tanh: Math.tanh, ln: Math.log, log: Math.log10, log10: Math.log10, log2: Math.log2, exp: Math.exp,
    abs: Math.abs, floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max, pow: Math.pow,
  };
  const CONST = { pi: Math.PI, e: Math.E, tau: Math.PI * 2 };

  function normalise(s) {
    return s.replace(/ /g, ' ')
      .replace(/(\d)\s*[x×]\s*(?=[\d(.])/gi, '$1*').replace(/[×·∙]/g, '*').replace(/[÷]/g, '/').replace(/[−–—]/g, '-')
      .replace(/\*\*/g, '^').replace(/π/g, 'pi').replace(/√\s*\(/g, 'sqrt(').replace(/√\s*([\d.]+)/g, 'sqrt($1)')
      .replace(/²/g, '^2').replace(/³/g, '^3')
      .replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  }

  function tokenize(src) {
    const t = []; let i = 0;
    while (i < src.length) {
      const c = src[i];
      if (/\s/.test(c)) { i++; continue; }
      let m;
      if ((m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(src.slice(i)))) {
        // do not swallow the constant e: "2e" is 2*e, only treat e as exponent when digits follow
        t.push({ k: 'num', v: parseFloat(m[0]) }); i += m[0].length; continue;
      }
      if ((m = /^[a-z][a-z0-9]*/i.exec(src.slice(i)))) { t.push({ k: 'name', v: m[0].toLowerCase() }); i += m[0].length; continue; }
      if ('+-*/^%(),!°'.includes(c)) { t.push({ k: 'op', v: c }); i++; continue; }
      throw new Error('bad char');
    }
    return t;
  }

  function parse(src) {
    if (src.length > 200) throw new Error('too long');
    const toks = tokenize(normalise(src)); let p = 0, ops = 0;
    const peek = () => toks[p], isOp = v => toks[p] && toks[p].k === 'op' && toks[p].v === v;
    const startsOperand = tk => tk && (tk.k === 'num' || tk.k === 'name' || (tk.k === 'op' && tk.v === '('));

    function expr() { let v = term(); while (isOp('+') || isOp('-')) { const o = toks[p++].v; ops++; const r = term(); v = o === '+' ? v + r : v - r; } return v; }
    function term() {
      let v = unary();
      for (;;) {
        if (isOp('*') || isOp('/')) { const o = toks[p++].v; ops++; const r = unary(); v = o === '*' ? v * r : v / r; }
        else if (isOp('%') && startsOperand(toks[p + 1])) { p++; ops++; const r = unary(); v = v % r; }
        else if (peek() && (peek().k === 'name' || isOp('(')) && prevWasValue()) { ops++; v *= unary(); }   // 2pi, 2(3+4), (1+2)(3+4)
        else break;
      }
      return v;
    }
    const prevWasValue = () => { const q = toks[p - 1]; return q && (q.k === 'num' || (q.k === 'op' && (q.v === ')' || q.v === '!' || q.v === '°' || q.v === '%')) || q.k === 'name'); };
    function unary() { if (isOp('-')) { p++; return -unary(); } if (isOp('+')) { p++; return unary(); } return power(); }
    function power() { const b = postfix(); if (isOp('^')) { p++; ops++; return Math.pow(b, unary()); } return b; }
    function postfix() {
      let v = primary();
      for (;;) {
        if (isOp('!')) { p++; ops++; v = fact(v); }
        else if (isOp('°')) { p++; ops++; v = v * Math.PI / 180; }
        else if (isOp('%') && !startsOperand(toks[p + 1])) { p++; ops++; v = v / 100; }
        else break;
      }
      return v;
    }
    function fact(n) { if (!Number.isInteger(n) || n < 0 || n > 170) throw new Error('factorial'); let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; }
    function primary() {
      const tk = toks[p++]; if (!tk) throw new Error('unexpected end');
      if (tk.k === 'num') return tk.v;
      if (tk.k === 'op' && tk.v === '(') { const v = expr(); if (!isOp(')')) throw new Error('missing )'); p++; return v; }
      if (tk.k === 'name') {
        if (FN[tk.v]) {
          if (!isOp('(')) throw new Error('fn needs ('); p++; const a = [expr()]; while (isOp(',')) { p++; a.push(expr()); }
          if (!isOp(')')) throw new Error('missing )'); p++; ops++; return FN[tk.v](...a);
        }
        if (tk.v in CONST) return CONST[tk.v];
      }
      throw new Error('unexpected ' + (tk.v));
    }
    const v = expr();
    if (p !== toks.length) throw new Error('trailing');
    return { value: v, mathy: ops > 0 };
  }

  function format(v) {
    if (!isFinite(v)) return null;
    if (v !== 0 && (Math.abs(v) >= 1e15 || Math.abs(v) < 1e-9)) return v.toExponential(6).replace(/\.?0+e/, 'e');
    return String(Number(v.toPrecision(12)));
  }

  /* Returns {text, value} or null. Needs at least one operator or function so plain numbers are left alone. */
  function evaluate(src) {
    try { const r = parse(src.trim()); const f = format(r.value); return r.mathy && f != null ? { text: f, value: r.value } : null; } catch (e) { return null; }
  }
  /* For "12*3=": find the longest tail of the line before "=" that is a valid expression. */
  function solveLine(line) {
    const m = /^(.*?)=\s*$/.exec(line); if (!m) return null;
    const body = m[1].slice(-120);
    for (let i = 0; i < body.length; i++) {
      if (!/[\d(.√π\-+a-z]/i.test(body[i])) continue;
      if (i > 0 && /[a-z0-9.]/i.test(body[i - 1]) && /[a-z0-9.]/i.test(body[i])) continue;   // do not start mid-word or mid-number
      const prev = body.slice(0, i).trimEnd().slice(-1);
      if (prev && '+-*/^(%×÷−.,'.includes(prev)) continue;   // never drop an operator or bracket that belongs to the expression
      const r = evaluate(body.slice(i)); if (r) return r;
    }
    return null;
  }
  return { evaluate, solveLine, format, parse };
})();
if (typeof module !== 'undefined') module.exports = MathSolver;
