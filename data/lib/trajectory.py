"""The trajectory file: write it, check it, list it. Same input, same bytes, every time."""
import hashlib, json, math, os

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCHEMA_ID, INDEX_ID = 'soma.trajectory/1', 'soma.trajectory-index/1'
MIN_CELL, ROUND_TO = 20, 10          # no number about fewer than 20 people; counts of people go down to a multiple of 10


class Bad(ValueError):
    """A file breaks the contract."""


# ---------------------------------------------------------------- a small JSON Schema checker

KNOWN = {'$comment', '$defs', '$ref', 'title', 'type', 'const', 'enum', 'pattern', 'minLength', 'maxLength', 'minimum', 'maximum', 'exclusiveMinimum',
         'items', 'minItems', 'properties', 'required', 'additionalProperties', 'minProperties'}


def _is(v, t):
    if t == 'number': return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)
    if t == 'integer': return isinstance(v, int) and not isinstance(v, bool)
    return isinstance(v, {'object': dict, 'array': list, 'string': str, 'boolean': bool, 'null': type(None)}[t])


def check(value, schema, root, at='$'):
    """Yield one message per problem. A keyword this checker does not know is an error in the schema, not something to skip."""
    import re
    odd = set(schema) - KNOWN
    if odd: raise Bad(f'schema uses unknown keywords {sorted(odd)} at {at}')
    if '$ref' in schema:
        node = root
        for part in schema['$ref'].removeprefix('#/').split('/'): node = node[part]
        yield from check(value, node, root, at); return
    if 'const' in schema and value != schema['const']: yield f'{at} must be {schema["const"]!r}'
    if 'enum' in schema and value not in schema['enum']: yield f'{at} must be one of {schema["enum"]}'
    types = schema.get('type'); types = [types] if isinstance(types, str) else types
    if types and not any(_is(value, t) for t in types): yield f'{at} must be {" or ".join(types)}'; return
    if isinstance(value, str):
        if len(value) < schema.get('minLength', 0): yield f'{at} is too short'
        if len(value) > schema.get('maxLength', 1 << 30): yield f'{at} is too long'
        if 'pattern' in schema and not re.search(schema['pattern'], value): yield f'{at} does not match {schema["pattern"]}'
    elif isinstance(value, (int, float)) and not isinstance(value, bool):
        if value < schema.get('minimum', -math.inf) or value > schema.get('maximum', math.inf) or value <= schema.get('exclusiveMinimum', -math.inf): yield f'{at} is out of range'
    elif isinstance(value, list):
        if len(value) < schema.get('minItems', 0): yield f'{at} has too few items'
        for i, v in enumerate(value if 'items' in schema else ()): yield from check(v, schema['items'], root, f'{at}[{i}]')
    elif isinstance(value, dict):
        props, extra = schema.get('properties', {}), schema.get('additionalProperties', True)
        if len(value) < schema.get('minProperties', 0): yield f'{at} is empty'
        for k in schema.get('required', ()):
            if k not in value: yield f'{at}.{k} is missing'
        for k, v in value.items():
            if k in props: yield from check(v, props[k], root, f'{at}.{k}')
            elif extra is False: yield f'{at}.{k} is not allowed'
            elif isinstance(extra, dict): yield from check(v, extra, root, f'{at}.{k}')


def load_schema():
    with open(os.path.join(HERE, 'schema', 'trajectory.schema.json'), encoding='utf8') as f: return json.load(f)


def problems(t, schema=None):
    """Everything wrong with one trajectory: shape first, then the rules a schema cannot say."""
    schema = schema or load_schema(); out = list(check(t, schema, schema))
    if out: return out
    m, count = t['meta'], t['time']['count']
    for name, s in t['series'].items():
        for part in ('mid', 'lo', 'hi'):
            if s[part] is not None and len(s[part]) != count: out.append(f'series.{name}.{part} has {len(s[part])} values, time.count is {count}')
        if (s['lo'] is None) != (s['hi'] is None): out.append(f'series.{name} needs both lo and hi, or neither')
        elif s['lo'] is not None and any(not a <= b <= c for a, b, c in zip(s['lo'], s['mid'], s['hi'])): out.append(f'series.{name}: lo <= mid <= hi does not hold')
    for name, s in t.get('signals', {}).items():
        rows = s['values'] if s['values'] and isinstance(s['values'][0], list) else None
        if rows is None and (len(s['values']) != s['axis']['count'] or 'channels' in s or any(isinstance(v, list) for v in s['values'])): out.append(f'signals.{name}: one flat list of axis.count numbers and no channels, or one list per channel')
        if rows is not None and (len(rows) != len(s.get('channels', ())) or any(not isinstance(r, list) or len(r) != s['axis']['count'] for r in rows)): out.append(f'signals.{name}: needs one list of axis.count numbers for each channel')
    if m['nAtRisk'] is not None and len(m['nAtRisk']) != count: out.append('meta.nAtRisk must have time.count values')
    people = m['kind'] in ('cohort', 'synthetic-test')
    if people:
        if 'cohort' not in m or m['n'] is None or m['nAtRisk'] is None: out.append('data about people needs meta.n, meta.nAtRisk and meta.cohort')
        elif min([m['n'], *m['nAtRisk']]) < MIN_CELL: out.append(f'a point rests on fewer than {MIN_CELL} people')
        elif any(v % ROUND_TO for v in [m['n'], *m['nAtRisk']]): out.append(f'counts of people must be rounded down to a multiple of {ROUND_TO}')
    elif m['n'] is not None or m['nAtRisk'] is not None or 'cohort' in m: out.append(f'kind {m["kind"]} is not about people: n, nAtRisk and cohort must be absent')
    if m['kind'] == 'synthetic-test' and 'SYNTHETIC TEST' not in m['label']: out.append('a synthetic-test label must say SYNTHETIC TEST')
    if m['kind'] == 'ode' and 'model' not in m['label'].lower(): out.append('an ode label must say that it is a model')
    return out


