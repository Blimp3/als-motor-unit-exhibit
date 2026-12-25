#!/usr/bin/env python3
"""Makes the film's narration with ElevenLabs, from the recipe in film/audio/eleven/narration.json. Python standard library only.

  python tools/voice.py show                     the script: times, words per second, voice, model
  python tools/voice.py check                    is the recipe sound, and does film/timing.js say the same?
  python tools/voice.py make                     generate every part (COSTS CREDITS: it shows the size and asks first)
       --part partA    only this part            --takes 2      how many versions of each part
       --voice ID      another voice             --name warm    save in film/audio/eleven/voice-warm/ (default: date and time)
       --yes           do not ask                --api dialogue the other ElevenLabs address, if the first refuses the model

`make` needs your ElevenLabs key in the environment variable ELEVENLABS_API_KEY. The key is sent only to ElevenLabs, in a header.
It is never printed, saved or put into an address. Set it for one window only:
  PowerShell:  $env:ELEVENLABS_API_KEY = "your key"          Git Bash:  export ELEVENLABS_API_KEY="your key"

`make` always writes a NEW folder, with for every take:
  partA-1.mp3             the sound, exactly as received
  partA-1.json            { voice, model, prompt, …, "words": [ { "text": "Every", "start": 0.2, "end": 0.46 }, … ], "lines": … }   seconds in the MP3; [tags] left out
  partA-1.alignment.json  the times of every character, exactly as received
and one words.json for the whole folder: which take each line comes from and when each of its words is spoken, spelled as in timing.js.
That is the format film/audio/eleven/cut-takes.js reads. To use the other take of a part, copy "lines" from its partA-2.json over the same lines in words.json.

What ElevenLabs' own pages say, read on 2026-12-23 (this program relies on nothing else):
  elevenlabs.io/docs/api-reference/text-to-speech/convert-with-timestamps    address, fields, output formats, the answer
  elevenlabs.io/docs/api-reference/text-to-dialogue/convert-with-timestamps  the same for --api dialogue; keep one request within 2,000 characters
  elevenlabs.io/docs/api-reference/authentication                            the header xi-api-key
  elevenlabs.io/docs/api-reference/introduction                              the answer's headers character-cost and request-id
  elevenlabs.io/docs/eleven-api/resources/errors                             error codes; wait longer each time after a 429
  elevenlabs.io/docs/eleven-api/quickstart                                   calls text to speech with eleven_v4
  elevenlabs.io/docs/overview/models                                         eleven_v4: 100,000 characters; names text to dialogue as its address
  elevenlabs.io/docs/changelog (23 November 2026)                            100,000 for text to speech with eleven_v4, before that 10,000
  elevenlabs.io/docs/overview/capabilities/text-to-speech/best-practices     /phonetic signs/ between slashes; no SSML in eleven_v4
  elevenlabs.io/pricing/api                                                  charged by the character
No page says in so many words that eleven_v4 also returns word times. If it is refused, nothing is saved and the message suggests --api dialogue.
"""
import argparse, base64, contextlib, difflib, http.client, json, os, re, socket, ssl, sys, time, urllib.error, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RECIPE = os.path.join(ROOT, 'film', 'audio', 'eleven', 'narration.json')
TIMING = os.path.join(ROOT, 'film', 'timing.js')
HOME = os.path.join(ROOT, 'film', 'audio', 'eleven')   # new folders voice-… are made in here
SERVER = 'https://api.elevenlabs.io'
KEY = 'ELEVENLABS_API_KEY'
FORMAT = 'mp3_44100_128'                               # 44.1 kHz, 128 kbit/s: like the takes made before, and allowed on every plan
LIMIT = {'speech': {'eleven_v4': 100000, 'eleven_v3': 5000, 'eleven_multilingual_v2': 10000}, 'dialogue': {'eleven_v4': 2000, 'eleven_v3': 2000}}
PRICE, PRICE_DAY = 0.08, '2026-12-23'                  # US dollars per 1,000 characters of eleven_v4, list price on that day
FAST, SLOW = 2.7, 1.2                                  # spoken words per second a slot may ask for; below SLOW is only mentioned
GAP = 0.4                                              # seconds the take cutter reads beyond the end of a line
WAITS = (3, 8, 20)                                     # seconds to wait when the service says it is busy
# How the prompt may spell a word of the script so that the voice says it right. '/' stands for any /phonetic signs/.
SPOKEN = {'als': ['a', 'l', 's'], 'tdp43': ['t', 'd', 'p', 'forty', 'three'], 'dynein': ['/']}

