#!/usr/bin/env python3
"""Does a freshly started hidden browser use ALL of film/tweaks.json before its first frame?

  python tests/cold_boot.py                      every part, one hidden browser at a time (11 minutes on 8 busy threads)
  python tests/cold_boot.py palette              one part, or several: palette edits lines jump broken film plant
  python tests/cold_boot.py palette only=unit    only some shots, for a quick look
  python tests/cold_boot.py lines code=out/x     a copy of the project instead of today's files, to try a change before it is made

palette  invented colours for every role, once in tweaks.json and once written straight into film/palette.js: the pictures must be the same, byte for byte
edits    the same for every light field, material field, parameter, shot camera and handoff, and the values in memory compared with the file one by one
lines    which line of code reads which colour, and which lines are the reason for "save and reload" in the Studio
jump     a browser that starts at second 100 draws the same picture as one that played there from second 90
broken   a file that cannot be read must stop the film; what happens to unknown names and senseless values
film     the real film command, tiny and two frames long, in the middle of a scene change
plant    puts faults into a copy and shows that this test finds them

All of it happens in copies under out/coldstart/. The owner's film/tweaks.json is never written. Ends with PASS, or a list of faults and exit code 1."""
import contextlib, hashlib, io, json, os, re, shutil, struct, subprocess, sys, time, zlib
sys.dont_write_bytecode = True
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(ROOT, 'tools')); import soma
PARTS = ['palette', 'edits', 'lines', 'jump', 'broken', 'film', 'plant']; OUT = 'out/coldstart'; W, H = 320, 180
COLOURS = 'bgTop bgMid bgBot bgGlow fogColor keyColor rimAColor rimBColor sky ground aoTint'.split(); HUES = 'color sssColor rimColor emissive'.split()
faults, notes, only, WORK, BASE, CODE, planted = [], [], None, '', '', '', False
say = lambda *a: print(*a, flush=True)
def fault(t): t in faults or (faults.append(t), len(faults) < 13 and say('  seen  ' if planted else '  FAULT', t))   # two parts can meet the same fault; all are listed at the end
def note(t): planted or (notes.append(t), say('  note ', t))
def check(good, text, wrong=None): say('  ok   ', text) if good else fault(wrong or text); return good

# ---- copies ---------------------------------------------------------------------------------------------------------------------------------------------
def text_of(path): return open(path, encoding='utf8').read()
def put(path, text): os.makedirs(os.path.dirname(path), exist_ok=True); f = open(path, 'w', encoding='utf8', newline='\n'); f.write(text if isinstance(text, str) else json.dumps(text)); f.close()
def swap(path, pattern, new, count=1):
    """Change code in a copy. Stops when the code no longer looks as expected, so that no check passes because nothing was changed."""
    t, n = re.subn(pattern, lambda m: m.expand(new) if '\\' in new else new, text_of(path), flags=re.M)
    if n != count: sys.exit(f'{os.path.relpath(path, ROOT)}: found /{pattern}/ {n} times instead of {count}. The code has changed, so tests/cold_boot.py must follow')
    put(path, t)
def frozen():
    """One copy of today's code for the whole run: other people may go on editing."""
    global BASE; BASE = os.path.join(ROOT, WORK, 'code')
    for k in range(5):
        try: soma.freeze(BASE) if not CODE else (shutil.rmtree(BASE, ignore_errors=True), shutil.copytree(CODE, BASE, ignore=shutil.ignore_patterns('out'))); break
        except OSError: time.sleep(1)
    for d in ('tools', 'tests'):
        for n in os.listdir(os.path.join(ROOT, d)):
            if n.endswith('.py') and d == 'tools' or n == 'cold-boot-look.js': os.makedirs(os.path.join(BASE, d), exist_ok=True); shutil.copy2(os.path.join(ROOT, d, n), os.path.join(BASE, d, n))
    put(f'{BASE}/film/tweaks.json', {})
def copy(name, tweaks=None, short=None):
    """short: one letter instead of a name. The film command makes a copy inside this copy, and Windows stops at 260 letters for a path."""
    d = os.path.join(ROOT, OUT, short) if short else os.path.join(ROOT, WORK, name); shutil.rmtree(d, ignore_errors=True); shutil.copytree(BASE, d, ignore=shutil.ignore_patterns('out')); put(f'{d}/film/tweaks.json', tweaks or {}); return d
def roles_written(d, new):
    """The colours typed into film/palette.js by hand."""
    head, tail = text_of(f'{d}/film/palette.js').split('export const WORLD', 1)
    for r, c in new.items():
        head, n = re.subn(rf"\b{r}: '#[0-9a-fA-F]+'", f"{r}: '{c}'", head)
        if n != 1: sys.exit(f'film/palette.js: role {r} found {n} times')
    put(f'{d}/film/palette.js', head + 'export const WORLD' + tail)
