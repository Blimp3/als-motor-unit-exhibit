// Soma engine: the checking mode for shaders. Off by default: nothing in the engine, the film or the app imports this file, only tests do (tests/cards.js).
//
// Some GLSL calculations have no defined result: pow() of a negative number, sqrt(-1.), normalize(vec3(0)), smoothstep(b, a, x) with b > a, a division by zero.
// Others are only defined while neighbouring pixels run the same code: dFdx, fwidth, bump() and texture() with smaller copies, inside an if or after a discard.
// One graphics driver returns something harmless, the next one returns "not a number" or an old register, and the picture gets black patches there and nowhere else.
//
//   const E = new CheckedEngine(canvas, opts)     a normal Engine. Every draw is repeated into a hidden picture that only notes which calculation went wrong
//   await E.look(() => film.renderAt(t, ...), t)  draw as always and collect what went wrong. It returns the number of places, E.found has all of them
//   E.found                                       Map: number of the place -> { site, n: pixels or points, t: first time, at: [x, y] }
//   flow(vs or fs source)                         no drawing: finds derivatives in branches, reversed limits written as numbers, values read before they are set
//   harsh(gl)                                     draws like an unforgiving driver: every undefined result really becomes "not a number", on any computer
import { Engine } from './engine.js';
import { Program } from './gl.js';

// ---- a small GLSL reader: comments, #define, #if, tokens -------------------------------------------------------------------------------------------------
const TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\\\n|\n|[ \t\r]+|#|[A-Za-z_]\w*|0[xX][0-9a-fA-F]+[uU]?|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[uUfF]?|<<=|>>=|[-+*\/%=<>!&|^]=|&&|\|\||\^\^|<<|>>|\+\+|--|[\s\S]/g;
const word = /^[A-Za-z_]/, digit = /^\.?\d/, blank = s => /^(\s|\/\/|\/\*|\\\n)/.test(s);
/** Read one list of tokens and answer without comments and with every macro written out. Lines that start with # and stay (version) come first. */
export function read(src) {
  const raw = src.match(TOKEN).filter(s => s === '\n' || !blank(s)), lines = [[]]; for (const s of raw) if (s === '\n') lines.push([]); else lines[lines.length - 1].push(s);
  const def = new Map(), out = [], head = [], on = [];
  const args = (L, i) => { const A = [[]]; let d = 0; for (; i < L.length; i++) { const s = L[i]; if (s === '(' && d++ === 0) continue; if (s === ')' && --d === 0) return [A, i]; if (s === ',' && d === 1) A.push([]); else A[A.length - 1].push(s); } return null; };
  const expand = (L, hide = []) => { const o = []; for (let i = 0; i < L.length; i++) { const s = L[i], m = def.get(s); if (!m || hide.includes(s)) { o.push(s); continue; } if (!m.par) { o.push(...expand(m.body, [...hide, s])); continue; } const a = L[i + 1] === '(' && args(L, i + 1); if (!a) { o.push(s); continue; } const val = a[0].map(x => expand(x, hide)); o.push(...expand(m.body.flatMap(b => { const k = m.par.indexOf(b); return k < 0 ? [b] : val[k]; }), [...hide, s])); i = a[1]; } return o; };
  const truth = L => { const e = expand(L.join(' ').replace(/defined\s*\(?\s*(\w+)\s*\)?/g, (_, n) => def.has(n) ? 1 : 0).split(/\s+/)).map(s => word.test(s) ? '0' : s).join(' '); if (!/^[\d\s!&|()<>=+*\/-]*$/.test(e)) throw new Error('cannot read #if ' + e); return !!Function('return ' + e)(); };
  let flat = []; const flush = () => { if (flat.length) out.push(...expand(flat)); flat = []; };
  for (const L of lines) {
    if (L[0] !== '#') { if (on.every(x => x.now)) flat.push(...L); continue; } flush(); const [, k, ...r] = L, up = on.slice(0, -1).every(x => x.now), top = on[on.length - 1];
    if (k === 'ifdef' || k === 'ifndef' || k === 'if') { const v = k === 'if' ? on.every(x => x.now) && truth(r) : def.has(r[0]) === (k === 'ifdef'); on.push({ now: v, was: v }); }
    else if (k === 'elif') { const v = up && !top.was && truth(r); top.now = v; top.was ||= v; } else if (k === 'else') { top.now = !top.was; top.was = true; } else if (k === 'endif') on.pop();
    else if (!on.every(x => x.now)) continue; else if (k === 'define') { const n = r[0], line = src.slice(0); if (new RegExp('#\\s*define\\s+' + n + '\\(').test(line)) { const [a, e] = args(r, 1); def.set(n, { par: a.map(x => x[0]), body: r.slice(e + 1) }); } else def.set(n, { body: r.slice(1) }); }
    else if (k === 'undef') def.delete(r[0]); else head.push('#' + [k, ...r].join(' ').replace(/ : /, ':'));
  }
  flush(); return { head, T: out };
}
const shut = { '(': ')', '[': ']', '{': '}' };
/** Index of the bracket that closes the one at i. */
const close = (T, i) => { let d = 0; for (let k = i; k < T.length; k++) { if (T[k] in shut) d++; else if (T[k] === ')' || T[k] === ']' || T[k] === '}') { if (--d === 0) return k; } } throw new Error('bracket not closed: ' + T.slice(i, i + 20).join(' ')); };
/** Cut [i, j) at every `by` that is not inside brackets. */
const cut = (T, i, j, by = ',') => { const o = []; let a = i; for (let k = i; k < j; k++) { if (T[k] in shut) k = close(T, k); else if (T[k] === by) { o.push([a, k]); a = k + 1; } } o.push([a, j]); return o; };
const text = (T, i, j) => { let s = ''; for (let k = i; k < j; k++) { const a = T[k - 1], b = T[k]; s += k > i && (/\w$/.test(a) && /^\w/.test(b) || /^[-+]/.test(b) && /[-+]$/.test(a)) ? ' ' + b : b; } return s; };
const number = (T, i, j) => { const s = T.slice(i, j).join(''); return /^-?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?[fF]?$/.test(s) ? parseFloat(s) : NaN; };
const TYPES = 'void bool int uint float vec2 vec3 vec4 bvec2 bvec3 bvec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 mat2 mat3 mat4', QUAL = new Set('const in out inout highp mediump lowp flat smooth uniform centroid layout invariant'.split(' '));

