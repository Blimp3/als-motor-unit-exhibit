#!/usr/bin/env python3
"""How much memory do the hidden browsers take? RAM and graphics memory of each one, every few seconds, for almost no processor time.

  python tools/probe.py 12345 [seconds]     watch one running browser by the process id of its first process
  python tools/probe.py --test known        prove the numbers (half a minute): a hidden browser that takes 40 known textures and gives them back
  python tools/probe.py --test leak         the same with a planted leak: 2 textures more every second. Without a name: both, one after the other
  python tools/probe.py --test leak --smi   with the second way of measuring (whole card only)

  p = Probe(every=3.0); p.watch('w0', pid); ...; p.forget('w0'); r = p.stop()
  r = {"workers": {"w0": {"peakRamMB": n, "peakGpuMB": n or None, "series": [[seconds, ramMB, gpuMB], ...]}}, "gpuTotalMB": n or None, "note": "how it was measured"}

Everything is read with a few system calls from one thread of this Python, so no other program runs beside it and nothing is left over after a crash. Only if Windows has
no graphics counters, one nvidia-smi runs all the time; it is tied to this process and Windows closes it when Python ends, however it ends."""
import ctypes, os, re, shutil, struct, subprocess, sys, threading, time
from ctypes import wintypes as W
MB = 1048576
CARD, OWN = r'\GPU Adapter Memory(*)\Dedicated Usage', r'\GPU Process Memory(*)\Dedicated Usage'

class Entry(ctypes.Structure):   # PROCESSENTRY32W
    _fields_ = [('size', W.DWORD), ('use', W.DWORD), ('pid', W.DWORD), ('heap', ctypes.c_size_t), ('module', W.DWORD), ('threads', W.DWORD), ('parent', W.DWORD), ('prio', W.LONG), ('flags', W.DWORD), ('exe', W.WCHAR * 260)]
class Value(ctypes.Structure):   # PDH_FMT_COUNTERVALUE_ITEM_W with a whole number
    _fields_ = [('name', ctypes.c_wchar_p), ('status', W.DWORD), ('value', ctypes.c_longlong)]

if os.name == 'nt':
    K = ctypes.WinDLL('kernel32'); H = ctypes.c_void_p; K.CreateToolhelp32Snapshot.restype = K.OpenProcess.restype = K.CreateJobObjectW.restype = H
    for f, a in dict(CreateToolhelp32Snapshot=[W.DWORD, W.DWORD], Process32FirstW=[H, H], Process32NextW=[H, H], OpenProcess=[W.DWORD, W.BOOL, W.DWORD], CloseHandle=[H], GetProcessTimes=[H] * 5, GetExitCodeProcess=[H, H], K32GetProcessMemoryInfo=[H, H, W.DWORD],
                     CreateJobObjectW=[H, H], SetInformationJobObject=[H, ctypes.c_int, H, W.DWORD], AssignProcessToJobObject=[H, H]).items(): getattr(K, f).argtypes = a

def ask(pid):
    """A look-only handle. While it is open, Windows gives this number to no other process."""
    return K.OpenProcess(0x1000, False, pid)   # PROCESS_QUERY_LIMITED_INFORMATION

def facts(h):
    """(when it was started, private bytes): what this process alone has asked for, in RAM or in the page file. 0 bytes = it has ended."""
    code = W.DWORD(259)
    if K.GetExitCodeProcess(h, ctypes.byref(code)) and code.value != 259: return 0, 0
    t, m = (ctypes.c_ulonglong * 4)(), ctypes.create_string_buffer(80); struct.pack_into('<I', m, 0, 80); at = ctypes.addressof(t)
    return (t[0] if K.GetProcessTimes(h, at, at + 8, at + 16, at + 24) else 0), (struct.unpack_from('<Q', m, 72)[0] if K.K32GetProcessMemoryInfo(h, m, 80) else 0)

def children():
    """parent id -> ids of its children, for all processes at this moment."""
    out, e, s = {}, Entry(), K.CreateToolhelp32Snapshot(2, 0)
    if s in (None, ctypes.c_void_p(-1).value): return out
    e.size = ctypes.sizeof(e); more = K.Process32FirstW(s, ctypes.byref(e))
    while more: out.setdefault(e.parent, []).append(e.pid); more = K.Process32NextW(s, ctypes.byref(e))
    K.CloseHandle(s); return out