BY_HAND = """// The invented edits, typed into the code. Made by tests/cold_boot.py, with its own list of shader places, so nothing here comes from film/tweaks.js.
import { rgb } from '../engine/math.js'; import { offset } from './camera.js';
const EDITS = %s, PLACE = { color: ['uColor'], sssColor: ['uSssCol'], rimColor: ['uRimCol'], emissive: ['uEmis'], rough: ['uMat', 0], spec: ['uMat', 1], sss: ['uMat', 2], metal: ['uMat', 3], rim: ['uMat2', 0], rimPow: ['uMat2', 1], alpha: ['uMat2', 2], trans: ['uMat2', 3] };
export function built(s) {
  const e = EDITS.scenes[s.name]; if (!e) return s; const own = s._update; s._update = (t, p, x) => { own(t, p, x); Object.assign(x.env, e.env); }; Object.assign(s.env, e.env); Object.assign(s.params, e.params);
  for (const m of new Set(s.nodes.map(n => n.mat).filter(Boolean))) for (const [f, v] of Object.entries(e.materials[m.name] || {})) { const [u, i] = PLACE[f]; if (i === undefined) m.base[u] = rgb(v); else { m.base[u] = m.base[u].slice(); m.base[u][i] = v; } } return s;
}
export const moved = (id, l) => ({ ...l, camera: offset(l.camera, EDITS.shots[id]?.camera) });
"""
SPY = """
;if (typeof WorkerGlobalScope !== 'undefined') for (const role of Object.keys(C)) { let v = C[role]; const seen = new Set(); Object.defineProperty(C, role, { enumerable: true, configurable: true, set(x) { v = x; }, get() {
  const L = new Error().stack.split('\\n').filter(l => /\\/film\\/(?!palette)/.test(l)), m = /(film\\/[^?:]*\\.js)[^:]*:(\\d+):/.exec(L[0]), at = m ? m[1] + ':' + m[2] : 'a worker', top = !/\\(/.test(L[L.length - 1] || '('); if (!seen.has(at + v)) { seen.add(at + v); const x = new XMLHttpRequest(); x.open('POST', '/__log', false); x.send('READ ' + JSON.stringify({ role, got: v, at, top })); } return v; } }); }
"""
def spy(d):
    """Workers have a palette of their own that the page cannot look into. This line in the copy lets them report every colour they read. It changes no value."""
    put(f'{d}/film/palette.js', text_of(f'{d}/film/palette.js') + SPY); return d
def edits_written(d, e):
    """Everything but the palette, written into scenes, shots and film/timing.js instead of film/tweaks.json."""
    put(f'{d}/film/by-hand.js', BY_HAND % json.dumps(e))
    for k in e['scenes']: swap(f'{d}/film/scenes/{k}.js', r'^export default ', 'const build0 = '); put(f'{d}/film/scenes/{k}.js', text_of(f'{d}/film/scenes/{k}.js') + "\n;import { built } from '../by-hand.js'; export default async (...a) => built(await build0(...a));\n")
    for k in e['shots']: swap(f'{d}/film/shots/{k}.js', r'^export function layer\(', 'function layer0('); put(f'{d}/film/shots/{k}.js', text_of(f'{d}/film/shots/{k}.js') + f"\n;import {{ moved }} from '../by-hand.js'; export function layer(...a) {{ return moved('{k}', layer0(...a)); }}\n")
    put(f'{d}/film/timing.js', text_of(f'{d}/film/timing.js') + f"\n;for (const [k, v] of Object.entries({json.dumps(e['handoffs'])})) HANDOFF[k] = {{ ...HANDOFF[k], ...v }};\n")

# ---- the hidden browser ---------------------------------------------------------------------------------------------------------------------------------
def look(src, name, do, **args):
    """A new browser with an empty profile, one job, and it is gone again. Returns what it found; pictures as [(time or scene, bytes)]."""
    out, log, t = f'{WORK}/{name}', io.StringIO(), time.time(); [os.path.isfile(p := os.path.join(ROOT, out + e)) and os.remove(p) for e in ('.json', '.bin')]
    if only and 'only' not in args: args['only'] = only
    with contextlib.redirect_stdout(log), contextlib.redirect_stderr(log): good = soma.run(dict(mode='script', script='tests/cold-boot-look.js', args=dict(do=do, out=out, **args)), timeout=150, src=src)
    if not good or not os.path.isfile(os.path.join(ROOT, out + '.json')): sys.exit(f'the browser job "{name}" did not finish:\n' + log.getvalue()[-1500:])
    r = json.loads(text_of(os.path.join(ROOT, out + '.json'))); b = open(os.path.join(ROOT, out + '.bin'), 'rb').read() if r.get('pics') else b''; n = W * H * 4; r['pics'] = [(k, b[i * n:i * n + n]) for i, k in enumerate(r.get('pics', []))]; say(f'  ...   {name}: {time.time() - t:.0f} s')
    r['workers'] = [json.loads(x) for x in dict.fromkeys(l[5:] for l in log.getvalue().splitlines() if l.startswith('READ '))]
    r['server'] = sorted(set(re.findall(r'^\w+(?:Error|Exception): .*', log.getvalue(), re.M)))   # our own small web server fell over a request
    if r.get('error') and not args.get('may_fail'): sys.exit(f'the browser job "{name}" stopped: {r["error"]}\n{r.get("stack", "")[:800]}')
    return r