/** The parts of a shader: functions, uniforms, what comes in and what goes out. */
function parts(T) {
  const F = [], U = new Map(), IN = new Set(), OUT = [], CONST = new Set(), types = new Set(TYPES.split(' ')), top = [];
  for (let i = 0; i < T.length;) {
    if (T[i] === ';') { i++; continue; } let k = i, names = []; if (T[i] === 'struct') types.add(T[i + 1]);
    while (T[k] !== ';' && T[k] !== '{' && T[k] !== undefined) { if (T[k] === '(' || T[k] === '[') k = close(T, k); k++; }
    if (T[k] === '{' && T[i] !== 'struct') { let p = i; while (T[p] !== '(') p++; const e = close(T, k), q = close(T, p); F.push({ name: T[p - 1], type: T[p - 2], par: T[p + 1] === ')' || T[p + 1] === 'void' && T[p + 2] === ')' ? [] : cut(T, p + 1, q).map(([a, b]) => { const w = T.slice(a, b), n = w.findIndex(x => !QUAL.has(x)); return { type: w[n], name: w[n + 1], out: w.includes('out'), inout: w.includes('inout') }; }), a: k, b: e, i }); i = e + 1; continue; }
    if (T[k] === '{') k = close(T, k) + 1; while (T[k] !== ';') k++; let s = i; if (T[s] === 'layout') s = close(T, s + 1) + 1; const q = []; while (QUAL.has(T[s])) q.push(T[s++]);
    if (T[i] !== 'struct' && T[i] !== 'precision') for (const [a, b] of cut(T, s + 1, k)) { names.push(T[a]); const n = T[a + 1] === '[' ? number(T, a + 2, close(T, a + 1)) : 0; if (q.includes('uniform')) U.set(T[a], { type: T[s], n }); else if (q.includes('in')) IN.add(T[a]); else if (q.includes('out')) OUT.push([T[s], T[a]]); else if (q.includes('const')) CONST.add(T[a]); }
    top.push({ i, k, s, q, names }); i = k + 1;
  }
  return { F, U, IN, OUT, CONST, types, top };
}

// ---- part one: what can be seen without drawing ------------------------------------------------------------------------------------------------------------
const DERIV = new Set(['dFdx', 'dFdy', 'fwidth']), BUILTIN_IN = new Set(['gl_FragCoord', 'gl_FrontFacing', 'gl_PointCoord', 'gl_VertexID', 'gl_InstanceID']);
/** Pictures without smaller copies: it does not matter which pixels ask for them (engine.js and gl.js make them with one level). */
const ONE_LEVEL = new Set(['uCol', 'uNd', 'uAo', 'uShadow', 'uAcc', 'uBloom', 'uOver']);
const REV = new Set(['smoothstep', 'clamp']);

