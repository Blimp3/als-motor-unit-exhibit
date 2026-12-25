#!/usr/bin/env python3
"""A stand-in for ffmpeg and ffprobe, for computers without them. Only for tests/encode_test.py: it proves which bytes and which words arrive, it is NOT an encoder and proves nothing about H.264.

As ffmpeg with pipe:0 it reads its input as ffmpeg does (small pieces from a pipe, cut into pictures by -video_size), refuses words it does not know, and writes a file with the boxes of an MP4 in which the
pictures lie packed without loss, apart from a small error of known size. As ffprobe it describes that file in the same JSON as ffprobe 6. As ffmpeg -i <file> it hands out pictures as yuv420p.
SOMA_STANDIN_CAN=h264_nvenc,hevc_nvenc: it also has these encoders, with the words that ffmpeg 6.1.1 knows for them (libavcodec/nvenc_h264.c, nvenc_hevc.c).
With hevc_nvenc it also takes 10 bit (p010le, main10): the pictures then come out as yuv420p10le, 4 times the level. no10, levels, main8 and oldforms are four ways in which that does not work here.
SOMA_STANDIN_LOG=<file>: write down the command and the SHA-256 of every picture that arrived. SOMA_STANDIN=<word>[=number]: go wrong in one way, see below. The short trial before the
film (<out>.try.mp4) only goes wrong with nocard, driver, oldwords and these four, and with try-<word>, which spoils nothing else; late8 is a film that comes out with 8 bit although the trial was right.
"""
import hashlib, json, os, re, struct, sys, time, zlib
A = sys.argv[1:]; WORD, _, NUM = os.environ.get('SOMA_STANDIN', '').partition('='); NUM = float(NUM or 0)
IN = {'-f', '-pixel_format', '-video_size', '-framerate', '-color_range', '-colorspace', '-color_primaries', '-color_trc', '-chroma_sample_location'}
OUT = {'-map', '-c:v', '-preset', '-crf', '-qp', '-profile:v', '-level:v', '-refs', '-pix_fmt', '-bf', '-g', '-keyint_min', '-sc_threshold', '-color_range', '-colorspace', '-color_primaries', '-color_trc', '-chroma_sample_location', '-movflags', '-f', '-tune', '-rc', '-tag:v'}
CAN = ['libx264', *filter(None, os.environ.get('SOMA_STANDIN_CAN', '').split(','))]
HELP = dict(libx264=dict(preset='', tune='', profile='', level='', crf='', qp=''), h264_nvenc=dict(preset='default slow medium fast p1 p2 p3 p4 p5 p6 p7', tune='hq ll ull lossless', profile='baseline main high high444p', level='auto 4.2 5.1 5.2 6.2', rc='constqp vbr cbr', qp=''), hevc_nvenc=dict(preset='default slow medium fast p1 p2 p3 p4 p5 p6 p7', tune='hq ll ull lossless', profile='main main10 rext', level='auto 5.1', rc='constqp vbr cbr', qp=''))
FORMS = dict(libx264='yuv420p yuvj420p nv12 yuv420p10le', h264_nvenc='yuv420p nv12 p010le yuv444p bgr0', hevc_nvenc='yuv420p nv12 p010le yuv444p p016le bgr0')
def die(text, code=1): sys.stderr.write(text + '\n'); sys.stderr.flush(); os._exit(code)
def words(a, known, flags=()):
    o, i = {}, 0
    while i < len(a):
        if a[i] in flags: i += 1; continue
        if a[i] not in known: die(f"Unrecognized option '{a[i].lstrip('-')}'.")
        o[a[i]] = a[i + 1]; i += 2
    return o