def survey():
    """Everything that can be edited and the pictures without edits. Kept until the code changes, because every part needs it."""
    h = hashlib.sha256(); [h.update(open(os.path.join(d, n), 'rb').read()) for d, _, N in sorted(os.walk(BASE)) for n in sorted(N) if n.endswith(('.js', '.json'))]; key = f'{ROOT}/{OUT}/survey-{h.hexdigest()[:12]}'
    if not os.path.isfile(key + '.json'):
        global only; keep, only = only, None; look(BASE, 'survey', 'frames survey'); only = keep
        for e in ('.bin', '.json'): shutil.copy2(f'{ROOT}/{WORK}/survey{e}', key + e)
        for f in sorted((os.path.join(ROOT, OUT, n) for n in os.listdir(os.path.join(ROOT, OUT)) if re.fullmatch(r'survey-[0-9a-f]{12}\.(bin|json)', n)), key=os.path.getmtime)[:-6]:   # three are enough
            with contextlib.suppress(OSError): os.remove(f)
    r = json.loads(text_of(key + '.json')); b = open(key + '.bin', 'rb').read(); n = W * H * 4; r['pics'] = {k: b[i * n:i * n + n] for i, k in enumerate(r['pics'])}; return r
def png(path, b):
    raw = b''.join(b'\0' + b[y * W * 4:(y + 1) * W * 4] for y in range(H - 1, -1, -1)); part = lambda k, d: struct.pack('>I', len(d)) + k + d + struct.pack('>I', zlib.crc32(k + d))
    with open(path, 'wb') as f: f.write(b'\x89PNG\r\n\x1a\n' + part(b'IHDR', struct.pack('>IIBBBBB', W, H, 8, 6, 0, 0, 0)) + part(b'IDAT', zlib.compress(raw)) + part(b'IEND', b''))
def apart(a, b): return None if a == b else (sum(x != y for x, y in zip(a, b)) / (len(a) * .75) * 100, max(abs(x - y) for x, y in zip(a, b)))
# (a quarter of the bytes is the see-through value, which is always 255 and does not count)
def shot_at(sv, t): return next((s['id'] for s in sv['shots'] if t < s['end']), sv['shots'][-1]['id']) if isinstance(t, (int, float)) else 'scene ' + t
def when(sv, t): return f'{t} s ({shot_at(sv, t)})' if isinstance(t, (int, float)) else f'{t}, on its own'
def same_pictures(sv, A, B, what, name):
    """Byte for byte. Returns the moments that differ and leaves both pictures of the worst one to look at."""
    bad = [(k, *d) for (k, a), (k2, b) in zip(A, B) if (d := apart(a, b))]; assert [k for k, _ in A] == [k for k, _ in B]
    for k, p, m in bad: say(f'        differs at {when(sv, k)}: {p:.2f}% of the values, most {m} of 255')
    if bad: w = max(bad, key=lambda x: x[1])[0]; [png(f'{ROOT}/{WORK}/{name}-{n}.png', dict(P)[w]) for n, P in (('edited', A), ('written', B))]
    check(not bad, f'{len(A)} pictures are the same byte for byte: {what}', f'{what}: {len(bad)} of {len(A)} pictures differ, in {", ".join(dict.fromkeys(shot_at(sv, b[0]) for b in bad))}. See {WORK}/{name}-edited.png and -written.png'); return [b[0] for b in bad]
def moments(sv, mid=True): return [t for s in sv['shots'] if not only or s['id'] in only for t in (s['moments'] if mid else s['moments'][:2])]

# ---- invented edits -------------------------------------------------------------------------------------------------------------------------------------
def dice(*key): return int.from_bytes(hashlib.sha256('/'.join(map(str, key)).encode()).digest()[:6], 'big') / 2 ** 48
def colour(*key, lo=50, hi=235): return '#' + ''.join('%02x' % int(lo + (hi - lo) * dice(*key, i)) for i in range(3))
def number(v, *key): return round(v * (1.06 + .1 * dice(*key)) + (.03 if abs(v) < 2 else 0), 4)
def invent(sv):
    """A new value for everything: every light field, every field of every material, every parameter, every camera field and every way to join two shots."""
    e = dict(scenes={}, shots={}, handoffs={}); HOOK = 'vec3 background(vec3 c,vec3 d,vec2 uv){return c*.8+vec3(.03,.0,.05)*uv.y;}'
    for k, s in sv['scenes'].items():
        env = {}
        for f, v in s['env'].items():
            if f in COLOURS: env[f] = colour(k, f)
            elif f == 'bgHook': env[f] = HOOK if v is None else None                                   # null is a value too: it takes the painted backdrop away
            elif f == 'points': env[f] = [dict(pos=[.4, .5, .6], color=colour(k, f), power=.4, radius=1.5)]
            elif isinstance(v, list): env[f] = [round(x + .04 + .05 * dice(k, f, i), 4) for i, x in enumerate(v)]
            elif isinstance(v, (int, float)): env[f] = number(v, k, f)
        mats = {m: {f: colour(k, m, f, lo=0, hi=40) if f == 'emissive' else colour(k, m, f) if f in HUES else round(min(.96, .1 + .8 * v['base'][0][f] + .06 * dice(k, m, f)), 4) if f != 'rimPow' else number(v['base'][0][f], k, m, f) for f in sv['fields']} for m, v in s['materials'].items()}
        e['scenes'][s['name']] = dict(env=env, materials=mats, params={p: number(v, k, p) if abs(v) > 1 else round(v + .11 + .05 * dice(k, p), 4) for p, v in s['params'].items() if isinstance(v, (int, float))})
    cam = lambda i: dict(yaw=round(2 + 3 * dice(i, 1), 2), pitch=round(-1 - 2 * dice(i, 2), 2), dolly=round(1.04 + .1 * dice(i, 3), 3), panX=round(.01 + .03 * dice(i, 4), 3), panY=round(-.01 - .03 * dice(i, 5), 3), fov=round(1 + 2 * dice(i, 6), 2), roll=round(1 + 2 * dice(i, 7), 2), blur=round(1.2 + .5 * dice(i, 8), 2))
    F, one = list(sv['neutral']), 0
    for i, s in enumerate(sv['shots']):   # six shots get every field, eight shots one field each: a single value must work alone too
        c = cam(s['id'])
        if i % 7 in (1, 3, 5, 6): c = {F[one]: c[F[one]]}; one += 1
        e['shots'][s['id']] = dict(camera=c)
    alone, joined = dict(path='from', cord='closer', neuron='to', unit='melt', hand='place', stress='fov', transport='back', rescue='size', loss='blur'), [s for s in sv['shots'] if s['dur']]
    for s in joined:
        h = sv['handoff'].get(s['id'], {}); grown = lambda k: [h[k][0], round(h[k][1] * 1.3, 4)] if k in h else None
        j = {'from': grown('from'), 'to': grown('to'), 'melt': round(.02 + .02 * dice(s['id'], 'melt'), 4), 'fov': .6, 'blur': .5, 'place': .7, 'size': .55, 'closer': 1.7, 'back': 1.2}
        if s['id'] == 'axon': j.update({'from': ['axonStart', .4], 'to': None})                          # a new partner on one side only
        if s['id'] == 'withdraw': j['from'] = None                                                     # null: no longer the same thing in both worlds
        e['handoffs'][s['id']] = {alone[s['id']]: j[alone[s['id']]]} if s['id'] in alone else j
    return e