/** Faults that the text alone shows. Returns [{ kind, fn, text }]. deferred: names of statements the engine turns into a mark, so they end nothing. */
export function flow(src) {
  const { T } = read(src), P = parts(T), by = new Map(), bad = [], seen = new Set(); for (const f of P.F) by.set(f.name, [...by.get(f.name) || [], f]);
  const trail = [], say = (kind, fn, i, j) => { const up = trail.length > 1 && fn !== 'main' && kind[0] === 'd' ? trail[trail.length - 1] : null, s = (up ? up + '  >  ' : '') + text(T, i, Math.min(j, i + 60)), k = kind + fn + s; if (!seen.has(k)) { seen.add(k); bad.push({ kind, fn, text: s }); } };
  let killed = false;                                                     // a pixel-dependent discard has happened: from here on neighbours may be gone
  const call = (f, uni, div) => {
    const V = new Map(), unset = new Set(); f.par.forEach((p, k) => { V.set(p.name, uni[k]); if (p.out) unset.add(p.name); }); let left = false, ret = true;
    const known = n => V.has(n) ? V.get(n) : P.U.has(n) || P.CONST.has(n) ? true : !(P.IN.has(n) || BUILTIN_IN.has(n) || P.top.some(t => t.names.includes(n)));
    /** Walk an expression. Returns true when all pixels get the same value. */
    const ex = (i, j, d) => {
      if (i >= j) return true; const c = cut(T, i, j); if (c.length > 1) return c.map(([a, b]) => ex(a, b, d)).every(Boolean);
      for (let k = i; k < j; k++) { if (T[k] in shut) { k = close(T, k); continue; } if (/^([-+*\/%&|^]|<<|>>)?=$/.test(T[k])) { const r = ex(k + 1, j, d), b = T[i]; if (T[k] !== '=') ex(i, k, d); else for (let q = i + 1; q < k; q++) if (T[q] === '[') { ex(q + 1, close(T, q), d); q = close(T, q); } if (word.test(b)) { V.set(b, r && !d && !left && (k === i + 1 && T[k] === '=' || known(b))); unset.delete(b); } return r; } }
      for (let k = i; k < j; k++) { if (T[k] in shut) { k = close(T, k); continue; } if (T[k] === '?') { let e = 0, m = k + 1; for (; m < j; m++) { if (T[m] in shut) { m = close(T, m); continue; } if (T[m] === '?') e++; else if (T[m] === ':' && e-- === 0) break; } const q = ex(i, k, d), a = ex(k + 1, m, d || !q), b = ex(m + 1, j, d || !q); return q && a && b; } }
      for (const op of ['||', '&&']) { const c2 = cut(T, i, j, op); if (c2.length > 1) { let u = true; for (const [a, b] of c2) u = ex(a, b, d || !u) && u; return u; } }
      let u = true; for (let k = i; k < j; k++) {
        const s = T[k]; if (s === '(' || s === '[') { const e = close(T, k); if (!ex(k + 1, e, d)) u = false; k = e; continue; } if (!word.test(s) || T[k - 1] === '.') continue;
        if (T[k + 1] === '(') {
          const e = close(T, k + 1), A = T[k + 2] === ')' ? [] : cut(T, k + 2, e), f2 = by.get(s); let g = f2 && (f2.length > 1 ? f2.filter(x => x.par.length === A.length) : f2); g = g?.length ? g : f2;
          const au = A.map(([a, b], q) => { const p = g?.[0].par[q]; if (p?.out) { unset.delete(T[a]); return true; } const r = ex(a, b, d); return r; }), all = au.every(Boolean);
          if ((DERIV.has(s) || s === 'texture' && !ONE_LEVEL.has(T[k + 2])) && (d || left || killed)) say('derivative where neighbouring pixels may be missing', f.name, k, e + 1);
          if (REV.has(s) && A.length === 3) { const [lo, hi] = s === 'clamp' ? [A[1], A[2]] : [A[0], A[1]], a = number(T, ...lo), b = number(T, ...hi); if (a > b || s === 'smoothstep' && a === b) say('limits the wrong way round', f.name, k, e + 1); }
          if (g) { let r = all; trail.push(f.name + ': ' + text(T, k, Math.min(e + 1, k + 60))); for (const x of g) r = call(x, au, d || left) && r; trail.pop(); u = u && r; g[0].par.forEach((p, q) => { if ((p.out || p.inout) && A[q]) V.set(T[A[q][0]], all && r && !d && !left); }); } else if (!all) u = false;
          k = e; continue;
        }
        if (P.types.has(s)) continue; if (unset.has(s)) { say('read before it is set', f.name, Math.max(i, k - 8), k + 8); unset.delete(s); } if (!known(s)) u = false;
      } return u;
    };
    /** Walk the statement at i, return the index after it. d = not all pixels come here. */
    const st = (i, d) => {
      const s = T[i], end = () => { let k = i; while (T[k] !== ';') { if (T[k] in shut) k = close(T, k); k++; } return k; }; d = d || left;
      if (s === ';') return i + 1; if (s === '{') { const e = close(T, i); for (let k = i + 1; k < e;) k = st(k, d); return e + 1; }
      if (s === 'if') { const e = close(T, i + 1), u = ex(i + 2, e, d), was = new Set(unset); let k = st(e + 1, d || !u); const one = new Set(unset); unset.clear(); for (const n of was) unset.add(n); if (T[k] === 'else') k = st(k + 1, d || !u); for (const n of one) unset.add(n); return k; }
      if (s === 'for' || s === 'while') { const e = close(T, i + 1), h = s === 'for' ? cut(T, i + 2, e, ';') : [[i + 2, e]], was = left; if (s === 'for') decl(h[0][0], h[0][1], d); let k; for (let q = 0; q < 2; q++) { const u = h[s === 'for' ? 1 : 0], v = ex(u[0], u[1], d); left = was; k = st(e + 1, d || !v); if (s === 'for') ex(h[2][0], h[2][1], d || !v); } left = was; return k; }
      if (s === 'do') { const k = st(i + 1, d), e = close(T, k + 1); ex(k + 2, e, d); return e + 2; }
      const e = end(); if (s === 'return') { if (!ex(i + 1, e, d)) ret = false; if (d) left = true; } else if (s === 'break' || s === 'continue') { if (d) left = true; } else if (s === 'discard') { if (d) killed = true; } else decl(i, e, d); return e + 1;
    };
    const decl = (i, e, d) => { let k = i, c = false; while (QUAL.has(T[k])) c = T[k++] === 'const' || c; if (!P.types.has(T[k]) || !word.test(T[k + 1] || '')) return ex(i, e, d); if (T[k + 1] === '(' ) return ex(i, e, d); for (const [a, b] of cut(T, k + 1, e)) { let q = a + 1; if (T[q] === '[') q = close(T, q) + 1; if (T[q] === '=') { const u = ex(q + 1, b, d); V.set(T[a], u && !d); unset.delete(T[a]); } else { V.set(T[a], true); unset.add(T[a]); } } };
    for (let k = f.a + 1; k < f.b;) k = st(k, div);
    for (const p of f.par) if (p.out && unset.has(p.name)) say('out value never set', f.name, f.i, f.a); return ret;
  };
  const m = by.get('main')?.[0]; if (m) call(m, [], false); return bad;
}