class Stop(Exception):
    """Something the user has to know or do. The text is shown as it is."""

# ---------------------------------------------------------------- the recipe
def read_recipe(path=None):
    path = path or RECIPE
    try:
        with open(path, encoding='utf-8') as f: r = json.load(f)
    except FileNotFoundError: raise Stop(f'The recipe is missing: {path}')
    except ValueError as e: raise Stop(f'The recipe is not valid JSON: {path}\n{e}')
    try:
        r['voice']['id'], r['model'], r['takes']
        for l in r['lines']: l['id'], l['at'], l['by'], l['text']
        for p in r['parts']: p['id'], p['prompt']; a, b = p['lines']
    except (KeyError, TypeError, ValueError) as e: raise Stop(f'The recipe {path} lacks something: {type(e).__name__} {e}')
    return r

STRING = r"'(?:\\.|[^'\\])*'|\"(?:\\.|[^\"\\])*\""
def read_timing(path=None):
    """LINES and DURATION out of film/timing.js, without running it. Returns (lines, duration)."""
    path = path or TIMING
    try:
        with open(path, encoding='utf-8') as f: src = f.read()
    except FileNotFoundError: raise Stop(f'Missing: {path}')
    block = re.search(r'export const LINES = \[\n(.*?)\n\];', src, re.S); dur = re.search(r'export const DURATION = ([\d.]+)', src); lines = []
    for row in (block.group(1).split('\n') if block else []):
        if row.strip().startswith('//'): continue
        d = {}
        for k, v in re.findall(r'(\w+):\s*(' + STRING + r'|[\d.]+)', row): d[k] = re.sub(r'\\(.)', r'\1', v[1:-1]) if v[0] in '\'"' else float(v)
        if 'id' in d: lines.append(d)
    if not lines or not dur or any(k not in l for l in lines for k in ('at', 'by', 'text')): raise Stop(f'Cannot read LINES and DURATION in {path}. Has their layout changed?')
    return lines, float(dur.group(1))

# ---------------------------------------------------------------- words
def norm(t):
    """A word reduced to what is compared: small letters and digits. Phonetic signs become '/'."""
    if re.match(r'/[^/]+/', t) or re.search('[\u0250-\u02ff]', t): return '/'
    return ''.join(c for c in t.lower() if c.isalnum())
def tokens(text):
    """The words of a prompt with their places in it: [(text, from, to)]. [Tags] are not words."""
    text = re.sub(r'\[[^\[\]]*\]', lambda m: ' ' * len(m.group()), text)
    return [(m.group(), m.start(), m.end()) for m in re.finditer(r'(?<!\S)/[^/\n]+/\S*|\S+', text) if norm(m.group())]
def spoken(text): return [s for w in text.split() for s in SPOKEN.get(norm(w), [norm(w)]) if s]
def place(lines, prompt):
    """Finds every word of the lines in the prompt, in order and with nothing in between: { id: [(word, first token, after last token)] }. Also returns what is wrong, or None."""
    T = [norm(t[0]) for t in tokens(prompt)]; raw = [t[0] for t in tokens(prompt)]; p, out = 0, {}
    for l in lines:
        out[l['id']] = []
        for w in l['text'].split():
            if not norm(w): return out, f'{l["id"]}: "{w}" stands alone. Join it to a word'
            n = next((len(o) for o in ([norm(w)], SPOKEN.get(norm(w))) if o and T[p:p + len(o)] == o), 0)
            if not n: return out, f'{l["id"]}: the script says "{w}", the prompt says ' + (f'"{" ".join(raw[p:p + 3])}"' if p < len(T) else 'nothing more')
            out[l['id']].append((w, p, p + n)); p += n
    return out, f'after {lines[-1]["id"]} the prompt goes on with "{" ".join(raw[p:p + 5])}"' if p < len(T) else None