def linear(v): f = lambda x: x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4; return [f(int(v[i:i + 2], 16) / 255) for i in (1, 3, 5)] if isinstance(v, str) and re.fullmatch('#[0-9a-f]{6}', v) else v
def alike(a, b):
    if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None or isinstance(a, str) and isinstance(b, str): return a == b
    if isinstance(a, dict) and isinstance(b, dict): return a.keys() == b.keys() and all(alike(a[k], b[k]) for k in a)
    a, b = linear(a), linear(b)
    if isinstance(a, list) and isinstance(b, list): return len(a) == len(b) and all(alike(x, y) for x, y in zip(a, b))
    return isinstance(a, (int, float)) and isinstance(b, (int, float)) and abs(a - b) <= 1e-6 * max(1, abs(b))

# ---- parts ----------------------------------------------------------------------------------------------------------------------------------------------
def say_reads(r, tail=''):
    """Lines that got another colour than the file asks for."""
    late = [x for x in r['workers'] if x['got'] != r['final'][x['role']]]; idle = {}; [idle.setdefault(x['at'], []).append(x['role']) for x in late if x['top']]
    if idle: note('old colours in a worker, read while its file loads. Harmless as long as the work of that worker does not use them: ' + '; '.join(f'{k} {", ".join(v)}' for k, v in idle.items()))
    old = [dict(x, worker=1) for x in late if not x['top']] + [x for x in r['reads'] if x['got'] != r['final'][x['role']]]
    for x in old: fault(f'{x["at"]} reads the colour "{x["role"]}" and gets {x["got"]}, the file says {r["final"][x["role"]]}' + (' (read while the file loads, before the edits were there)' if x['top'] else ' (read inside a worker, which loads film/palette.js for itself and never the edits)' if x.get('worker') else '') + tail)
    return old
def palette(sv, spoil=None):
    new = {r: colour('role', r) for r in sv['roles']}; A, B = copy('palette-edited', dict(palette=new)), copy('palette-written'); roles_written(B, new); [spoil(d) for d in (A, B) if spoil]
    T = [0.0] * (not only) + moments(sv) + [0.0] * (not only); a, b = look(A, 'palette-a', 'frames', times=T), look(B, 'palette-b', 'frames', times=T)
    bad = same_pictures(sv, a['pics'], b['pics'], f'{len(new)} colours in tweaks.json, or typed into film/palette.js', 'palette')
    if not only: check(a['pics'][0][1] == a['pics'][-1][1], 'the very first picture of a new browser is the same as the same moment drawn last')
    reach(sv, a['pics'], 'colours')
    if bad:   # which one? First ask every line that reads a colour; what still hides is found by halving the roles
        ids = [shot_at(sv, bad[0])]; found = say_reads(look(spy(A), 'palette-reads', 'reads', only=ids)) if not only or ids[0] in only else []
        if not found: say('        no line reads an old colour, so it is a copy of one: halving the roles'); r = halve(sv, list(new), new, ids, bad[0], spoil); fault(f'the colour "{r}" is an old copy somewhere in what the shot "{ids[0]}" loads. Files that use this role: {", ".join(users(r, ids[0], sv))}')
