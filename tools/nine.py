#!/usr/bin/env python3
"""Does another graphics card draw the film like the one at home? Nine pictures answer that, one for each world of the film. Python standard library only.

  python tools/nine.py draw out/nine                                  draw the nine here, from the code of today. Once, when the film is frozen
  python tools/nine.py draw out/nine/card1 --card 1 --browsers 3      the same on graphics card 1 (tools/onecard.c), with three browsers
  python tools/nine.py compare out/nine/card0 out/nine/card1 --reference out/nine       are the cards alike, and are they like the pictures at home?

The pictures are drawn in the very same way as the film: the workers of tools/soma.py film draw them, and they are stored as files of frames (axon.frames and so on), each with its .json that says from which code.
So this tests exactly the bytes that go into the film, and tools/pack.py can refuse pictures that were drawn from other code.

What counts as different: each picture is cut into blocks of 8x8 points. A block may not lose more than 40 % of its light, in neither direction (blocks that are nearly black on both sides do not count),
and no block may differ by 20 of 255 or more. Two good cards round differently: an RTX 4090 and an RTX A4500 differed by at most 11.7. The cards of one computer must give the same bytes.
Exit code: 0 = right, 3 = a picture is wrong, 1 = it could not be done. --look FOLDER also writes the pictures as .jpg for people (needs ffmpeg). tools/render-there.py does all of this before it makes a film."""
import argparse, collections, concurrent.futures, contextlib, hashlib, json, multiprocessing, os, re, subprocess, sys, threading, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.dont_write_bytecode = True
import encode as E, soma as S
WORLDS = dict(axon=61, transport=70, neuron=50, cord=37, junction=80, unit=92, body=8, person=180, path=28.5)      # second of the film. In this order, because neighbours share a scene
SIZE, FPS, SAMPLES = '1920x1080', 60, 24
LOSES, DARK, MOST = .4, 12, 20      # a block may lose this share of its light, blocks under this light do not count, and this is too much difference (of 255)
WRONG = 3

def want(size=SIZE, samples=SAMPLES): return dict(film='film/film.js', size=size, fps=FPS, samples=samples, captions=True, form=S.FORM)      # the same settings as tools/soma.py film writes down
def place(world): f = round(WORLDS[world] * FPS); return dict(name=world + '.frames', a=f, b=f + 1, clip=None)

def faults(folder, size=SIZE, samples=SAMPLES, src=None):
    """Which of the nine cannot be used, and why, in words. Asked like the film command asks: whole, for these settings, and drawn from exactly the code that lies in src (or here)."""
    root, known, bad = src or S.ROOT, {}, []
    for w in WORLDS:
        with contextlib.suppress(OSError, ValueError, KeyError, TypeError):
            with open(os.path.join(folder, w + '.frames.json'), encoding='utf8') as f: known.update({k: S.sha(os.path.join(root, k)) for k in json.load(f)['files'] if k not in known})      # looked at here, because the film command would fetch a missing file from its own project
        why = S.fault(os.path.join(folder, w + '.frames'), want(size, samples), place(w), root, known)
        if why: bad.append(f'{w} is {why}')
    return bad

def used(folder):
    """Every file of the code that the nine pictures were drawn from."""
    out = set()
    for w in WORLDS:
        with open(os.path.join(folder, w + '.frames.json'), encoding='utf8') as f: out |= set(json.load(f)['files'])
    return out