def lines_of(r, part):
    ids = [l['id'] for l in r['lines']]; a, b = part['lines']
    return r['lines'][ids.index(a):ids.index(b) + 1] if a in ids and b in ids else []

def check(r, timing, duration, api='speech'):
    """Returns (problems, remarks), both lists of plain sentences."""
    bad, say, L = [], [], r['lines']; ids = [l['id'] for l in L]
    if len(set(ids)) != len(ids): bad.append('two lines have the same id')
    for i, l in enumerate(L):
        slot = l['by'] - l['at']; nxt = L[i + 1]['at'] if i + 1 < len(L) else duration
        if slot <= 0: bad.append(f'{l["id"]}: it ends ({l["by"]}) before it starts ({l["at"]})'); continue
        if l['by'] > nxt: bad.append(f'{l["id"]}: it may run until {l["by"]}, but ' + (f'{L[i + 1]["id"]} starts at {nxt}' if i + 1 < len(L) else f'the film ends at {nxt}'))
        v = len(spoken(l['text'])) / slot
        if v > FAST: bad.append(f'{l["id"]}: {v:.2f} words per second is too fast for a calm voice (limit {FAST}). Shorten the text or give it {len(spoken(l["text"])) / FAST - slot:.1f} s more')
        elif v < SLOW: say.append(f'{l["id"]}: only {v:.2f} words per second, so part of its time will be silent')
    covered = []
    for p in r['parts']:
        mine = lines_of(r, p); covered += [l['id'] for l in mine]; top = LIMIT[api].get(r['model'])
        if not mine: bad.append(f'{p["id"]}: its lines {" to ".join(p["lines"])} are not in the script'); continue
        wrong = place(mine, p['prompt'])[1]
        if wrong: bad.append(f'{p["id"]}: {wrong}')
        if top is None: say.append(f'{p["id"]}: no text limit is known here for the model {r["model"]}')
        elif len(p['prompt']) > top: bad.append(f'{p["id"]}: {len(p["prompt"])} characters, more than the {top} that {r["model"]} takes at once')
    if covered != ids: bad.append('the parts do not contain every line exactly once and in order')
    theirs = {t['id']: t for t in timing}
    if [t['id'] for t in timing] != ids: bad.append(f'timing.js has the lines {", ".join(t["id"] for t in timing)}, the recipe has {", ".join(ids)}')
    for l in L:
        t = theirs.get(l['id'])
        if not t: continue
        if t['text'] != l['text']: bad.append(f'{l["id"]}: the texts differ\n      timing.js:       {t["text"]}\n      narration.json:  {l["text"]}')
        for k in ('at', 'by'):
            if abs(t[k] - l[k]) > 1e-6: bad.append(f'{l["id"]}: {k} is {t[k]:g} in timing.js and {l[k]:g} in narration.json')
        if 'say' in t and spoken(t['say']) != spoken(l['text']): bad.append(f'{l["id"]}: `say` in timing.js does not match its text')
    return bad, say