def reach(sv, pics, what):
    """How much of each picture the edits change at all. Two pictures can only be the same because nothing changed, so this says how much the comparison is worth."""
    share = {}; [share.setdefault(shot_at(sv, k), []).append((d := apart(v, sv['pics'][k])) and d[0] or 0) for k, v in dict(pics).items() if k in sv['pics']]; none = [k for k, v in share.items() if not all(v)]
    check(not none, f'the new {what} change every picture. Share of the values that change, least and most per shot: ' + ', '.join(f'{k} {min(v):.0f}-{max(v):.0f}%' for k, v in share.items()), f'the new {what} change nothing at some moment of {none}, so nothing is proved there')
    weak = [k for k, v in share.items() if max(v) < 40]
    if weak: note(f'the new {what} change little in {", ".join(weak)}: most colours there are fixed numbers in the shaders, which no edit of this kind reaches, cold or not')
def users(role, shot, sv):
    S = next(s for s in sv['shots'] if s['id'] == shot)['scenes']; return [os.path.relpath(p, BASE).replace(os.sep, '/') for d, _, N in os.walk(f'{BASE}/film') for n in N if n.endswith('.js') and re.search(rf'\b{role}\b', text_of(p := os.path.join(d, n))) and any(f'scenes{os.sep}{s}' in p or f'{shot}.js' == n for s in S)]