def tree(root, kids):
    """{process id: private bytes} of a browser and everything it started. A child older than its parent only carries a number that was used again, so it is not one of ours."""
    out, todo = {}, [(root, 0)]
    while todo:
        pid, born = todo.pop(); h = ask(pid)
        if h:
            t, b = facts(h); K.CloseHandle(h)
            if b:
                if t < born: continue
                out[pid], born = b, t
        todo += [(k, born) for k in kids.get(pid, []) if k != pid and k not in out]
    return out

class Counters:
    """Windows' own graphics counters, read with pdh.dll: bytes for each process and for each card."""
    def __init__(self):
        self.d = ctypes.WinDLL('pdh'); self.q = ctypes.c_void_p(); self.c = {}; self.d.PdhOpenQueryW.argtypes = [H, ctypes.c_size_t, H]; self.d.PdhAddEnglishCounterW.argtypes = [H, W.LPCWSTR, ctypes.c_size_t, H]
        self.d.PdhCollectQueryData.argtypes = self.d.PdhCloseQuery.argtypes = [H]; self.d.PdhGetFormattedCounterArrayW.argtypes = [H, W.DWORD, H, H, H]
        if self.d.PdhOpenQueryW(None, 0, ctypes.byref(self.q)): raise OSError('no counters')
        for path in (OWN, CARD):          # the English names work in every language of Windows
            self.c[path] = ctypes.c_void_p()
            if self.d.PdhAddEnglishCounterW(self.q, path, 0, ctypes.byref(self.c[path])): self.close(); raise OSError('Windows has no counter ' + path)
        self.read()
        if not self.list(CARD): self.close(); raise OSError('the graphics counters are empty')
    def list(self, path):
        n, k = W.DWORD(0), W.DWORD(0); f = self.d.PdhGetFormattedCounterArrayW; f(self.c[path], 0x400, ctypes.byref(n), ctypes.byref(k), None)
        if not n.value: return []
        n.value += 4096; b = ctypes.create_string_buffer(n.value)      # a little more room: a process may start between the two calls
        if f(self.c[path], 0x400, ctypes.byref(n), ctypes.byref(k), b): return []
        return [(v.name, v.value) for v in ctypes.cast(b, ctypes.POINTER(Value))[:k.value] if v.status in (0, 1)]
    def read(self):
        """({process id: bytes}, bytes in use on the busiest card)"""
        self.d.PdhCollectQueryData(self.q); own = {}
        for name, v in self.list(OWN):    # pid_1234_luid_0x..._phys_0: one line for each card, so add them up
            m = re.match(r'pid_(\d+)_', name)
            if m: own[int(m[1])] = own.get(int(m[1]), 0) + v
        return own, max((v for _, v in self.list(CARD)), default=0)
    def close(self): self.d.PdhCloseQuery(self.q)

class Smi:
    """The second choice: one nvidia-smi that prints a line every few seconds. It only knows the whole card."""
    def __init__(self, every):
        exe = shutil.which('nvidia-smi'); self.last = None
        if not exe: raise OSError('no nvidia-smi')
        self.p = subprocess.Popen([exe, '--query-gpu=memory.used', '--format=csv,noheader,nounits', '-lms', str(int(every * 1000))], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, text=True, creationflags=0x08000000)
        self.job = K.CreateJobObjectW(None, None); info = ctypes.create_string_buffer(144); struct.pack_into('<I', info, 16, 0x2000)   # KILL_ON_JOB_CLOSE: when Python ends, its handle closes, and so does the helper
        K.SetInformationJobObject(self.job, 9, info, 144); K.AssignProcessToJobObject(self.job, int(self.p._handle)); threading.Thread(target=self.listen, daemon=True).start()
    def listen(self):
        for line in self.p.stdout:
            if line.strip().isdigit(): self.last = int(line) * MB     # with several cards the last line counts
    def read(self): return None, self.last
    def close(self): self.p.kill(); self.p.wait(); K.CloseHandle(self.job)