# ---------------------------------------------------------------- word times
def word_times(prompt, al):
    """From the character times of the answer: (words, found). words = [{text, start, end}] as received, found = { token number in the prompt: (start, end) }."""
    C, S, E = al['characters'], al['character_start_times_seconds'], al['character_end_times_seconds']
    if not (len(C) == len(S) == len(E)): raise ValueError('its lists differ in length')
    text, at = ''.join(C), [i for i, c in enumerate(C) for _ in c]; T, words = tokens(text), []
    for t, a, b in T:
        k = [i for i in range(a, b) if text[i].isalnum()] or [a, b - 1]   # from the first to the last letter: a comma can hold the pause after the word
        words.append({'text': t, 'start': round(float(S[at[k[0]]]), 3), 'end': round(float(E[at[k[-1]]]), 3)})
    m = difflib.SequenceMatcher(None, [norm(t[0]) for t in tokens(prompt)], [norm(t[0]) for t in T], autojunk=False)
    return words, {i + k: (words[j + k]['start'], words[j + k]['end']) for i, j, n in m.get_matching_blocks() for k in range(n)}
def line_times(lines, prompt, found):
    """Word times per line, spelled as in the script: ({ id: [[word, start, end]] }, [what is missing])."""
    out, lost = {}, []
    for id, W in place(lines, prompt)[0].items():
        row, gone = [], [w for w, a, b in W if a not in found or b - 1 not in found]
        if gone: lost.append(f'{id}: no time for {", ".join(gone)}'); continue
        for w, a, b in W: row.append([w, found[a][0], found[b - 1][1]])
        if any(e < s for _, s, e in row) or any(q[1] < p[1] for p, q in zip(row, row[1:])): lost.append(f'{id}: its times run backwards'); continue
        out[id] = row
    return out, lost
def mp3_seconds(b):
    """Length of a sound file with a constant bit rate, or None if this is not an MP3."""
    i = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]) if b[:3] == b'ID3' and len(b) > 10 else 0
    if len(b) < i + 4 or b[i] != 255 or b[i + 1] & 0xe6 != 0xe2: return None
    kbps = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0][b[i + 2] >> 4]
    return (len(b) - i) / (kbps * 125) if kbps else None

# ---------------------------------------------------------------- ElevenLabs
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None    # following one would send the key to another address
MEANING = {
    'invalid_api_key': f'ElevenLabs does not know this key. Copy it again from your account into {KEY}.', 'missing_api_key': f'ElevenLabs got no key. Set {KEY}.',
    'insufficient_permissions': 'This key may not make speech. Allow it "Text to Speech" in your ElevenLabs account.', 'subscription_required': 'Your ElevenLabs plan does not include this.',
    'feature_not_available': 'Your ElevenLabs plan does not include this.', 'voice_access_denied': 'Your account may not use this voice. Add it to your voices on ElevenLabs first.', 'model_access_denied': 'Your account may not use this model.',
    'insufficient_credits': 'There is not enough credit left in your ElevenLabs account for this.',
    'voice_not_found': 'ElevenLabs does not know this voice. Check the voice ID (--voice, or "voice" in narration.json), and that the voice is among yours.', 'invalid_voice_id': 'This is not a valid voice ID. Check --voice, or "voice" in narration.json.',
    'model_not_found': 'ElevenLabs does not know this model. Check "model" in narration.json.', 'unsupported_model': 'This address does not accept this model.', 'text_too_long': 'The text of this part is too long for one request.',
}
STATUS = {401: 'ElevenLabs refused the request because of the key or the account.', 402: MEANING['insufficient_credits'], 403: 'ElevenLabs does not allow this with this key.', 404: 'ElevenLabs cannot find what was asked for (voice or model).', 429: 'ElevenLabs is busy, or too many requests came at once. Wait a few minutes and try again.'}
UNSURE = 'The request may still have been carried out and charged. Look at the history in your ElevenLabs account before you try again.'

def get_key():
    key = os.environ.get(KEY, '').strip()
    if not key: raise Stop(f'There is no ElevenLabs key. Set the environment variable {KEY} in this window, then run this again:\n  PowerShell:  $env:{KEY} = "your key"\n  Git Bash:    export {KEY}="your key"\nNothing was sent.')
    if not re.fullmatch(r'[\x21-\x7e]+', key): raise Stop(f'The key in {KEY} contains a space or a sign that no key has. Copy it again. Nothing was sent.')
    return key