def halve(sv, roles, new, ids, t, spoil):
    while len(roles) > 1:
        half = roles[:len(roles) // 2]; part = {r: new[r] for r in half}; A, B = copy('half-edited', dict(palette=part)), copy('half-written'); roles_written(B, part); [spoil(d) for d in (A, B) if spoil]
        roles = half if look(A, 'half-a', 'frames', times=[t], only=ids)['pics'] != look(B, 'half-b', 'frames', times=[t], only=ids)['pics'] else roles[len(roles) // 2:]
    return roles[0]

def edits(sv, spoil=None, do='frames stills dump joints'):
    e = invent(sv); A = copy('edits-edited', e); spoil and spoil(A); T = moments(sv); a = look(A, 'edits-a', do, times=T)
    if 'frames' in do: B = copy('edits-written'); edits_written(B, e); b = look(B, 'edits-b', 'frames stills', times=T); same_pictures(sv, a['pics'], b['pics'], 'all scene, camera and handoff edits in tweaks.json, or typed into the code (with one picture of every scene)', 'edits'); reach(sv, a['pics'], 'edits')
    if 'dump' in do: memory(sv, e, a)
    if 'joints' in do:
        for rows, part, what in ((a['shotRows'], 'shots', 'shot cameras'), (a['joinRows'], 'handoffs', 'handoffs')):
            for r in rows:
                if not r['f'] and r['off'] > 1e-9: fault(f'{what}: "{r["id"]}" is not where its edit in the file puts it (off by {r["off"]:.4g}). Fields given: {", ".join(sorted(x["f"] for x in rows if x["id"] == r["id"] and x["f"]))}')
            F = sorted({r['f'] for r in rows if r['f']}); works = {r['f'] for r in rows if r['f'] and r['effect'] > 1e-7}; lone = [r['id'] for r in rows if r['f'] and sum(x['id'] == r['id'] and bool(x['f']) for x in rows) == 1]
            if not any(r['off'] > 1e-9 for r in rows): say(f'  ok    {what}: {sum(not r["f"] for r in rows)} shots are exactly where the file puts them, {len(lone)} of them with only one field given. Fields: {", ".join(F)}')
            missing = [f for f in (sv['neutral'] if part == 'shots' else sv['joins']) if f not in works]
            if missing and not only: fault(f'{what}: this test does not show that {", ".join(missing)} does anything')
def memory(sv, e, a):
    """Every single value: what the file says against what the scene holds at every moment of the film."""
    n = dict(env=set(), params=set(), materials=set()); bad, own, never, seen = {}, {}, {}, {}
    for k, s in e['scenes'].items():
        M = [m for m in a['moments'] if m['scene'] == k]
        if not M: continue
        for m in M:
            for f, v in s['env'].items(): n['env'].add((k, f)); alike(m['env'].get(f), v) or bad.setdefault(f'{k}: light field "{f}" is {json.dumps(m["env"].get(f))[:60]}, the file says {json.dumps(v)[:60]}', m)
            for f, v in s['params'].items(): never.setdefault((k, f), []).append(f in m['own']); f in m['own'] or alike(m['live'].get(f), v) or bad.setdefault(f'{k}: parameter "{f}" is {m["live"].get(f)} while the film plays, the file says {v}', m)
            for name, x in m['materials'].items():
                if name not in s['materials']: seen[(k, name)] = m; continue
                for f, v in s['materials'][name].items():
                    n['materials'].add((k, name, f)); [alike(y.get(f), v) or bad.setdefault(f'{k}: material "{name}", {f} is {json.dumps(y.get(f))[:60]}, the file says {json.dumps(v)}', m) for y in x['base']]
                    if f in x['own']: own.setdefault((k, name), set()).add(f)
        for f, v in s['params'].items(): n['params'].add((k, f)); alike(a['params'][k].get(f), v) or bad.setdefault(f'{k}: parameter "{f}" is {a["params"][k].get(f)} after the start, the file says {v}', M[0])
    many = {}; [many.setdefault((x := re.sub(r' is .*', '', t).split(', ' if 'material' in t else ': ', 1))[-1], []).append((t, m)) for t, m in bad.items()]   # one broken field can hit 130 materials: one line is enough
    for f, L in many.items(): fault(f'{L[0][0]} (shot {L[0][1]["shot"]}, {L[0][1]["t"]} s)' + (f', and {len(L) - 1} more like it' if len(L) > 1 else ''))
    if not bad: say(f'  ok    in memory: {len(n["env"])} light fields, {len(n["params"])} parameters and {len(n["materials"])} material fields hold the value of the file, at {len({m["t"] for m in a["moments"]})} moments')
    for (k, name), m in seen.items(): fault(f'{k}: the material "{name}" appears only at {m["t"]} s, after the edits were applied')
    if own: note(f'{sum(map(len, own.values()))} material fields are set again by the scene itself on some mesh, so an edit cannot show on that mesh, cold or not: ' + '; '.join(f'{k} "{name}": {", ".join(sorted(f))}' for (k, name), f in sorted(own.items())))
    always = {}; [always.setdefault(k, []).append(f) for (k, f), v in never.items() if all(v)]
    if always and not only: note('these parameters are always set by the shots, so a saved value shows only in Explore and in the Studio: ' + '; '.join(f'{k}: {", ".join(f)}' for k, f in always.items()))

def lines(sv):
    new = {r: colour('role', r) for r in sv['roles']}; T = moments(sv); A = copy('lines-cold', dict(palette=new)); a = look(spy(A), 'lines-cold', 'frames reads', times=T); R = a['reads']; asked = {}; [asked.setdefault(x['at'], set()).add(x['role']) for x in R + a['workers']]; used = set().union(*(v for v in asked.values() if len(v) < len(new)))   # a line that takes all colours at once only hands them on
    say_reads(a) or say(f'  ok    cold start: {len({x["at"] for x in R})} lines read {len(used)} of {len(new)} colours, and every one gets the new value')
    if not only and set(new) - used: note('no line of the film reads these colours, so an edit does nothing: ' + ', '.join(sorted(set(new) - used)))
    B = copy('lines-open'); put(f'{B}/live.json', new); b = look(B, 'lines-open', 'live', times=T); again = {(x['at'], x['role']) for x in b['again']}; late = {}
    for x in R:
        if x['top'] and (x['at'], x['role']) not in again: late.setdefault(x['at'], []).append(x['role'])
    off = [(k, d[0], d[1]) for (k, x), (_, y) in zip(a['pics'], b['pics']) if (d := apart(x, y))]; show = {}
    for k, p, m in off: show.setdefault(shot_at(sv, k), []).append(f'{p:.1f}%')
    note(f'changed in an open page instead, {len(off)} of {len(T)} pictures still differ from the cold start: ' + ', '.join(f'{k} {"/".join(v)}' for k, v in show.items())) if off else say('  ok    colours changed in an open page give the same pictures as a cold start')
    files = {}; [files.setdefault(at.split(':')[0], []).append((int(at.split(':')[1]), r)) for at, r in late.items()]
    for f, L in sorted(files.items()): note(f'needs save and reload in the Studio: {f} reads these once, while the file loads: ' + '; '.join(f'line {i} {", ".join(r)}' for i, r in sorted(L)))
    late or say('  ok    every colour is read again when a scene is built again, so the Studio needs no reload')
    twins = {}; hexes = {v.lower(): k for k, v in sv['roles'].items() if v.lower() != '#ffffff'}
    for d, _, N in os.walk(f'{BASE}/film'):
        for n in N:
            if n.endswith('.js') and n != 'palette.js':
                for i, l in enumerate(text_of(os.path.join(d, n)).split('\n'), 1):
                    for h in re.findall(r"#[0-9a-fA-F]{6}\b", l.split('//')[0]):
                        if h.lower() in hexes: twins.setdefault(os.path.relpath(os.path.join(d, n), BASE).replace(os.sep, '/') + f':{i}', set()).add(f'{hexes[h.lower()]} {h}')
    if twins: note('a palette colour typed in again as a number, so an edit of the role does not reach it: ' + '; '.join(f'{k} {", ".join(sorted(v))}' for k, v in twins.items()))

def jump(sv, spoil=None, at=100.0, start=90.0):
    A = copy('jump', dict(invent(sv), palette={r: colour('role', r) for r in sv['roles']})); spoil and spoil(A); T = [round(start + i / 20, 3) for i in range(round((at - start) * 20) + 1)]
    a, b = look(A, 'jump-start', 'frames', times=[at], only=None), look(A, 'jump-played', 'frames', times=T, last=True, only=None); d = apart(a['pics'][0][1], b['pics'][0][1])
    check(not d, f'a browser that starts at {at:g} s draws the same picture as one that played {len(T)} frames from {start:g} s', f'the picture at {at:g} s depends on where the browser started ({d and round(d[0], 2)}% of the values differ, most {d and d[1]} of 255)')

def broken(sv):
    text = json.dumps(dict(palette=dict(signal='#112233'))); cases = [('cut off in the middle', text[:-6], True), ('empty', '', True), ('only "null"', 'null', True), ('a list', '[]', False), ('a word where the colours belong', '{"palette":"blue"}', False), ('a scene that is null', '{"scenes":{"cord":null}}', False)]
    for i, (what, t, must) in enumerate(cases):
        d = copy('broken'); put(f'{d}/film/tweaks.json', t); r = look(d, f'broken-{i}', 'said', may_fail=1); told = r.get('problems') or []
        if r['server']: note(f'a file that is {what}: the server in tools/soma.py breaks ({r["server"][0]}), so the page only sees a lost connection')
        if told: say(f'  ok    a file that is {what}: "{told[0]}"')
        elif must: fault(f'a file that is {what} is used as if there were no edits, without a word')
        else: note(f'tweaks.json with {what} is accepted without a word' + (f', then stops with: {r["error"]}' if r.get('error') else ''))
    d = copy('broken', short='d'); put(f'{d}/film/tweaks.json', text[:-6]); t0 = time.time(); code, said = film_command(d, 'x', 43.3, 43.3334); hit = [l for l in said.split('\n') if 'tweaks.json could not be read' in l]
    check(code != 0 and bool(hit), f'the film command stops after {time.time() - t0:.0f} s, exit code {code}: {hit and hit[0].strip()[:150]}', f'the film command does not stop with a clear message for a broken tweaks.json (exit code {code}): {said[-300:]}')
    if len(hit) > 1: note(f'the film command starts {len(hit)} browsers one after another on the same broken file before it gives up, instead of stopping at once')
    X = dict(palette=dict(xRole='#123456'), scenes=dict(xScene=dict(env=dict(key=1)), cord=dict(env=dict(xLight=1), materials=dict(xMaterial=dict(rough=.3), flank=dict(xField=.3)), params=dict(xParam=1))), shots=dict(xShot=dict(camera=dict(yaw=1)), cord=dict(camera=dict(xMove=1))), handoffs=dict(xJoin=dict(melt=.02), cord=dict(xJoint=1)))
    r = look(copy('unknown', X), 'unknown', 'said', build=1, only=['cord']); told = ' '.join(r['said'] + r['problems']); N = sorted(set(re.findall(r'"(x[A-Z]\w+)"', json.dumps(X)))); quiet = [n for n in N if n not in told]
    if quiet: note(f'{len(quiet)} of {len(N)} unknown names are ignored silently (no warning, no entry in film.problems): {", ".join(quiet)}')
    if set(N) - set(quiet): say(f'  ok    unknown names that are reported: {", ".join(sorted(set(N) - set(quiet)))}')
    r = look(BASE, 'wrong', 'wrong', values=[['color', None], ['color', 'red'], ['color', '#fff'], ['rough', '0.5'], ['rough', None], ['rough', 'high']])
    note('senseless values in a material: ' + '; '.join(f'{x["f"]} {json.dumps(x["v"])} ' + (f'stops the film: {x["stop"]}' if x['stop'] else ('' if x['said'] else 'silently ') + f'becomes {x["got"]}') for x in r['wrong']))

def film_command(d, name, a, b):
    """The real thing, in a copy of the project: its own tools/soma.py reads its own film/tweaks.json."""
    p = subprocess.run([sys.executable, f'{d}/tools/soma.py', 'film', '--out', f'out/{name}.mp4', '--size', f'{W}x{H}', '--samples', '2', '--from', str(a), '--to', str(b), '--workers', '1', '--audio', '', *(['--keep-frames'] if '--keep-frames' in text_of(f'{d}/tools/soma.py') else [])], cwd=d, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=400); return p.returncode, p.stdout.decode('utf8', 'replace')
def drawn(d):
    """The frames as the command stored them on the way to the MP4: checksums of the plain pictures, or in the older form the packed video."""
    out = []
    for p, _, N in sorted(os.walk(f'{d}/out')):
        for n in sorted(N):
            if n.endswith('.frames'): f = open(os.path.join(p, n), 'rb'); out += json.loads(f.read(struct.unpack('>I', f.read(4))[0]))['sums']; f.close()
            elif n.endswith('.seg'): out.append(soma.sha(os.path.join(p, n)))
    return out
def film(sv):
    e = dict(invent(sv), palette={r: colour('role', r) for r in sv['roles']}); A, B, O = copy('film-edited', e, 'a'), copy('film-written', None, 'b'), copy('film-plain', None, 'c'); roles_written(B, e['palette']); edits_written(B, e); s = next(s for s in sv['shots'] if s['id'] == 'neuron'); t = s['start'] + s['dur'] / 2; got = []
    for d, name in ((A, 'edited'), (B, 'written'), (O, 'plain')):
        t0 = time.time(); code, said = film_command(d, 'x', t, t + 2 / 60 + 1e-4); mp4, seg = f'{d}/out/x.mp4', drawn(d)
        if code or not os.path.isfile(mp4) or not seg: return fault(f'the film command failed on the copy "{name}" (exit code {code}): {said[-500:]}')
        say(f'  ...   film command, {name}: {time.time() - t0:.0f} s'); got.append((seg, open(mp4, 'rb').read()))
    (sa, ma), (sb, mb), (so, mo) = got; check(sa == sb and ma == mb, f'the film command: 2 frames in the middle of the change into "neuron" ({t:g} s), {len(ma)} bytes of MP4, are the same byte for byte with the edits in tweaks.json or typed into the code', 'the film command gives another film with the edits in tweaks.json than with the same edits typed into the code')
    check(sa != so, 'and they are not the frames without edits'); j = json.loads(text_of(f'{A}/out/x.mp4.json')); check(all(j['edits']['parts'].get(k) == v for k, v in e.items()), 'the note next to the film holds exactly these edits')

def plant(sv):
    """Faults put into a copy on purpose. Each must be found, by name."""
    global faults, only, planted
    def drop_env(d): swap(f'{d}/film/tweaks.js', r'if \(T\(\)\.env\) Object\.assign\(s\.env, T\(\)\.env\);', 'if (T().env) { const { fogDensity, ...rest } = T().env; Object.assign(s.env, rest); }')
    def early(d):      # the scene must also read a colour while it loads: since the scenes read their colours when they are built, loading one early does no harm
        n = f'{d}/film/scenes/unit/nerves.js'; swap(n, r'color: C\.neighbour, deep', 'color: AT_LOAD, deep'); put(n, text_of(n) + '\nconst AT_LOAD = C.neighbour;\n'); put(f'{d}/film/film.js', "import './scenes/unit/nerves.js';\n" + text_of(f'{d}/film/film.js'))
    def stale(d): swap(f'{d}/film/scenes/unit/nerves.js', r'color: C\.neighbour, deep', 'color: PALETTE0.neighbour, deep'); put(f'{d}/film/scenes/unit/nerves.js', "import { PALETTE0 } from '../../tweaks.js';\n" + text_of(f'{d}/film/scenes/unit/nerves.js'))
    def no_join(d): swap(f'{d}/film/film.js', r', \.\.\.TWEAKS\.handoffs\[s\.id\]', '')
    def no_field(d): swap(f'{d}/film/tweaks.js', r"rimPow: \['uMat2', 1\], ", '')
    def no_shot(d): swap(f'{d}/film/film.js', r"offset\(l\.camera, TWEAKS\.shots\[s\.id\]\?\.camera\)", "offset(l.camera, TWEAKS.shots[s.id]?.camera?.yaw ? TWEAKS.shots[s.id].camera : null)")
    def memory_of_before(d): swap(f'{d}/film/film.js', r'^    renderAt\(t, o = \{\}\) \{', '    renderAt(t, o = {}) { film.n = (film.n || 0) + 1; if (film.n > 1) o = { ...o, frame: o.frame + 1 };')
    cases = [('a scene file loaded before the edits', early, ['unit'], lambda f: palette(sv, f), r'unit/nerves\.js.*"neighbour"|"neighbour" is an old copy'), ('an old copy of one colour in a scene', stale, ['unit'], lambda f: palette(sv, f), r'the colour "neighbour" is an old copy'), ('a light field that is dropped', drop_env, ['cord'], lambda f: edits(sv, f, 'dump'), r'light field "fogDensity"'),
             ('a handoff that is ignored', no_join, ['stress'], lambda f: edits(sv, f, 'joints'), r'handoffs: "stress"'), ('a material field that is not known', no_field, ['cord'], lambda f: edits(sv, f, 'dump'), r'rimPow'), ('a camera edit that needs a second field', no_shot, ['neuron'], lambda f: edits(sv, f, 'joints'), r'shot cameras: "neuron"'), ('a picture that depends on the one before', memory_of_before, None, lambda f: jump(sv, f, 45.0, 44.0), r'depends on where the browser started')]
    keep, keep_only, lost, planted = faults, only, [], True
    for what, f, ids, go, sign in cases:
        say(f' plant: {what}'); faults, only = [], ids; go(f); hit = [x for x in faults if re.search(sign, x)]; (say(f'  ok    found: {hit[0][:170]}') if hit else lost.append(f'the planted fault was not found: {what}'))
    faults, only, planted = keep, keep_only, False; [fault(x) for x in lost]

# Work folders have short names on purpose: Windows refuses paths of 260 characters and more, and the project folder alone can take 160.
def main():
    global only, WORK, CODE; A = sys.argv[1:]; bad = [a for a in A if a not in PARTS and not a.startswith(('only=', 'code='))]; CODE = next((os.path.join(ROOT, a[5:]) for a in A if a.startswith('code=')), '')
    if bad: sys.exit(f'unknown part {bad}. Parts: {" ".join(PARTS)}, and only=shot,shot or code=folder')
    only = next((a[5:].split(',') for a in A if a.startswith('only=')), None); P = [p for p in PARTS if p in A] or PARTS; hold = soma.leash(); WORK = f'{OUT}/' + ('all' if len(P) == len(PARTS) else 'some' if len(P) > 2 else '-'.join(p[:3] for p in P)) + ('-code' if CODE else ''); mine = os.path.join(ROOT, 'film', 'tweaks.json'); before = soma.sha(mine); t0 = time.time(); os.makedirs(os.path.join(ROOT, WORK), exist_ok=True); frozen(); sv = survey()
    ids = [s['id'] for s in sv['shots']]
    if only and set(only) - set(ids): sys.exit(f'unknown shot. Shots: {" ".join(ids)}')
    for p in P: say(f'{p}'); globals()[p](sv)
    if soma.sha(mine) != before: note('film/tweaks.json changed while this test ran. This test never writes it, so somebody saved in the Studio')
    say(f'\n{"FAIL" if faults else "PASS"} cold start: {", ".join(P)}, {len(faults)} faults, {len(notes)} notes, {(time.time() - t0) / 60:.1f} min'); [say('  -', f) for f in faults]; return 1 if faults else 0

if __name__ == '__main__': sys.exit(main())