# ---------------------------------------------------------------- writing

def rnd(v, digits=4):
    """Round, and never write -0.0. Four digits also hide the last-bit differences between maths libraries."""
    if isinstance(v, (list, tuple)): return [rnd(x, digits) for x in v]
    r = round(float(v), digits); return 0.0 if r == 0 else r


def band(mid, lo=None, hi=None):
    clip = lambda a: None if a is None else rnd([min(1.0, max(0.0, x)) for x in a])
    return {'mid': clip(mid), 'lo': clip(lo), 'hi': clip(hi)}


def signal(label, unit, axis, values, channels=None, digits=4):
    quantity, axis_unit, start, step, count = axis
    s = {'label': label, 'unit': unit, 'axis': {'quantity': quantity, 'unit': axis_unit, 'start': start, 'step': step, 'count': count}}
    if channels: s['channels'] = channels
    s['values'] = rnd(values, digits); return s


def sha(params): return hashlib.sha256(json.dumps(params, sort_keys=True, separators=(',', ':'), ensure_ascii=True).encode()).hexdigest()


def encode(obj):
    """Readable outside, compact inside: every list of numbers stays on one line. Always \\n, always UTF-8."""
    def w(v, pad):
        if isinstance(v, dict) and v: return '{\n' + ',\n'.join(f'{pad} {json.dumps(k)}: {w(x, pad + " ")}' for k, x in v.items()) + f'\n{pad}}}'
        if isinstance(v, list) and any(isinstance(x, (list, dict, str)) for x in v): return '[\n' + ',\n'.join(f'{pad} {w(x, pad + " ")}' for x in v) + f'\n{pad}]'
        return json.dumps(v, separators=(',', ':'), ensure_ascii=False, allow_nan=False)
    return (w(obj, '') + '\n').encode('utf8')


def write(folder, t):
    bad = problems(t)
    if bad: raise Bad(f'{t.get("id")}: ' + '; '.join(bad[:5]))
    os.makedirs(folder, exist_ok=True); path = os.path.join(folder, t['id'] + '.json')
    with open(path, 'wb') as f: f.write(encode(t))
    return path


def read(path):
    """One JSON file. A file that cannot be read is named, so nobody has to guess which one it is."""
    try:
        with open(path, encoding='utf8') as f: return json.load(f)
    except (json.JSONDecodeError, UnicodeDecodeError) as e: raise Bad(f'{os.path.basename(path)}: not readable as JSON ({e})') from None


def scan(folder):
    """(index rows, problems) for a folder: every bad file is named and the others still count. Synthetic test files are refused, not
    skipped: they have no place next to real files."""
    rows, bad, schema = [], [], load_schema()
    for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else ():
        if not name.endswith('.json') or name == 'index.json': continue
        try:
            t = read(os.path.join(folder, name)); wrong = problems(t, schema)
            if wrong: raise Bad(f'{name}: ' + '; '.join(wrong[:5]))
            if t['id'] + '.json' != name: raise Bad(f'{name}: the id inside is {t["id"]}')
            if t['meta']['kind'] == 'synthetic-test': raise Bad(f'{name} is a synthetic test and may not be listed; keep it in data/tests/out')
        except Bad as e: bad.append(str(e)); continue
        rows.append({'id': t['id'], 'title': t['title'], 'kind': t['meta']['kind'], 'file': name, 'timeUnit': t['meta']['timeUnit']})
    return rows, bad


def as_index(rows):
    index, schema = {'schema': INDEX_ID, 'trajectories': rows}, load_schema(); bad = list(check(index, schema['$defs']['index'], schema))
    if bad: raise Bad('index.json: ' + '; '.join(bad))
    return index


def listing(folder):
    """The index of a folder, or an error that names every file that does not belong there."""
    rows, bad = scan(folder)
    if bad: raise Bad('\n'.join(bad))
    return as_index(rows)


def write_index(folder):
    index = listing(folder)
    with open(os.path.join(folder, 'index.json'), 'wb') as f: f.write(encode(index))
    return index