def explain(status, body, key, api):
    """An error answer in plain words, with ElevenLabs' own message behind it."""
    code = msg = ''
    try:
        d = json.loads(body); d = d.get('detail', d) if isinstance(d, dict) else d
        if isinstance(d, list): msg = '; '.join(f'{".".join(map(str, x.get("loc", [])))}: {x.get("msg", "")}' for x in d)
        elif isinstance(d, dict): code, msg = str(d.get('code') or d.get('status') or ''), str(d.get('message') or '')
        else: msg = str(d)
    except (ValueError, AttributeError, TypeError): pass
    text = MEANING.get(code) or STATUS.get(status) or ('ElevenLabs has a problem of its own.' if status >= 500 else 'ElevenLabs waited too long for the request.' if status == 408 else 'ElevenLabs did not accept the request.')
    if code in ('unsupported_model', 'model_not_found', 'model_access_denied') and api == 'speech': text += ' ElevenLabs also offers its newest models at a second address: try --api dialogue.'
    if status >= 500 or status == 408: text += ' ' + UNSURE   # the work may have been done before the error came
    return f'{text}\n(HTTP {status}{", " + code if code else ""}{": " + msg[:400] if msg else ""})'.replace(key, '***')

def request(api, voice, model, prompt, key):
    if not (SERVER.startswith('https://') or SERVER.startswith('http://127.0.0.1:')): raise Stop('The key is only sent over an encrypted connection.')
    if api == 'dialogue': path, body = '/v1/text-to-dialogue/with-timestamps', {'inputs': [{'text': prompt, 'voice_id': voice}], 'model_id': model}
    else: path, body = f'/v1/text-to-speech/{voice}/with-timestamps', {'text': prompt, 'model_id': model}
    return urllib.request.Request(f'{SERVER}{path}?output_format={FORMAT}', json.dumps(body).encode(), {'Content-Type': 'application/json', 'Accept': 'application/json', 'xi-api-key': key}, method='POST')
def generate(api, voice, model, prompt, key, timeout=300):
    """One paid request. Returns (answer, headers). It is repeated only when the service says that it was too busy to take it."""
    opener = urllib.request.build_opener(NoRedirect)
    for wait in (*WAITS, None):
        try:
            with opener.open(request(api, voice, model, prompt, key), timeout=timeout) as f: head, raw = f.headers, f.read()
        except urllib.error.HTTPError as e:
            try: body = e.read()
            except OSError: body = b''
            if e.code == 429 and wait is not None: print(f'  ElevenLabs is busy. Trying again in {wait} s.', flush=True); time.sleep(wait); continue
            raise Stop(explain(e.code, body, key, api))
        except urllib.error.URLError as e:
            why = e.reason
            if isinstance(why, ssl.SSLError): raise Stop('No safe connection to ElevenLabs: its certificate could not be checked. Look at the date of this computer, or at a filter in your network. The key was not sent.')
            if isinstance(why, (socket.gaierror, ConnectionRefusedError)): raise Stop('ElevenLabs cannot be reached. Is this computer online? This request was not sent.')
            raise Stop(f'The connection to ElevenLabs failed ({type(why).__name__}). {UNSURE}')
        except (TimeoutError, http.client.HTTPException, ConnectionError) as e: raise Stop(f'The connection to ElevenLabs broke off before the answer was complete ({type(e).__name__}). {UNSURE}')
        try:
            d = json.loads(raw); d['sound'] = base64.b64decode(d.pop('audio_base64'), validate=True)
            return d, head
        except (ValueError, KeyError, TypeError, AttributeError): raise Stop('ElevenLabs answered, but not in the form its documentation describes, so there is no sound to save. ' + UNSURE)

# ---------------------------------------------------------------- commands
def write(path, data):
    tmp = path + '.part'
    with open(tmp, 'wb') as f: f.write(data)
    os.replace(tmp, path)
