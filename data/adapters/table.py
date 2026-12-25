"""Reading other people's tables without trusting them, and without ever repeating what is in them.

Every error here names a file and a column, never a value and never a person.
"""
import csv, io, os, re


class DataError(Exception):
    """Safe to show: holds file and column names and counts, no values."""


BLANK = {'', '-', '--', '.', 'na', 'n/a', 'nan', 'null', 'none', 'unknown', 'missing', 'not done', 'nd'}
plain = lambda s: re.sub(r'[^a-z0-9]', '', s.lower())
text = lambda s: '' if s is None or s.strip().lower() in BLANK else s.strip()


def number(s):
    """A number, or None. Takes "1,234" and "38,5". Refuses "<18", "3 or 4" and other text: a limit is not a measurement."""
    s = text(s).replace('\u2212', '-')
    if re.fullmatch(r'[+-]?\d{1,3}(,\d{3})+(\.\d+)?', s): s = s.replace(',', '')
    elif re.fullmatch(r'[+-]?\d+,\d{1,2}', s): s = s.replace(',', '.')
    return float(s) if re.fullmatch(r'[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d{1,2})?', s) else None


def find(folder, names):
    """A file by any of its names, letter case ignored."""
    have = {n.lower(): n for n in os.listdir(folder)}
    for n in names:
        if n.lower() in have: return os.path.join(folder, have[n.lower()])
    return None


def rows(path, columns):
    """Yield one dict per row with our own column names. Finds the separator, copes with BOM, old encodings, short rows and stray NULs."""
    name = os.path.basename(path)
    with open(path, 'rb') as f: raw = f.read()
    try: s = raw.decode('utf-16' if raw[:2] in (b'\xff\xfe', b'\xfe\xff') else 'utf-8-sig')
    except UnicodeDecodeError: s = raw.decode('cp1252', 'replace')
    s = s.replace('\0', ''); first = s.lstrip().split('\n', 1)[0]; sep = max(',;\t|', key=first.count)
    reader = csv.reader(io.StringIO(s.lstrip(), newline=''), delimiter=sep)
    try: header = [plain(h) for h in next(reader)]
    except StopIteration: raise DataError(f'{name} is empty') from None
    at, missing = {}, []
    for ours, (accepted, needed, *_) in columns.items():
        names = {plain(a) for a in accepted}; hits = [i for i, h in enumerate(header) if h in names]
        if len(hits) > 1: raise DataError(f'{name}: more than one column could be {accepted[0]}')
        if hits: at[ours] = hits[0]
        elif needed: missing.append(accepted[0])
    if missing: raise DataError(f'{name}: column {", ".join(missing)} not found. If the release uses another name, add it in data/adapters/columns.py')
    def walk():
        try:
            for r in reader:
                if any(c.strip() for c in r): yield {k: (r[i] if i < len(r) else '') for k, i in at.items()}
        except csv.Error: raise DataError(f'{name}: not a readable table near line {reader.line_num}') from None
    return set(at), walk()