// ---- part two: what only shows while drawing ----------------------------------------------------------------------------------------------------------------
const GEN = ['float', 'vec2', 'vec3', 'vec4'], AX = 'xyzw';
/** The same calculation with a look at its arguments. c = the note (one number in one of four channels). MODE 0: note it and go on with a sane value. MODE 1: return "not a number", as an unforgiving driver may. */
const watch = (harshly, pixel) => {
  const each = (t, f) => t === 'float' ? f('') : `${t}(${[...AX.slice(0, +t[3])].map(a => f('.' + a)).join(',')})`, any = (t, f) => t === 'float' ? f('') : [...AX.slice(0, +t[3])].map(a => f('.' + a)).join('||');
  let s = `vec4 ckv=vec4(0);bool ckgone=false;\nvoid ckm(bool b,vec4 c){if(b)ckv=max(ckv,c);}\nbool ckn(float x){return (floatBitsToUint(x)&0x7fffffffu)>0x7f800000u;}\nbool cki(float x){return (floatBitsToUint(x)&0x7f800000u)==0x7f800000u;}\nuniform float ckNaN;\n${harshly && pixel ? 'float ckpart=0.;float ckedge(bool b){float f=float(b);return abs(dFdx(f))+abs(dFdy(f));}\nuniform float ckZero;bool ckif(bool b){float e=ckedge(b);ckpart+=e;return float(b)+e*ckZero>.5;}\nfloat ckd(){return ckpart+ckedge(ckgone)>0.?ckNaN:0.;}\n' : ''}`;
  const one = (name, bad, good, sane) => { s += `float ck_${name}(float x,vec4 c){bool b=${bad};ckm(b,c);return b?${harshly ? 'ckNaN' : sane}:${good};}\n`; for (const t of GEN.slice(1)) s += `${t} ck_${name}(${t} x,vec4 c){return ${each(t, a => `ck_${name}(x${a},c)`)};}\n`; };
  const two = (name, bad, good, sane) => { s += `float ck_${name}(float x,float y,vec4 c){bool b=${bad};ckm(b,c);return b?${harshly ? 'ckNaN' : sane}:${good};}\n`; for (const t of GEN.slice(1)) s += `${t} ck_${name}(${t} x,${t} y,vec4 c){return ${each(t, a => `ck_${name}(x${a},y${a},c)`)};}\n${name === 'mod' ? `${t} ck_mod(${t} x,float y,vec4 c){return ck_mod(x,${t}(y),c);}\n` : ''}`; };
  s += 'float ckpow(float x,float y){float r=pow(abs(x),y);if(x==0.)return y==0.?1.:0.;if(fract(y)!=0.)return 0.;return mod(abs(y),2.)>.5?-r:r;}\n';
  two('pow', 'x<0.||(x==0.&&y<=0.)||ckn(x)||ckn(y)', 'pow(x,y)', 'ckpow(x,y)'); two('mod', 'y==0.||ckn(x)||ckn(y)', 'mod(x,y)', '0.'); two('atan', '(x==0.&&y==0.)||ckn(x)||ckn(y)', 'atan(x,y)', '0.');
  one('sqrt', '!(x>=0.)||ckn(x)', 'sqrt(x)', '0.'); one('inversesqrt', '!(x>0.)||ckn(x)', 'inversesqrt(x)', '0.'); one('log', '!(x>0.)||ckn(x)', 'log(x)', '0.'); one('log2', '!(x>0.)||ckn(x)', 'log2(x)', '0.');
  one('asin', '!(abs(x)<=1.)||ckn(x)', 'asin(x)', 'asin(clamp(x,-1.,1.))'); one('acos', '!(abs(x)<=1.)||ckn(x)', 'acos(x)', 'acos(clamp(x,-1.,1.))'); one('exp', '!(x<88.)||ckn(x)', 'exp(x)', '1e30'); one('exp2', '!(x<127.)||ckn(x)', 'exp2(x)', '1e30');
  for (const t of GEN) {
    s += `${t} ck_normalize(${t} x,vec4 c){float d=dot(x,x);bool b=!(d>0.)||cki(d);ckm(b,c);return b?${harshly ? `${t}(ckNaN)` : `x*0.`}:normalize(x);}\n`;
    s += `${t} ck_smoothstep(${t} a,${t} b,${t} x,vec4 c){bool n=${any(t, q => `!(a${q}<b${q})||ckn(x${q})`)};ckm(n,c);return ${harshly ? `n?${t}(ckNaN):` : ''}smoothstep(a,b,x);}\n${t} ck_clamp(${t} x,${t} a,${t} b,vec4 c){bool n=${any(t, q => `!(a${q}<=b${q})||ckn(x${q})`)};ckm(n,c);return ${harshly ? `n?${t}(ckNaN):` : ''}clamp(x,a,b);}\n`;
    if (t !== 'float') s += `${t} ck_smoothstep(float a,float b,${t} x,vec4 c){return ck_smoothstep(${t}(a),${t}(b),x,c);}\n${t} ck_clamp(${t} x,float a,float b,vec4 c){return ck_clamp(x,${t}(a),${t}(b),c);}\n`;
    s += `${t} ck_den(${t} x,vec4 c){ckm(${any(t, q => `x${q}==0.||ckn(x${q})`)},c);return x;}\nbool ck_not(${t} x){return ${any(t, q => `cki(x${q})`)};}\n`;
  }
  for (const [t, n] of [['int', 1], ['uint', 1], ['ivec2', 2], ['ivec3', 3]]) s += `${t} ck_den(${t} x,vec4 c){ckm(${n === 1 ? (t === 'uint' ? 'x==0u' : 'x==0') : `any(equal(x,${t}(0)))`},c);return x;}\n`;
  s += `int ck_int(float x,vec4 c){ckm(!(abs(x)<2147483000.)||ckn(x),c);return int(x);}\nint ck_int(int x,vec4 c){return x;}\nint ck_int(uint x,vec4 c){return int(x);}\nint ck_int(bool x,vec4 c){return int(x);}\nuint ck_uint(float x,vec4 c){ckm(!(x>=0.&&x<4294967000.)||ckn(x),c);return uint(x);}\nuint ck_uint(int x,vec4 c){return uint(x);}\nuint ck_uint(uint x,vec4 c){return x;}\nint ck_at(int i,int n,vec4 c){ckm(i<0||i>=n,c);return clamp(i,0,n-1);}\n`;
  return s;
};
const CALLS = new Set('pow mod sqrt inversesqrt log log2 asin acos exp exp2 normalize smoothstep clamp int uint'.split(' ')), SAFE = new Set('max abs fract length distance clamp exp exp2 smoothstep'.split(' '));
/** Is this first argument always 0 or more, as far as the text shows? */
const plus = (T, i, j) => { const n = number(T, i, j); if (n >= 0) return true; if (!word.test(T[i]) || T[i + 1] !== '(' || close(T, i + 1) !== j - 1) return false; if (T[i] === 'max') return cut(T, i + 2, j - 1).some(([a, b]) => number(T, a, b) >= 0); if (T[i] === 'clamp') return number(T, ...cut(T, i + 2, j - 1)[1]) >= 0; return SAFE.has(T[i]); };