def pretty(o):
    """JSON with one word per row."""
    t = re.sub(r'\[\n\s+("(?:\\.|[^"\\])*",)\n\s+([\d.]+,)\n\s+([\d.]+)\n\s+\]', r'[\1 \2 \3]', json.dumps(o, ensure_ascii=False, indent=1))
    return re.sub(r'\{\n\s+("text": .*)\n\s+("start": .*)\n\s+("end": .*)\n\s+\}', r'{ \1 \2 \3 }', t).encode('utf-8')
def entries(take, times): return {id: {'take': take, 'from': W[0][1], 'to': W[-1][2], 'words': W} for id, W in times.items()}

def cmd_show(a):
    r = read_recipe(); print(f'Voice  {r["voice"].get("name", "?")}  ({r["voice"]["id"]})\nModel  {r["model"]}, {r["takes"]} takes of each part\nStyle  {r.get("style", "")}\n\nline     from      to   slot  words  per s'); n = s = 0
    for l in r['lines']:
        w, d = len(spoken(l['text'])), l['by'] - l['at']; n += w; s += d
        print(f'{l["id"]:5} {l["at"]:7.1f} {l["by"]:7.1f} {d:6.1f} {w:6} {w / d if d > 0 else 0:6.2f}  {l["text"]}')
    print(f'all{"":17} {s:6.1f} {n:6} {n / s:6.2f}  (ALS counts as three words, TDP-43 as five)\n')
    for p in r['parts']: print(f'{p["id"]}  {p["lines"][0]} to {p["lines"][1]}, {len(p["prompt"]):,} characters sent')

def cmd_check(a):
    r = read_recipe(); bad, say = check(r, *read_timing(), api=a.api)
    for x in say: print('note     ' + x)
    for x in bad: print('PROBLEM  ' + x)
    if bad: raise Stop(f'{len(bad)} problem{"s" if len(bad) > 1 else ""}. Mend narration.json or timing.js.')
    print(f'The recipe is sound: {len(r["lines"])} lines in {len(r["parts"])} parts, every word in its place, at most {max(len(spoken(l["text"])) / (l["by"] - l["at"]) for l in r["lines"]):.2f} words per second, and timing.js says the same.')

