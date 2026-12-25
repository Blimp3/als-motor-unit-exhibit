#!/usr/bin/env python3
"""Everything another computer needs to draw a part of the film, in one small file. No sound, no pictures, no keys, no notes: only the code and data that the picture is made of.

  python tools/pack.py                                  writes out/soma-draw.zip
  python tools/pack.py --root some/copy --out x.zip     from another copy of the project

There: unpack, then for example    python3 tools/soma.py film --out media/the-message.mp4 --part 2/6
Back here: put the files of its out/frames/media-the-message/ into the same folder of this project and run the same command without --part.
The bytes of every file stay as they are. That matters: stored frames are only accepted if they were made from exactly the same code.

  python tools/nine.py draw out/nine                    first the nine reference pictures, from the code of today
  python tools/pack.py --there --nine out/nine          out/soma-there.zip: everything that tools/render-there.py needs to make the finished films on a rented computer

--there also packs the sound mix, and leaves out what the film does not need (recordings, notes, sources, the explorer). --nine adds the reference pictures, and refuses them if they were drawn from other code.
Before it packs, it asks the film command whether the mix can be used, and looks into every file for keys, mail addresses and folders of this computer. --forbid Anna,Bert: words that may not be in it either.
It cannot know which words are names of people: say them. At the end it lists every file that is in the package."""
import argparse, importlib.util, json, os, re, sys, zipfile
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TOPS, ONE = ('engine', 'film', os.path.join('data', 'trajectories')), ('render.html', os.path.join('tools', 'soma.py'), os.path.join('tools', 'probe.py'))

def files(root):
    """The same files that tools/soma.py freezes before a render, plus the two tools."""
    out = [f for f in ONE if os.path.isfile(os.path.join(root, f))]
    for top in TOPS:
        for d, _, names in os.walk(os.path.join(root, top)): out += [os.path.relpath(os.path.join(d, n), root) for n in names if n.endswith(('.js', '.json'))]
    return sorted(f.replace(os.sep, '/') for f in out)

THERE = [f'tools/{n}' for n in ('encode.py', 'nine.py', 'onecard.c', 'render-there.py', 'soma.py')]; SOUND = 'film/audio/mix.wav'; NINE = 'nine/'
SPARE = re.compile(r'film/audio/(?!voice\.json$)|film/(references|biology|biology-map)\.js$|data/|tools/probe\.py$')      # the film never opens these
SECRET = {'a key': rb'-----BEGIN [A-Z ]*PRIVATE KEY|\b(sk|xi|ghp|gho|rpa|hf)_[A-Za-z0-9]{20,}|\bsk-[A-Za-z0-9_-]{20,}|\bAKIA[A-Z0-9]{16}\b|\bAIza[A-Za-z0-9_-]{30,}', 'a mail address': rb'[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z]{2,}', 'a folder of a computer': rb'[A-Za-z]:[\\/]+Users[\\/]+\w|/home/\w|/Users/\w'}

def there(root, nine=None, forbid=()):
    """What goes into the package for tools/render-there.py: (name in the package -> bytes, or the path of a file), and what is wrong, in words."""
    spec = importlib.util.spec_from_file_location('soma_to_pack', os.path.join(root, 'tools', 'soma.py')); S = importlib.util.module_from_spec(spec); sys.dont_write_bytecode = True; spec.loader.exec_module(S)      # the film command of the code that is packed
    P = {f: os.path.join(root, f) for f in sorted({*(f for f in files(root) if not SPARE.match(f)), *THERE})}; bad = [f'{f} is missing' for f in P if not os.path.isfile(P[f])]
    if bad: return P, bad
    why = S.sound(argparse.Namespace(audio=SOUND, film='film/film.js'), S.duration())
    if why: bad.append(why)
    else:
        with open(os.path.join(root, 'film/audio/made.json'), encoding='utf8') as f: P['film/audio/made.json'] = json.dumps(dict(mix=json.load(f)['mix']), indent=1).encode()      # which voice is in the mix. The rest of this note is about the recordings
        P[SOUND] = os.path.join(root, SOUND)
    for f, x in P.items():
        if f == SOUND: continue
        if isinstance(x, bytes): b = x
        else:
            with open(x, 'rb') as g: b = g.read()
        for what, form in SECRET.items():
            if m := re.search(form, b): bad.append(f'{f} holds {what}: {m[0][:12].decode("latin1")}... (byte {m.start()})')
        for w in forbid:
            if re.search(rf'\b{re.escape(w)}\b', b.decode('utf8', 'replace'), re.I): bad.append(f'{f} holds the word {w}')
    if nine:
        sys.path.insert(0, os.path.join(HERE, 'tools')); import nine as N; wrong = N.faults(nine, src=root); fix = f'. Draw them again: python tools/nine.py draw {nine}'
        if wrong: bad.append('the reference pictures do not belong to this code: ' + ', '.join(wrong) + fix)
        elif lost := sorted(f for f in N.used(nine) if f not in P and os.path.isfile(os.path.join(root, f))): bad.append(f'the film needs files that would not be in the package: {", ".join(lost)}. SPARE in tools/pack.py is wrong')
        else: P.update({NINE + w + end: os.path.join(nine, w + end) for w in sorted(N.WORLDS) for end in ('.frames', '.frames.json')})
    return P, bad

def main():
    A = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); A.add_argument('--root', default=HERE); A.add_argument('--out', help='default out/soma-draw.zip, or out/soma-there.zip'); A.add_argument('--there', action='store_true', help='the package for tools/render-there.py: code, sound mix and tools'); A.add_argument('--nine', metavar='FOLDER', help='with --there: also the nine reference pictures that lie in this folder'); A.add_argument('--forbid', default='', help='with --there: words that may not be in any file, for example names. Commas between them')
    a = A.parse_args(); out = a.out or os.path.join(HERE, 'out', 'soma-there.zip' if a.there else 'soma-draw.zip')
    if (a.nine or a.forbid) and not a.there: A.error('--nine and --forbid belong to --there')
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    if a.there: P, bad = there(a.root, a.nine, [w.strip() for w in a.forbid.split(',') if w.strip()])
    else: P, bad = {f: os.path.join(a.root, f) for f in files(a.root)}, []
    if bad: print('\n'.join(['No package was made.', *(f'  {x}' for x in bad)])); return 1
    with zipfile.ZipFile(out + '.part', 'w', zipfile.ZIP_DEFLATED) as z:
        for f, x in P.items(): z.writestr('soma/' + f, x) if isinstance(x, bytes) else z.write(x, 'soma/' + f)
    os.replace(out + '.part', out)
    if a.there:
        with zipfile.ZipFile(out) as z: [print(f'{i.file_size:>10}  {i.filename}') for i in z.infolist()]
        if not a.nine: print('[warn] without --nine there are no reference pictures in it, and tools/render-there.py will not start without --without-reference')
    print(f'{out}: {len(P)} files, {os.path.getsize(out) / 1e6:.2f} MB'); return 0

if __name__ == '__main__': sys.exit(main())