/** Rewrite one shader. sites: list that numbers every place. Returns the text of all declarations and functions; main is called ckmain. */
function rewrite(src, { sites, label, stage, harshly = false, only = null }) {
  const { head, T } = read(src), P = parts(T), arrays = new Map([...P.U].filter(([, u]) => u.n).map(([k, u]) => [k, u.n])); let fn = '', nif = 0;
  const der = new Set(DERIV), wants = n => !only || only.includes(n); if (harshly) for (let go = true; go;) { go = false; for (const f of P.F) if (!der.has(f.name) && T.slice(f.a, f.b).some(x => der.has(x))) { der.add(f.name); go = true; } }
  const past = i => { if (T[i] === '{') return close(T, i) + 1; if (T[i] === 'if') { const k = past(close(T, i + 1) + 1); return T[k] === 'else' ? past(k + 1) : k; } if (T[i] === 'for' || T[i] === 'while') return past(close(T, i + 1) + 1); while (T[i] !== ';') { if (T[i] in shut) i = close(T, i); i++; } return i + 1; };
  const note = (what, i, j) => { const id = sites.push({ label, stage, fn, what, text: text(T, i, Math.min(j, i + 70)) }); return `vec4(${[0, 1, 2, 3].map(k => id % 4 === k ? id + '.' : '0.').join(',')})`; };
  const em = (i, j) => {
    let o = ''; const put = s => { if (o && /\w$/.test(o) && /^\w/.test(s)) o += ' '; if (/[-+]$/.test(o) && /^[-+]/.test(s)) o += ' '; o += s; };
    for (let k = i; k < j; k++) {
      const s = T[k];
      if (s === 'const') { let e = k; while (T[e] !== ';') { if (T[e] in shut) e = close(T, e); e++; } put(text(T, k, e)); k = e - 1; continue; }
      if (s === 'discard') { put('{ckgone=true;}'); k++; continue; }
      if (harshly && stage === 'pixel' && wants('derivative')) {
        if (s === 'if') { const e = close(T, k + 1), z = past(k); if (T.slice(e, z).some(x => der.has(x))) { const m = past(e + 1), n = nif++; put(`{float ckp${n}=ckpart;if(ckif(${em(k + 2, e)})){${em(e + 1, m)}}${T[m] === 'else' ? `else{${em(m + 1, z)}}` : ''}ckpart=ckp${n};}`); k = z - 1; continue; } }
        if (DERIV.has(s)) { const e = close(T, k + 1); put(`(${s}(${em(k + 2, e)})+ckd())`); k = e; continue; }
      }
      if (word.test(s) && T[k + 1] === '(' && T[k - 1] !== '.') {
        const e = close(T, k + 1), A = T[k + 2] === ')' ? [] : cut(T, k + 2, e), rest = () => A.map(([a, b]) => em(a, b)).join(','); let want = (CALLS.has(s) || s === 'atan' && A.length === 2) && wants(s);
        if (s === 'pow' && plus(T, ...A[0]) && number(T, ...A[1]) > 0 || s === 'sqrt' && plus(T, ...A[0])) want = false;
        if (s === 'smoothstep' || s === 'clamp') { const [x, y] = s === 'clamp' ? [A[1], A[2]] : [A[0], A[1]]; if (number(T, ...x) < number(T, ...y)) want = false; }
        if (s === 'mod' && number(T, ...A[1]) || (s === 'int' || s === 'uint') && !isNaN(number(T, ...A[0]))) want = false;
        put(want ? `ck_${s}(${rest()},${note(s, k, e + 1)})` : `${s}(${rest()})`); k = e; continue;
      }
      if (word.test(s) && arrays.has(s) && T[k + 1] === '[' && !harshly) { const e = close(T, k + 1); put(isNaN(number(T, k + 2, e)) ? `${s}[ck_at(${em(k + 2, e)},${arrays.get(s)},${note('index', k, e + 1)})]` : text(T, k, e + 1)); k = e; continue; }
      if ((s === '/' || s === '%') && !harshly) { let a = k + 1, e = a; while (/^[-+~!]$/.test(T[e])) e++; if (T[e] === '(' || T[e + 1] === '(') e = close(T, T[e] === '(' ? e : e + 1); e++; while (T[e] === '.' || T[e] === '[') e = T[e] === '.' ? e + 2 : close(T, e) + 1; const v = number(T, a, e); if (v || T.slice(a, e).every(x => !word.test(x))) put(s + text(T, a, e)); else put(`${s}ck_den(${em(a, e)},${note('division', Math.max(i, k - 6), e)})`); k = e - 1; continue; }
      if ((s === '/=' || s === '%=') && !harshly) { let e = k + 1; while (e < j && T[e] !== ';' && T[e] !== ',' && T[e] !== ')') { if (T[e] in shut) e = close(T, e); e++; } put(number(T, k + 1, e) ? s + text(T, k + 1, e) : `${s}ck_den(${em(k + 1, e)},${note('division', Math.max(i, k - 6), e)})`); k = e - 1; continue; }
      put(s);
    } return o;
  };
  let body = '', done = 0; const blocks = [...P.F.map(f => ({ i: f.i, f })), ...P.top.map(t => ({ i: t.i, t }))].sort((a, b) => a.i - b.i);
  for (const { f, t } of blocks) {
    if (t) { const o = t.q.includes('out') && (stage === 'pixel'); body += (o && !harshly ? T[t.s] + ' ' + t.names.join(',') : text(T, t.i, t.k)) + ';\n'; continue; }
    if (!done++) body += watch(harshly, stage === 'pixel'); fn = f.name; body += text(T, f.i, f.a).replace(/\bmain\b/, 'ckmain') + '{' + em(f.a + 1, f.b) + '}\n';
  }
  return { head, body, P, T, note: (what, t) => { const id = sites.push({ label, stage, fn: 'main', what, text: t }); return `vec4(${[0, 1, 2, 3].map(k => id % 4 === k ? id + '.' : '0.').join(',')})`; } };
}