def spoil(b, i, W, H):
    """The known error of picture i: 1000 * (i % 5) points of luma are off by 3 (in a tiny picture at most a quarter of them), 500 points of Cb by 1."""
    b = bytearray(b); px = W * H
    for k in range(min(px // 4, 1000 * (i % 5))): b[k] += 3 if b[k] < 250 else -3
    for k in range(500): b[px + 2 * k] += 1 if b[px + 2 * k] < 250 else -1
    return bytes(b)
def box(kind, body): return struct.pack('>I4s', 8 + len(body), kind) + body

def encode():
    i = A.index('-i'); I = words(A[:i], IN, ('-hide_banner', '-nostdin', '-nostats', '-y') + tuple(x for k, x in enumerate(A[:i]) if x == '-loglevel' or k and A[k - 1] == '-loglevel')); O = words(A[i + 2:-1], OUT, ('-an',)); path = A[-1]; enc = O['-c:v']; global WORD
    test = path.endswith('.try.mp4'); WORD = WORD[4:] * test if WORD.startswith('try-') else '' if test and WORD not in ('nocard', 'driver', 'no10', 'main8') else WORD
    ten = O['-pix_fmt'] == 'p010le'
    if ten and WORD == 'no10': die(f'[{enc} @ 0x1] 10 bit encode not supported\n[{enc} @ 0x1] No capable devices found\nError while opening encoder - maybe incorrect parameters')
    if ten != (O.get('-profile:v') == 'main10') or ten and enc != 'hevc_nvenc': die('the profile and the form of the pictures do not belong together')
    if WORD in ('main8', 'late8'): ten = False; O['-profile:v'] = 'main'
    if enc.endswith('_nvenc') and WORD == 'nocard': die('[%s @ 0x1] Cannot load libnvidia-encode.so.1\n[%s @ 0x1] The minimum required Nvidia driver for nvenc is 530.41.03 or newer\nError while opening encoder - maybe incorrect parameters' % (enc, enc))
    if enc.endswith('_nvenc') and WORD == 'driver': die('[%s @ 0x1] Driver does not support the required nvenc API version. Required: 13.1 Found: 13.0\n[%s @ 0x1] The minimum required Nvidia driver for nvenc is 610.00 or newer' % (enc, enc))
    if I['-f'] != 'rawvideo' or I['-pixel_format'] != 'nv12' or enc not in CAN or O['-pix_fmt'] not in ('yuv420p', 'p010le') or O['-f'] != 'mp4': die('Invalid argument', 234)
    W, H = map(int, I['-video_size'].split('x')); size, lossless = W * H * 3 // 2, O.get('-qp') == '0'; sums, places, held, at, n = [], [], bytearray(), 0, 0; T0 = time.time(); gop = int(O['-g'])
    sys.stderr.write(f'[{enc} @ 0x55aa] profile High, level {O.get("-level:v")}\n'); sys.stderr.flush(); marks = {k: O[w] for k, w in (('color_range', '-color_range'), ('color_space', '-colorspace'), ('color_transfer', '-color_trc'), ('color_primaries', '-color_primaries'), ('chroma_location', '-chroma_sample_location'))}
    if enc.endswith('_nvenc') and (O['-rc'], O['-tune']) != ('constqp', 'hq'): die('this is not a fixed quality')
    text = b'' if enc != 'libx264' else f'x264 - core 164 standin - H.264/MPEG-4 AVC codec - options: ref={O.get("-refs")} bframes={O["-bf"]} weightp=2 keyint={gop} scenecut={O.get("-sc_threshold")} crf={O.get("-crf")}'.encode() + b'\0'; at = len(text)
    with open(path, 'wb') as g:
        g.write(text)
        while True:
            if len(held) < size:
                c = os.read(0, 32768)      # as much as the pipe protocol of ffmpeg asks for
                if not c: break
                held += c; continue
            b = bytes(held[:size]); del held[:size]; sums.append(hashlib.sha256(b).hexdigest())
            if WORD == 'die' and n == NUM: die('Conversion failed!', 187)
            if WORD == 'full' and n == NUM: die(f'[out#0/mp4 @ 0x1] Error writing trailer: No space left on device\nav_interleaved_write_frame(): No space left on device', 228)
            if WORD == 'slow': time.sleep(NUM)
            if WORD == 'early' and n == NUM: held.clear(); sums.pop(); break      # it ends as if the film were finished
            if WORD == 'shut' and n == NUM: sys.stderr.write('I have had enough\n'); sys.stderr.flush(); os.close(0); time.sleep(600)      # it takes nothing more and does not end either
            if WORD == 'swap' and n == NUM: b = bytes(255 - x for x in b)
            if WORD == 'uv': c = bytearray(b); c[W * H::2], c[W * H + 1::2] = b[W * H + 1::2], b[W * H::2]; b = bytes(c)      # blue and red exchanged
            if WORD == 'grey': b = b[:W * H] + b'\x80' * (W * H // 2)
            if WORD == 'light': b = bytes(min(255, max(0, int(x + NUM))) for x in b[:W * H]) + b[W * H:]
            if WORD == 'late' or WORD == 'twice' and n == NUM: b, before = before if n else b, b      # the whole film one picture late, or one picture lost and the one before it there twice
            else: before = b
            if not (WORD == 'drop' and n == NUM): z = zlib.compress(b if lossless else spoil(b, n, W, H), 1); g.write(z); places.append([at, len(z)]); at += len(z)
            n += 1
    if held: die(f'Invalid buffer size, packet size {len(held)} < expected frame_size {size}')
    if WORD == 'marks': marks['color_range'] = 'pc'
    facts = json.dumps(dict(W=W, H=H, fps=int(I['-framerate']), marks=marks, places=places, gop=250 if WORD == 'keys' else gop, bf=2 if WORD == 'bframes' else 0, level=int(float(O.get('-level:v', '4.2')) * 10 + .5), enc=enc, tag=O.get('-tag:v', 'avc1' if enc != 'hevc_nvenc' else 'hev1'), profile='Main 10' if ten else O.get('-profile:v', 'main').capitalize(), pix='yuv420p10le' if ten else 'yuv420p')).encode()
    with open(path, 'rb') as g: body = g.read()      # +faststart: the index moves to the front
    with open(path, 'wb') as f:
        f.write(box(b'ftyp', b'isom\0\0\2\0') + box(b'moov', facts) + struct.pack('>I4s', 8 + at, b'mdat') + body)
        if WORD == 'cut': f.truncate(f.tell() - 1000)
    sys.stderr.write(f'[libx264 @ 0x55aa] frame I:{(n + gop - 1) // gop}\n')
    if os.environ.get('SOMA_STANDIN_LOG') and not path.endswith('.try.mp4'):
        with open(os.environ['SOMA_STANDIN_LOG'], 'w') as f: json.dump(dict(argv=A, pictures=n, sums=sums, seconds=round(time.time() - T0, 2)), f)

def opened(path):
    f = open(path, 'rb'); f.seek(16); n = struct.unpack('>I4s', f.read(8))[0]; return f, json.loads(f.read(n - 8)), 16 + n + 8
def probe():
    f, x, _ = opened(A[-1]); fps, n = x['fps'], len(x['places']); step = 15360 // fps
    if '-show_streams' in A: r = dict(streams=[dict(index=0, codec_name='hevc' if x['enc'] == 'hevc_nvenc' else 'h264', codec_tag_string=x['tag'], profile=x['profile'], codec_type='video', width=x['W'], height=x['H'], has_b_frames=x['bf'], pix_fmt=x['pix'], level=((153 if fps > 30 else 150) if x['H'] > 1920 or x['W'] > 1920 else 93) if x['enc'] == 'hevc_nvenc' else x['level'], **x['marks'], r_frame_rate=f'{fps}/1', avg_frame_rate=f'{fps}/1', nb_frames=str(n))])
    else: r = dict(packets=[dict(pts=i * step, dts=(i - (1 if x['bf'] and i % 3 else 0)) * step, size=str(p[1]), flags='K__' if i % x['gop'] == 0 else '___') for i, p in enumerate(x['places'])])
    print(json.dumps(r))
def times4(b): o = bytearray(2 * len(b)); o[::2], o[1::2] = b.translate(bytes(v * 4 & 255 for v in range(256))), b.translate(bytes(v >> 6 for v in range(256))); return o
def decode():
    f, x, base = opened(A[A.index('-i') + 1]); px = x['W'] * x['H']; pick = [int(i) for i in re.findall(r'eq\(n,(\d+)\)', ' '.join(A))] or range(len(x['places']))
    if ' '.join(A).count('eq(n,') > 100: die('Error while parsing expression')      # as the real ones, 8.1 and 9.1
    if not ('-fps_mode' in A and x['pix'] in A and 'rawvideo' in A): die('the picture would come in another form')
    for i in pick:
        if i < len(x['places']): f.seek(base + x['places'][i][0]); b = zlib.decompress(f.read(x['places'][i][1])); b = b[:px] + b[px::2] + b[px + 1::2]; sys.stdout.buffer.write(b if x['pix'] == 'yuv420p' else times4(b))
def step():
    """One picture from 8 to 10 bit, without an encoder."""
    b = sys.stdin.buffer.read(); o = bytearray(2 * len(b)); o[1::2] = b
    if WORD == 'levels': o[::2] = b      # 257 times instead of 256: white 235 becomes 943 and not 940. One of the ways through ffmpeg really does that
    sys.stdout.buffer.write(o)
if '-version' in A: print('ffmpeg version 6.1.1-standin, not the real one')
elif '-encoders' in A: [print(f' V....D {e:<20} {e} (codec h264 or hevc)') for e in CAN]
elif '-h' in A:
    e = A[-1].split('=')[1]; print('    Supported pixel formats: ' + (FORMS[e].replace(' p010le', '') if WORD == 'oldforms' else FORMS[e]))
    for k, v in HELP[A[-1].split('=')[1]].items():
        if WORD == 'oldwords' and k == 'tune': continue
        print(f'  -{k:<18} <int>        E..V....... words (from 0 to 18) (default x)'); [print(f'     {x:<15} {i:<12} E..V....... ') for i, x in enumerate(v.split())]
elif 'pipe:0' in A and 'pipe:1' in A: step()
elif 'pipe:0' in A: encode()
elif 'pipe:1' in A: decode()
else: probe()