class Probe:
    def __init__(self, every=3.0, smi=False):
        self.every, self.t0, self.lock, self.wake, self.end = max(.2, every), time.time(), threading.Lock(), threading.Event(), False
        self.live, self.data, self.card, self.now, self.cpu, self.trouble, self.gpu = {}, {}, None, 0, 0.0, '', None
        if os.name == 'nt':
            for make in ([] if smi else [Counters]) + [lambda: Smi(self.every)]:
                try: self.gpu = make(); break
                except (OSError, AttributeError) as e: self.trouble += f'{e}. '
        self.th = threading.Thread(target=self.loop, name='probe', daemon=True); self.th.start()
    def watch(self, tag, pid):
        """pid = the first process of one hidden browser. The same tag may be used again for the next browser: its line goes on."""
        self.forget(tag)
        with self.lock: self.data.setdefault(tag, []); self.live[tag] = (pid, ask(pid) if os.name == 'nt' else None)
    def forget(self, tag):
        with self.lock:
            pid, h = self.live.pop(tag, (0, None))
            if h: K.CloseHandle(h)
    def sample(self):
        own, card = self.gpu.read() if self.gpu else (None, None); kids = children(); now = round(time.time() - self.t0, 1)
        if card: self.now, self.card = card, max(self.card or 0, card)
        with self.lock:
            for tag, (pid, _) in self.live.items():
                t = tree(pid, kids)
                if t: self.data[tag].append([now, round(sum(t.values()) / MB, 1), None if own is None else round(sum(own.get(p, 0) for p in t) / MB, 1)])
    def loop(self):
        if os.name != 'nt': return
        while not self.end:               # nothing in here may ever disturb the render: trouble is written down and the next round tries again
            try: self.sample()
            except Exception as e: self.trouble = f'{type(e).__name__}: {e}. '
            self.cpu = time.thread_time(); self.wake.wait(self.every)
    def stop(self):
        self.end = True; self.wake.set(); self.th.join(5); spent, ran = self.cpu, max(.001, time.time() - self.t0)
        for tag in list(self.live): self.forget(tag)
        if self.gpu: self.gpu.close()
        top = lambda s, i: max((x[i] for x in s if x[i] is not None), default=None)
        how = ('Windows counter "GPU Process Memory", dedicated use, added up over the processes of each browser' if isinstance(self.gpu, Counters) else 'nvidia-smi: only the whole card, not each browser' if self.gpu else 'not measured')
        note = (f'One sample every {self.every:g} s, so a short peak between two samples is not seen. MB = 1048576 bytes. RAM: private memory of the browser and all processes it started, with what the graphics driver sets aside for its textures. Graphics memory: {how}. '
                f'gpuTotalMB: the most in use on the card at one time, by all programs. The probe itself took {spent:.2f} s of processor time in {ran:.0f} s ({100 * spent / ran:.2f}% of one thread). {self.trouble}').strip()
        if os.name != 'nt': note = 'Not measured: the probe only knows Windows.'
        return dict(workers={k: dict(peakRamMB=top(s, 1), peakGpuMB=top(s, 2), series=s) for k, s in self.data.items()}, gpuTotalMB=round(self.card / MB, 1) if self.card else None, note=note)

def growth(series, col):
    """MB per minute, the straight line that fits best. A browser that does not leak stays near 0 after its start."""
    s = [(x[0], x[col]) for x in series if x[col] is not None]; n = len(s)
    if n < 3: return 0.0
    mt, mv = sum(t for t, _ in s) / n, sum(v for _, v in s) / n; d = sum((t - mt) ** 2 for t, _ in s)
    return 60 * sum((t - mt) * (v - mv) for t, v in s) / d if d else 0.0