def draw(to, card=None, browsers=1, size=SIZE, samples=SAMPLES, only=None, say=print):
    """Draw the nine into a folder in out/. Each browser gets neighbours first, because building a scene takes longer than drawing a picture. A picture that fails is tried once more."""
    rel = os.path.relpath(os.path.abspath(to), S.ROOT).replace(os.sep, '/')
    if not rel.startswith('out/'): raise E.Stop(f'the pictures must go into a folder in out/, not {to}')
    full = os.path.join(S.ROOT, rel); os.makedirs(full, exist_ok=True); src = os.path.join(S.ROOT, S.FRAMES, 'code', 'nine-' + re.sub(r'\W+', '-', rel)); S.freeze(src, ['film/film.js']); names = [w for w in WORLDS if not only or w in only]; n = max(1, min(browsers, len(names)))
    for w in names:
        for end in ('.frames', '.frames.json'): E.remove(os.path.join(full, w + end))
    rows = [names[k * len(names) // n:(k + 1) * len(names) // n] for k in range(n)]; lock, hold, made = threading.Lock(), S.leash(), want(size, samples); job = dict(made, mode='frames', dir=rel, qp=24, audio='', probe=False, part='nine')
    def missing(): known = {}; return [w for w in names if S.fault(os.path.join(full, w + '.frames'), made, place(w), src, known)]
    def feed(k):
        with lock:
            row = rows[k] or max(rows, key=len)
            if not row: return None
            return place(row.pop(0) if row is rows[k] else row.pop())
    def one(k): return S.run(job, timeout=300, tag=f'[{k}] ', src=src, want=made, feed=lambda: feed(k), card=card)
    for turn in (1, 2):
        with concurrent.futures.ThreadPoolExecutor(n) as pool:
            try: list(pool.map(one, [k for k in range(n) if rows[k]]))
            except KeyboardInterrupt: S.STOP.set(); raise      # else the browsers go on
        lost = missing()
        if not lost: break
        if turn == 1 and not S.STOP.is_set(): say(f'{", ".join(lost)}: once more'); rows[:] = [lost] + [[] for _ in range(n - 1)]
        else: raise E.Stop(f'these pictures could not be drawn: {", ".join(lost)}. The reason is above')
    say(f'{len(names)} pictures are in {rel}/, drawn by {S.card(os.path.join(full, names[0] + ".frames"))}'); return hold

def raw(path):
    """(header, the picture as NV12 bytes). The checksum is looked at on the way."""
    h, at, size = E.head(path)
    if h.get('form') != E.FORM or len(h['frames']) != 1 or at + h['bytes'][0] != size: raise E.Stop(f'{path} is not one picture of the form of today')
    return h, E.unpack((path, at, h['bytes'][0], h['sums'][0], h['frames'][0]), h['W'], h['H'])

def light(d, W, H):
    """The mean of red, green and blue in every block of 8x8 points, 0 to 255. The stored picture has brightness for each point and colour for each 2x2 points; turning that back is a sum, so the mean of a block needs only its means."""
    out, px, d = [], W * H, memoryview(d)
    for y in range(H // 8):
        a = y * 8 * W; b = px + y * 4 * W; luma = [sum(t) for t in zip(*(d[a + i * W:a + i * W + W] for i in range(8)))]; both = [sum(t) for t in zip(*(d[b + i * W:b + i * W + W] for i in range(4)))]
        out += [255 * ((sum(luma[x:x + 8]) / 64 - 16) / 219 + .556090 * (sum(both[x:x + 8:2]) / 16 - 128) / 224 + .368893 * (sum(both[x + 1:x + 8:2]) / 16 - 128) / 224) for x in range(0, W // 8 * 8, 8)]      # Cb and Cr take turns
    return out

def judge(p, q, W):
    """Picture p against the reference q, both as light() gives them."""
    diff = [abs(x - y) for x, y in zip(p, q)]; most = max(range(len(diff)), key=diff.__getitem__); bw = W // 8; at = lambda i: [i % bw * 8, i // bw * 8]
    dark = [i for i in range(len(p)) if q[i] > DARK and p[i] < (1 - LOSES) * q[i]]; bright = [i for i in range(len(p)) if p[i] > DARK and q[i] < (1 - LOSES) * p[i]]
    return dict(ok=not dark and not bright and diff[most] < MOST, darker=len(dark), brighter=len(bright), largest=round(diff[most], 1), at=at(most), mean=round(sum(diff) / len(diff), 3), blocks=len(diff), places=[at(i) for i in (dark + bright)[:4]])

def one(job):
    """All cards and the reference for one world."""
    world, cards, reference, look, ffmpeg = job
    try:
        P = [raw(os.path.join(c, world + '.frames')) for c in cards]; sizes = {(h['W'], h['H'], h['frames'][0]) for h, _ in P}; own = [hashlib.sha256(d).hexdigest()[:20] for _, d in P]; R = raw(os.path.join(reference, world + '.frames')) if reference else None
        if R: sizes.add((R[0]['W'], R[0]['H'], R[0]['frames'][0]))
        if len(sizes) != 1: raise E.Stop('the pictures have different sizes or show different moments')
        W, H, _ = sizes.pop(); first = {s: own.index(s) for s in own}; L = {s: light(P[i][1], W, H) for s, i in first.items()}; ref = light(R[1], W, H) if R else None      # the same bytes are measured once
        out = dict(world=world, sums=own, against=[judge(L[s], ref, W) if R else None for s in own], cards=[judge(L[s], L[own[0]], W) for s in own], drawn=[h.get('gpu') for h, _ in P], home=R and R[0].get('gpu'))
        if look:
            for name, d in ([('home', R[1])] if R else []) + [(os.path.basename(os.path.normpath(cards[i])), P[i][1]) for i in first.values()]: picture(ffmpeg, d, W, H, os.path.join(look, f'{world}-{name}.jpg'))
        return out
    except (E.Stop, OSError, ValueError, KeyError, TypeError) as e: return dict(world=world, trouble=str(e) or type(e).__name__)

def picture(ffmpeg, d, W, H, path, more=()):
    """For people. If it cannot be written, the comparison counts all the same."""
    marks = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']; scale = 'scale=in_color_matrix=bt709:in_range=tv:out_color_matrix=bt601:out_range=pc'
    try: r = subprocess.run([*E.program(ffmpeg), '-hide_banner', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pixel_format', 'nv12', '-video_size', f'{W}x{H}', *marks, '-i', 'pipe:0', '-vf', ','.join([scale + (':w=640:h=-2' if more else ''), 'format=yuvj444p', *more]), '-frames:v', '1', '-q:v', '2', path], input=d, capture_output=True, timeout=60); return r.returncode == 0
    except (OSError, subprocess.SubprocessError): return False

def compare(cards, reference=None, look=None, ffmpeg='ffmpeg', workers=None, say=print):
    """cards: a folder for each card. Returns dict(ok, alike, right, pictures): alike = the cards in groups that drew the same bytes, right = for each card, whether it draws like the reference."""
    if look: os.makedirs(look, exist_ok=True)
    jobs = [(w, cards, reference, look, ffmpeg) for w in sorted(WORLDS)]; workers = workers or max(1, min(len(jobs), (os.cpu_count() or 2) // 2)); names = [os.path.basename(os.path.normpath(c)) for c in cards]
    if workers == 1: rows = list(map(one, jobs))
    else:
        with concurrent.futures.ProcessPoolExecutor(workers, mp_context=multiprocessing.get_context('spawn')) as pool: rows = list(pool.map(one, jobs))
    lost = [r for r in rows if 'trouble' in r]
    if lost: raise E.Stop('; '.join(f'{r["world"]}: {r["trouble"]}' for r in lost))
    groups = collections.defaultdict(list); [groups[tuple(r['sums'][i] for r in rows)].append(i) for i in range(len(cards))]; right = [all(r['against'][i]['ok'] for r in rows) if reference else None for i in range(len(cards))]
    for r in rows:
        same = len(set(r['sums'])) == 1; text = []
        for i in ([0] if same else range(len(cards))):
            x = r['against'][i]; who = '' if same else f'{names[i]}: '
            if x: text.append(who + ('right' if x['ok'] else 'WRONG') + f', largest difference {x["largest"]} of 255 at {x["at"][0]},{x["at"][1]}' + (f', {x["darker"]} blocks lost light' if x['darker'] else '') + (f', {x["brighter"]} blocks have light that the reference has not' if x['brighter'] else '') + (f' (first at {x["places"][0][0]},{x["places"][0][1]})' if x['places'] else ''))
            elif i: y = r['cards'][i]; text.append(f'{who}NOT the same as {names[0]}, largest difference {y["largest"]} of 255 at {y["at"][0]},{y["at"][1]}')
        if len(cards) > 1: text.append(f'all {len(cards)} cards gave the same bytes' if same else 'the cards gave DIFFERENT bytes')
        elif not reference: text.append('drawn, compared with nothing')
        say(f'  {r["world"]:<10} ' + '. '.join(text))
    out = dict(ok=len(groups) == 1 and all(x is not False for x in right), alike=sorted(groups.values(), key=lambda g: (-len(g), g[0])), right=right, compared=bool(reference), pictures=rows, drawn=rows[0]['drawn'], home=rows[0]['home'])
    if look:      # everything on one page: the reference on the left, the first card on the right, one world in each row
        both = [raw(os.path.join(c, w + '.frames')) for w in sorted(WORLDS) for c in ([reference] if reference else []) + [cards[0]]]; h = both[0][0]; picture(ffmpeg, b''.join(d for _, d in both), h['W'], h['H'], os.path.join(look, 'nine-worlds.jpg'), [f'tile={2 if reference else 1}x9'])
    return out

def main():
    A = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); B = A.add_subparsers(dest='cmd', required=True)
    s = B.add_parser('draw'); s.add_argument('to', help='a folder in out/'); s.add_argument('--card'); s.add_argument('--browsers', type=int, default=1); s.add_argument('--size', default=SIZE); s.add_argument('--samples', type=int, default=SAMPLES); s.add_argument('--only', help='some of them, for example axon,body')
    s = B.add_parser('compare'); s.add_argument('cards', nargs='+', help='a folder for each card'); s.add_argument('--reference'); s.add_argument('--look', help='also write pictures for people into this folder'); s.add_argument('--note', help='write what was measured into this file'); s.add_argument('--ffmpeg', default=os.environ.get('SOMA_FFMPEG') or 'ffmpeg'); s.add_argument('--workers', type=int)
    a = A.parse_args(); t = time.time(); only = [w for w in (getattr(a, 'only', None) or '').split(',') if w]
    if set(only) - set(WORLDS): A.error(f'--only knows {", ".join(WORLDS)}')
    try:
        if a.cmd == 'draw': hold = draw(a.to, a.card, a.browsers, a.size, a.samples, only, lambda x: print(x, flush=True)); print(f'{time.time() - t:.0f} s'); return 0
        r = compare(a.cards, a.reference, a.look, a.ffmpeg, a.workers, lambda x: print(x, flush=True))
        if a.note:
            with open(a.note + '.part', 'w', encoding='utf8') as f: json.dump(r, f, indent=1)
            os.replace(a.note + '.part', a.note)
        print(('the pictures are right' if r['compared'] else 'the cards are alike, but nothing said how the pictures should look') if r['ok'] else 'the pictures are NOT right' if False in r['right'] else 'the cards do not draw the same', f'({time.time() - t:.0f} s)', flush=True); return 0 if r['ok'] else WRONG
    except E.Stop as e: print(e, flush=True); return 1
    except KeyboardInterrupt: print('stopped by hand', flush=True); return 1

if __name__ == '__main__': sys.exit(main())