/** Pixel shader that draws nothing but notes. A pixel that is thrown away still notes: whether it is thrown away may hang on the very value that is undefined. */
function pixelNotes(fs, sites, label) {
  const r = rewrite(fs, { sites, label, stage: 'pixel' }), look = r.P.OUT.filter(([, n]) => r.T.some((s, k) => s === n && r.T[k + 1] === '=')).map(([, n]) => `ckm(!ckgone&&${r.P.U.has('uPass') ? 'uPass<.5&&' : ''}ck_not(${n}),${r.note('result', n + ' is not a finite number')});`).join('');
  return `${r.head.join('\n')}\nprecision highp float;precision highp int;precision highp sampler2DShadow;\nlayout(location=0) out vec4 ckOut;\n${r.body.replace(/precision[^;]+;/g, '')}void main(){ckmain();${look}ckOut=ckv;}`;
}
/** Vertex shader that puts one dot per faulty point on a small board, wherever the point lies, also outside the picture. Column and row say which place in the code it was. */
const BOARD = 256;
function pointNotes(vs, sites, label) {
  const r = rewrite(vs, { sites, label, stage: 'vertex' }), look = [['vec4', 'gl_Position'], ...r.P.OUT].map(([, n]) => `ckm(ck_not(${n}),${r.note('result', n + ' is not a finite number')});`).join('');
  return `${r.head.join('\n')}\nprecision highp float;precision highp int;precision highp sampler2DShadow;\n${r.body.replace(/precision[^;]+;/g, '')}void main(){ckmain();${look}
  float k=ckv[(gl_VertexID+gl_InstanceID)&3];if(k<=0.)k=max(max(ckv.x,ckv.y),max(ckv.z,ckv.w));gl_PointSize=1.;gl_Position=k>0.?vec4((mod(k,${BOARD}.)+.5)/${BOARD / 2}.-1.,(floor(k/${BOARD}.)+.5)/${BOARD / 2}.-1.,0.,1.):vec4(2.,2.,2.,1.);}`;
}
const DOT_FS = '#version 300 es\nprecision highp float;layout(location=0) out vec4 o;void main(){o=vec4(1);}';