LOAD = """// Made by tools/probe.py --test: takes a known amount of graphics memory. Each texture is 2048 x 2048 x 4 bytes = 16 MB.
export default async ({ job, log }) => {
  const { count, leak } = job.args, S = 2048, gl = new OffscreenCanvas(64, 64).getContext('webgl2', { powerPreference: 'high-performance' }), keep = [], f = gl.createFramebuffer(), rest = s => new Promise(r => setTimeout(r, s * 1000)), mark = n => fetch('/__beat', { method: 'POST', body: String(n) });
  const add = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, S, S); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.clearColor(Math.random(), .5, .2, 1); gl.clear(gl.COLOR_BUFFER_BIT); keep.push(t); };   // drawn into, or the driver may not really take it
  const done = () => { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); if (gl.getError()) throw new Error('WebGL error'); };
  gl.clear(gl.COLOR_BUFFER_BIT); done(); await rest(3); await mark(1); await rest(6);
  if (leak) { for (let i = 0; i < 20; i++) { for (let k = 0; k < leak; k++) add(); done(); await rest(1); } await mark(2); return; }
  await mark(2); for (let i = 0; i < count; i++) add(); done(); await mark(3); await rest(6); await mark(4); keep.forEach(t => gl.deleteTexture(t)); done(); await rest(2); await mark(5); await rest(6); await mark(6);
};
"""
def test(tags, smi=False):
    """One hidden browser at a time: one with 40 textures of 16 MB, one that takes 2 more every second and never gives them back."""
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import soma
    path = 'out/probes/gpu-load.js'; os.makedirs(os.path.join(soma.ROOT, 'out', 'probes'), exist_ok=True)
    with open(os.path.join(soma.ROOT, path), 'w', encoding='utf8') as f: f.write(LOAD)
    p, real, marks, now = Probe(every=.5, smi=smi), subprocess.Popen, {k: {} for k in tags}, []; card = {k: {} for k in tags}; hold = soma.leash(); soma.STOP.clear()
    def popen(a, *r, **k):                # soma.run does not tell the process id, so look over its shoulder while it starts the browser
        q = real(a, *r, **k)
        if isinstance(a, list) and '--headless=new' in a: p.watch(now[0], q.pid)
        return q
    subprocess.Popen = popen
    try:
        for tag in tags:
            now[:] = [tag]; soma.run(dict(mode='script', script=path, args=dict(count=40, leak=0) if tag == 'known' else dict(count=0, leak=2)), timeout=60, tag=f'[{tag}] ', beat=lambda n: (marks[tag].setdefault(n, time.time() - p.t0), card[tag].setdefault(n, p.now / MB))); p.forget(tag)
    finally: subprocess.Popen = real
    r = p.stop(); w = r['workers']; bad = []; col = 2 if any(x['peakGpuMB'] for x in w.values()) else None
    cut = lambda tag, a, b: [x for x in w[tag]['series'] if marks[tag][a] + .6 < x[0] < marks[tag][b] - .1]; mean = lambda s, c: sum(x[c] for x in s) / max(1, len(s))
    for tag in w: print(f'{tag}: peak RAM {w[tag]["peakRamMB"]:.0f} MB, peak graphics memory {w[tag]["peakGpuMB"]} MB, {len(w[tag]["series"])} samples')
    if any(len(marks[k]) < dict(known=6, leak=2)[k] for k in tags): print('FAIL the test page did not finish'); return False
    if col and 'known' in tags:
        a, b, c = (mean(cut('known', *k), 2) for k in ((1, 2), (3, 4), (5, 6))); print(f'40 textures = 640 MB. Before {a:.0f} MB, with them {b:.0f} MB (+{b - a:.0f}), after deleting {c:.0f} MB')
        if abs(b - a - 640) > 32: bad.append('the known textures were not measured as 640 MB')
        if abs(c - a) > 160: bad.append('deleted textures are still counted')      # the driver keeps some of it for the next texture
    if col and 'leak' in tags:
        rest, up = growth(cut('leak', 1, 2)[:9], 2), growth([x for x in w['leak']['series'] if marks['leak'][1] + 7 < x[0] < marks['leak'][2] - .5], 2); secs = marks['leak'][2] - marks['leak'][1] - 6
        print(f'leak: 40 textures in {secs:.1f} s = {640 * 60 / secs:.0f} MB per minute planted, {up:.0f} measured; before it began {rest:.0f}')
        if abs(up - 640 * 60 / secs) > 200 or abs(rest) > 120: bad.append('the planted leak was not measured')
    for k in tags if not col else []:     # only the whole card is known: other programs count too, so the limits are wide
        up = card[k][4] - card[k][2] if k == 'known' else card[k][2] - card[k][1]; print(f'{k}: 640 MB of textures, the whole card grew by {up:.0f} MB')
        if not 440 < up < 900: bad.append('the textures do not show on the whole card (or another program changed its use at the same time: try again)')
    if '-v' in sys.argv: print(marks); [print(tag, *x) for tag in w for x in w[tag]['series']]
    print('whole card, most at one time:', r['gpuTotalMB'], 'MB'); print(r['note'])
    for x in bad: print('FAIL', x)
    print('FAIL' if bad else 'PASS', 'probe'); return not bad

if __name__ == '__main__':
    a = sys.argv[1:]; sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    if '--test' in a: sys.exit(0 if test([k for k in ('known', 'leak') if k in a] or ['known', 'leak'], '--smi' in a) else 1)
    if not a or not a[0].isdigit(): sys.exit(__doc__)
    p = Probe(every=1); p.watch('it', int(a[0])); n = 0; end = time.time() + float(a[1] if len(a) > 1 else 10)
    try:
        while time.time() < end:
            time.sleep(.5); s = p.data['it']
            for t, ram, gpu in s[n:]: print(f'{t:6.1f} s   RAM {ram:7.0f} MB   graphics {gpu} MB', flush=True)
            n = len(s)
    except KeyboardInterrupt: pass
    s = p.data['it']; print(f'grows by {growth(s, 1):.0f} MB RAM and {growth(s, 2):.0f} MB graphics memory per minute' if len(s) > 2 else 'no such process'); print(p.stop()['note'])