def cmd_make(a):
    r = read_recipe(); bad = check(r, *read_timing(), api=a.api)[0]
    if bad: raise Stop('The recipe has problems, so no credits are spent. Run  python tools/voice.py check')
    parts = [p for p in r['parts'] if not a.part or p['id'] == a.part]; takes = r['takes'] if a.takes is None else a.takes; voice = a.voice or r['voice']['id']; name = a.name or time.strftime('%Y-%m-%d-%H%M%S')
    if not parts: raise Stop(f'There is no part "{a.part}". There are: {", ".join(p["id"] for p in r["parts"])}')
    if not 1 <= takes <= 5: raise Stop('--takes must be 1 to 5.')
    if not re.fullmatch(r'[A-Za-z0-9]{8,40}', voice): raise Stop('That is not a voice ID. It is about 20 letters and digits, shown with the voice on ElevenLabs. Nothing was sent.')
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,40}', name): raise Stop('--name may contain small letters, digits and hyphens.')
    folder = os.path.join(HOME, 'voice-' + name); rel = os.path.relpath(folder, ROOT).replace(os.sep, '/'); size = sum(len(p['prompt']) for p in parts) * takes
    if os.path.exists(folder): raise Stop(f'{rel} exists already. Choose another --name; nothing is ever overwritten.')
    print(f'{len(parts)} part{"s" * (len(parts) > 1)} × {takes} take{"s" * (takes > 1)} = {len(parts) * takes} requests, {size:,} characters in all ([tags] included).')
    print(f'Voice {r["voice"].get("name", "?") if voice == r["voice"]["id"] else voice}, model {r["model"]}. Saved in {rel}/')
    print(f'THIS COSTS CREDITS. ElevenLabs charges by the character and your plan sets the rate' + (f'; the list price on {PRICE_DAY} would make this about {size * PRICE / 1000:.2f} US dollars.' if r['model'] == 'eleven_v4' else '.'), flush=True)
    key = get_key()
    if not a.yes:
        try: ok = input('Type yes to go on: ').strip().lower() == 'yes'
        except EOFError: ok = False
        if not ok: raise Stop('Stopped. Nothing was sent, nothing was charged.')
    try:   # before anything is paid for: can the longest file name be written here?
        os.makedirs(folder); probe = os.path.join(folder, max((p['id'] for p in parts), key=len) + '-1.alignment.json'); write(probe, b'{}'); os.remove(probe)
    except OSError as e:
        with contextlib.suppress(OSError): os.rmdir(folder)
        raise Stop(f'Cannot save in {rel}/ ({e.strerror}). Is the disk full, or the folder path too long? Nothing was sent.')
    made, warn = {p['id']: {} for p in parts}, []   # made: part → take → word times per line
    source = {'provider': 'ElevenLabs', 'voice': r['voice'].get('name', voice) if voice == r['voice']['id'] else voice, 'id': voice, 'model': r['model']}
    try:
        for p in parts:
            L = lines_of(r, p)
            for k in range(1, takes + 1):
                t = f'{p["id"]}-{k}'; print(f'{t} … ', end='', flush=True); d, head = generate(a.api, voice, r['model'], p['prompt'], key)
                write(os.path.join(folder, t + '.mp3'), d['sound'])      # first of all: this is what was paid for
                al = d.get('alignment'); write(os.path.join(folder, t + '.alignment.json'), json.dumps({'alignment': al, 'normalized_alignment': d.get('normalized_alignment')}, ensure_ascii=False).encode('utf-8'))
                sec, words = mp3_seconds(d['sound']), []; cost = head.get('character-cost')
                try: words, found = word_times(p['prompt'], al)
                except (KeyError, TypeError, ValueError, IndexError) as e: warn.append(f'{t}: the sound is saved, but it came without usable word times ({e if al else "none in the answer"})')
                else:
                    made[p['id']][k], lost = line_times(L, p['prompt'], found); warn += [f'{t} {x}' for x in lost]; rows = [made[p['id']][k][l['id']] for l in L if l['id'] in made[p['id']][k]]
                    warn += [f'{t}: only {q[0][1] - w[-1][2]:.2f} s between "{w[-1][0]}" and "{q[0][0]}". The cutter reads up to 0.4 s past a line, so listen to that cut' for w, q in zip(rows, rows[1:]) if q[0][1] - w[-1][2] < GAP]
                    if sec and words and words[-1]['end'] > sec + 0.2: warn.append(f'{t}: its word times go past the end of the sound')
                if sec is None: warn.append(f'{t}.mp3 does not look like an MP3')
                info = {'about': 'One ElevenLabs take. words: seconds in the MP3 of the same name.', 'made': time.strftime('%Y-%m-%d %H:%M'), 'source': source, 'api': a.api, 'request_id': head.get('request-id'), 'characters_sent': len(p['prompt']), 'character_cost': cost, 'seconds': sec and round(sec, 2), 'prompt': p['prompt'], 'words': words, 'lines': entries(t, made[p['id']].get(k, {}))}
                write(os.path.join(folder, t + '.json'), pretty(info).replace(key.encode(), b'***'))
                print(f'{f"{sec:.1f} s, " if sec else ""}{len(d["sound"]) / 1e6:.2f} MB{f", cost {cost} credits" if cost else ""}', flush=True)
    except (Stop, KeyboardInterrupt, OSError) as e:
        print('failed'); done = [f for f in sorted(os.listdir(folder)) if f.endswith('.mp3')]
        if done: finish(parts, r, made, warn, folder, rel, name, takes, source); print(f'\nNot everything was made. Saved in {rel}/: {", ".join(done)}. For the rest use --part and --takes.')
        else:
            with contextlib.suppress(OSError): os.rmdir(folder)
        if isinstance(e, OSError): raise Stop(f'A file could not be saved ({e.strerror}). The sound that was just made is in the history of your ElevenLabs account.')
        raise e if isinstance(e, Stop) else Stop('Stopped by you. ' + UNSURE)
    finish(parts, r, made, warn, folder, rel, name, takes, source)