export class CheckedEngine extends Engine {
  constructor(canvas, o) { super(canvas, o); this.sites = []; this.found = new Map(); this.twins = new Map(); this.points = true; this._board(); for (const p of this.programs.values()) this._remember(p); }
  _board() { const gl = this.gl, mk = (w, h) => { const t = gl.createTexture(), f = gl.createFramebuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.bindFramebuffer(gl.FRAMEBUFFER, null); return { t, f, w, h, px: new Float32Array(w * h * 4) }; }; if (this.pic) { gl.deleteTexture(this.pic.t); gl.deleteFramebuffer(this.pic.f); } this.pic = mk(this.w, this.h); this.dots ||= mk(BOARD, BOARD); }
  resize(w, h) { super.resize(w, h); if (this.sites) this._board(); }
  program(vs, fs, label) { const p = super.program(vs, fs, label); if (this.sites && p.set) this._remember(p); return p; }
  /** Passes over the whole picture set their values on the program itself. Keep a copy of them for the noting twin. */
  _remember(p) { if (p.last || !p.set) return; p.last = {}; const set = p.set; p.set = function (n, v) { this.last[n] = v; return set.call(this, n, v); }; }
  /** Start all noting shaders at the same time and wait for them. */
  async warm() {
    const gl = this.gl, ext = gl.getExtension('KHR_parallel_shader_compile'), jobs = [];
    for (const [key, p] of this.programs) { if (this.twins.has(p) || !p.u) continue; this._remember(p); const [vs, fs] = key.split('\u0000'); if (/^bake/.test(p.label)) continue; const tw = {}; this.twins.set(p, tw); const add = (k, a, b) => { const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; }, q = gl.createProgram(); gl.attachShader(q, mk(gl.VERTEX_SHADER, a)); gl.attachShader(q, mk(gl.FRAGMENT_SHADER, b)); gl.linkProgram(q); jobs.push({ tw, k, a, b, q, label: p.label }); }; add('pix', vs, pixelNotes(fs, this.sites, p.label)); if (/\baPos\b/.test(vs)) add('dot', pointNotes(vs, this.sites, p.label), DOT_FS); }
    for (const j of jobs) { while (ext && !gl.getProgramParameter(j.q, ext.COMPLETION_STATUS_KHR)) await new Promise(r => setTimeout(r, 5)); if (!gl.getProgramParameter(j.q, gl.LINK_STATUS)) new Program(gl, j.a, j.b, 'check of ' + j.label); const q = Object.assign(Object.create(Program.prototype), { gl, label: j.label, u: {}, p: j.q }); let unit = 0; for (let i = 0, n = gl.getProgramParameter(j.q, gl.ACTIVE_UNIFORMS); i < n; i++) { const a = gl.getActiveUniform(j.q, i), tex = [gl.SAMPLER_2D, gl.SAMPLER_2D_SHADOW].includes(a.type); q.u[a.name.replace(/\[0\]$/, '')] = { loc: gl.getUniformLocation(j.q, a.name), type: a.type, size: a.size, unit: tex ? unit++ : -1 }; } j.tw[j.k] = q; }
    if (this.sites.length >= BOARD * BOARD) throw new Error('too many places for the board'); return jobs.length;
  }
  /** Draw something and note what goes wrong. Shaders that were only now made get their noting twin, and it is drawn once more. */
  async look(draw, t) { await this.warm(); this.cold = false; draw(); if (this.cold) { await this.warm(); this.cold = false; draw(); if (this.cold) throw new Error('a shader is made anew in every picture'); } return this.take(t); }
  _aside(board, equation, draw) {
    const gl = this.gl, f = gl.getParameter(gl.FRAMEBUFFER_BINDING), v = gl.getParameter(gl.VIEWPORT), b = gl.isEnabled(gl.BLEND), z = gl.isEnabled(gl.DEPTH_TEST), src = gl.getParameter(gl.BLEND_SRC_RGB), dst = gl.getParameter(gl.BLEND_DST_RGB);
    gl.bindFramebuffer(gl.FRAMEBUFFER, board.f); gl.viewport(0, 0, board.w, board.h); gl.enable(gl.BLEND); gl.blendEquation(equation); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
    try { draw(); } finally { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(...v); gl.blendEquation(gl.FUNC_ADD); gl.blendFunc(src, dst); if (!b) gl.disable(gl.BLEND); if (z) gl.enable(gl.DEPTH_TEST); }
  }
  _draw(m, cam, env, t, pass, stoch) {
    super._draw(m, cam, env, t, pass, stoch); const gl = this.gl, mat = m.mat, p = mat.prog, tw = this.twins.get(p); if (!tw) { this.cold = true; return; }
    const run = q => { mat.prog = q; try { super._draw(m, cam, env, t, pass, stoch); } finally { mat.prog = p; } };
    this._aside(this.pic, gl.MAX, () => run(tw.pix));
    if (tw.dot && this.points && (!pass || tw.dot.has('uPass'))) this._aside(this.dots, gl.FUNC_ADD, () => { const one = gl.drawElements, many = gl.drawElementsInstanced; gl.drawElements = (a, ...x) => one.call(gl, gl.POINTS, ...x); gl.drawElementsInstanced = (a, ...x) => many.call(gl, gl.POINTS, ...x);   /* every point that a triangle uses */ try { run(tw.dot); } finally { delete gl.drawElements; delete gl.drawElementsInstanced; } });
  }
  _quad(p, target) {
    super._quad(p, target); const tw = this.twins.get(p); if (!tw) { this.cold = true; return; } this._aside(this.pic, this.gl.MAX, () => { tw.pix.use().setAll(p.last); this.gl.bindVertexArray(this.quad); this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); }); p.use();
  }
  /** Collect the notes made since the last call. Returns how many places were found now, new or not. */
  take(t) {
    const gl = this.gl, now = new Set(), add = (id, n, x, y) => { id = Math.round(id); if (id <= 0) return; const site = this.sites[id - 1], e = this.found.get(id); now.add(id); if (e) e.n += n; else this.found.set(id, { site, n, t, at: [x, y] }); };
    for (const b of [this.pic, this.dots]) { gl.bindFramebuffer(gl.FRAMEBUFFER, b.f); gl.readPixels(0, 0, b.w, b.h, gl.RGBA, gl.FLOAT, b.px); gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); }
    const a = this.pic, d = this.dots; for (let i = 0; i < a.px.length; i++) if (a.px[i]) add(a.px[i], 1, (i >> 2) % a.w, a.h - 1 - Math.floor((i >> 2) / a.w)); for (let i = 0; i < d.px.length; i += 4) if (d.px[i]) add(i >> 2, d.px[i], 0, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); return now.size;
  }
}

/** Make a normal engine draw like an unforgiving driver. Call it on the gl context before the first shader is compiled. only: just these kinds, for example ['pow', 'derivative']. */
export function harsh(gl, only) {
  const own = gl.shaderSource.bind(gl), kind = gl.createShader.bind(gl), use = gl.useProgram.bind(gl), of = new WeakMap(), place = new WeakMap();
  gl.createShader = t => { const s = kind(t); of.set(s, t); return s; };
  gl.shaderSource = (s, src) => { const stage = of.get(s) === gl.VERTEX_SHADER ? 'vertex' : 'pixel', r = rewrite(src, { sites: [], label: '', stage, harshly: true, only }); own(s, `${r.head.join('\n')}\nprecision highp float;precision highp int;precision highp sampler2DShadow;\n${r.body.replace(/precision[^;]+;/g, '')}void main(){ckmain();${stage === 'pixel' ? 'if(ckgone)discard;' : ''}}`); };
  gl.useProgram = p => { use(p); if (!p) return; if (!place.has(p)) place.set(p, gl.getUniformLocation(p, 'ckNaN')); if (place.get(p)) gl.uniform1f(place.get(p), NaN); };
  return gl;
}