def finish(parts, r, made, warn, folder, rel, name, takes, source):
    """Chooses a take for each part, writes words.json, prints what was measured and what to do next."""
    plan = {}; print(f'\nLength of each line in seconds, from the word times (slot, then take 1{" to " + str(takes) if takes > 1 else ""}; ! = longer than its slot):')
    for p in parts:
        L, M = lines_of(r, p), made[p['id']]; long = lambda k, l: M[k][l['id']][-1][2] - M[k][l['id']][0][1] if l['id'] in M.get(k, {}) else None
        for l in L: print(f'  {l["id"]} {l["by"] - l["at"]:6.1f}  ' + ''.join('     –' if long(k, l) is None else f'{long(k, l):6.2f}' + ('!' if long(k, l) > l['by'] - l['at'] else ' ') for k in range(1, takes + 1)))
        good = sorted((sum(long(k, l) is None for l in L), round(sum(max(0, long(k, l) - (l['by'] - l['at'])) for l in L if long(k, l) is not None), 1), k) for k in M)
        if not good or not any(M[good[0][2]].values()): continue
        k = good[0][2]; print(f'  {p["id"]}: take {k} is used' + (f' ({good[0][1]:.1f} s over its slots in all; the others: {", ".join(f"take {g[2]} {g[1]:.1f} s" for g in good[1:])})' if len(good) > 1 else ''))
        plan.update(entries(f'{p["id"]}-{k}', M[k]))
    if plan: write(os.path.join(folder, 'words.json'), pretty({'note': 'Which take each line comes from, and when ElevenLabs says its words are spoken (seconds in the MP3). Written by tools/voice.py, read by ../cut-takes.js. The take was chosen by length only; nobody listened.', 'source': source, 'lines': plan}))
    for w in warn: print('note  ' + w)
    if not plan: return print(f'\nThe sound is in {rel}/, but without word times the takes cannot be cut from here.')
    arg = json.dumps({'voice': name}, separators=(',', ':')); cut = 'python tools/soma.py script film/audio/eleven/cut-takes.js --args '
    print(f'\nSaved in {rel}/. Listen to the MP3 files: this program cannot tell whether they sound right.\nNext, cut the takes (this replaces the cut lines in film/audio/takes/), then place them in the film:')
    if os.name == 'nt': print(f"  PowerShell:  {cut}'{arg.replace(chr(34), chr(92) + chr(34))}'\n  Git Bash:    {cut}'{arg}'\n  then:        python tools/soma.py script film/audio/render-voice.js")
    else: print(f"  {cut}'{arg}'\n  python tools/soma.py script film/audio/render-voice.js")

def main(argv=None):
    A = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); S = A.add_subparsers(dest='cmd', required=True); S.add_parser('show', help='print the script')
    s = S.add_parser('check', help='check the recipe'); s.add_argument('--api', choices=('speech', 'dialogue'), default='speech')
    s = S.add_parser('make', help='generate the voice (costs credits)'); s.add_argument('--part'); s.add_argument('--takes', type=int); s.add_argument('--voice'); s.add_argument('--name'); s.add_argument('--api', choices=('speech', 'dialogue'), default='speech'); s.add_argument('--yes', action='store_true')
    a = A.parse_args(argv)
    try: {'show': cmd_show, 'check': cmd_check, 'make': cmd_make}[a.cmd](a); return 0
    except Stop as e: print(f'\n{e}', flush=True); return 1

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8', errors='replace'); sys.exit(main())
