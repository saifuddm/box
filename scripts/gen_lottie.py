"""Generate Boxjelly mascot Lottie files from public/box.svg's own vector paths and colors.

Usage (needs `pip install lottie`): npm run lottie
  = python3 scripts/gen_lottie.py public/box.svg src/assets/lottie

Shape morphing: tentacles wave by morphing their outlines between wave phases,
the lid morphs into a check mark and back, and expired tentacles wilt. Each tentacle's
trail of dots rides along with it.
"""
import json, math, re, sys
from lottie import objects, NVector, Color
from lottie.objects import easing
from lottie.parsers.svg.importer import PathDParser

SVG = open(sys.argv[1]).read()
OUT = sys.argv[2]
PARTS = {}
for pid, fill, d in re.findall(r'<path id="([^"]+)" fill="([^"]+)" d="([^"]+)"', SVG):
    p = PathDParser(d)
    p.parse()
    PARTS[pid] = (p.paths[0], fill)
LID, LEFT, RIGHT = (PARTS[k][0] for k in ("lid", "left", "right"))
LID_COLOR, LEFT_COLOR, RIGHT_COLOR, TENTACLE_COLOR = (PARTS[k][1] for k in ("lid", "left", "right", "tentacle1"))


def top_centre(b):
    xs = [v[0] for v in b.vertices]
    return ((min(xs) + max(xs)) / 2, min(v[1] for v in b.vertices))


def centre_x(b):
    return sum(v[0] for v in b.vertices) / len(b.vertices)


TENTS = [PARTS[f"tentacle{i}"][0] for i in range(1, 5)]
DOTS = [PARTS[k][0] for k in PARTS if k.startswith("dot")]
# Each dot hangs under the tentacle nearest to it, and moves with that tentacle's layer.
TRAILS = [[d for d in DOTS if min(TENTS, key=lambda t: abs(centre_x(t) - centre_x(d))) is t] for t in TENTS]
TENTACLES = [(t, top_centre(t)) for t in TENTS]

FPS = 60
E = easing.Sigmoid


def hue_steps(a, b, f0, f1, n=6):
    """Colour keyframes that travel around the hue wheel the short way, so purple to green
    passes through blue and teal instead of a muddy grey (Lottie blends colours in RGB)."""
    import colorsys
    ha, la, sa = colorsys.rgb_to_hls(*list(hexc(a))[:3])
    hb, lb, sb = colorsys.rgb_to_hls(*list(hexc(b))[:3])
    dh = (hb - ha + 0.5) % 1 - 0.5
    out = []
    for k in range(n + 1):
        t = k / n
        e = t * t * (3 - 2 * t)
        out.append((round(f0 + (f1 - f0) * t), Color(*colorsys.hls_to_rgb((ha + dh * e) % 1, la + (lb - la) * e, sa + (sb - sa) * e))))
    return out


def hexc(h):
    h = h.lstrip("#")
    return Color(*(int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)))


# ---------- bezier helpers ----------
def bez(vs, ins=None, outs=None):
    b = objects.properties.Bezier()
    b.vertices = [NVector(*v) for v in vs]
    b.in_tangents = [NVector(*v) for v in (ins or [(0, 0)] * len(vs))]
    b.out_tangents = [NVector(*v) for v in (outs or [(0, 0)] * len(vs))]
    b.closed = True
    return b


def pts(b):
    return [(v[0], v[1]) for v in b.vertices], [(v[0], v[1]) for v in b.in_tangents], [(v[0], v[1]) for v in b.out_tangents]


def wave(b, top, phase, amp, wavelength=150):
    """Travelling wave: shift each vertex sideways by a sine of its depth below the tentacle's top.
    Tangents get the matching slope so the outline stays smooth. Vertex count is unchanged,
    which is what lets Lottie morph between phases."""
    vs, ins, outs = pts(b)
    x0, y0 = top
    length = max(v[1] for v in vs) - y0
    k = 2 * math.pi / wavelength

    def dx(y):
        depth = max(0.0, (y - y0) / length)
        return amp * depth * math.sin(k * (y - y0) - phase)

    def slope(y):
        depth = max(0.0, (y - y0) / length)
        return amp * (depth * k * math.cos(k * (y - y0) - phase) + math.sin(k * (y - y0) - phase) / length)

    nv = [(x + dx(y), y) for x, y in vs]
    ni = [(tx + ty * slope(y), ty) for (x, y), (tx, ty) in zip(vs, ins)]
    no = [(tx + ty * slope(y), ty) for (x, y), (tx, ty) in zip(vs, outs)]
    return bez(nv, ni, no)


def wilt(b, top, squeeze=0.3, sag=60):
    """Straighten and thin a tentacle: pull every point toward its centre line and stretch it down."""
    vs, ins, outs = pts(b)
    cx = sum(v[0] for v in vs) / len(vs)
    y0 = top[1]
    length = max(v[1] for v in vs) - y0
    nv = [(cx + (x - cx) * squeeze, y + sag * max(0, (y - y0) / length)) for x, y in vs]
    return bez(nv, [(tx * squeeze, ty) for tx, ty in ins], [(tx * squeeze, ty) for tx, ty in outs])


def sample(b, n):
    """Resample a closed bezier into n evenly spaced points (straight segments)."""
    vs, ins, outs = pts(b)
    m = len(vs)
    dense = []
    for k in range(m):
        p0 = vs[k]; p3 = vs[(k + 1) % m]
        p1 = (p0[0] + outs[k][0], p0[1] + outs[k][1])
        p2 = (p3[0] + ins[(k + 1) % m][0], p3[1] + ins[(k + 1) % m][1])
        for s in range(20):
            t = s / 20
            u = 1 - t
            dense.append((u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0],
                          u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]))
    return resample_poly(dense, n)


def resample_poly(poly, n):
    seg = [math.dist(poly[i], poly[(i + 1) % len(poly)]) for i in range(len(poly))]
    total = sum(seg)
    out, i, acc = [], 0, 0.0
    for s in range(n):
        target = total * s / n
        while acc + seg[i] < target:
            acc += seg[i]; i += 1
        t = (target - acc) / seg[i] if seg[i] else 0
        a, c = poly[i], poly[(i + 1) % len(poly)]
        out.append((a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t))
    return out


def area(poly):
    return sum(poly[i][0] * poly[(i + 1) % len(poly)][1] - poly[(i + 1) % len(poly)][0] * poly[i][1] for i in range(len(poly))) / 2


def align(src, dst):
    """Match winding and rotate dst's start point so each source point travels the shortest way."""
    if (area(src) > 0) != (area(dst) > 0):
        dst = dst[::-1]
    best = min(range(len(dst)), key=lambda r: sum(math.dist(src[j], dst[(j + r) % len(dst)]) for j in range(len(src))))
    return dst[best:] + dst[:best]


N = 120
LID_POLY = sample(LID, N)
cx = sum(x for x, _ in LID_POLY) / N
cy = sum(y for _, y in LID_POLY) / N
# A thick check mark centred on the lid, as an outline polygon.
CHECK = [(-150, 10), (-95, -45), (-35, 15), (110, -130), (165, -75), (-35, 125)]
CHECK_POLY = align(LID_POLY, resample_poly([(cx + x, cy + y + 20) for x, y in CHECK], N))
LID_MORPH = bez(LID_POLY)
CHECK_MORPH = bez(CHECK_POLY)


# ---------- lottie helpers ----------
def anim(frames):
    a = objects.Animation(frames, FPS)
    a.width = a.height = 1024
    return a


def layer(a, beziers, color, anchor=(512, 512), name="", extra=()):
    """Add a shape layer below the existing ones (first layer renders on top).
    extra: more (beziers, color) groups that share the layer's transform."""
    l = objects.ShapeLayer()
    l.name = name
    l.in_point = 0
    l.out_point = a.out_point
    l.index = len(a.layers) + 1
    for bs, c in [(beziers, color), *extra]:
        g = objects.Group()
        for b in bs:
            g.add_shape(objects.Path(b))
        g.add_shape(objects.Fill(hexc(c)))
        l.add_shape(g)
    l.transform.anchor_point.value = NVector(*anchor)
    l.transform.position.value = NVector(*anchor)
    a.layers.append(l)
    return l


def path_of(l):
    return next(sh for sh in l.shapes[0].shapes if isinstance(sh, objects.Path)).shape


def fill_of(l):
    return next(sh for sh in l.shapes[0].shapes if isinstance(sh, objects.Fill)).color


def keys(prop, frames, base=(0, 0)):
    for f, v in frames:
        if isinstance(v, tuple):
            v = NVector(base[0] + v[0], base[1] + v[1])
        prop.add_keyframe(f, v, E())


def morph(l, frames):
    """frames: [(frame, Bezier)] — every Bezier must have the same vertex count."""
    for f, b in frames:
        path_of(l).add_keyframe(f, b, E())


def wave_loop(t, b, top, n, cycles=1, amp=14, offset=0.0, steps=8):
    """Morph a tentacle through `steps` wave phases per cycle; the last frame equals the first."""
    total = steps * cycles
    morph(t, [(round(n * s / total), wave(b, top, offset + 2 * math.pi * s / steps, amp)) for s in range(total + 1)])


def mascot(a, card_color=None, lid_shape=LID):
    lid = layer(a, [lid_shape], LID_COLOR, (313, 246), "lid")
    faces = layer(a, [LEFT], LEFT_COLOR, (512, 420), "faces", extra=[([RIGHT], RIGHT_COLOR)])
    card = None
    if card_color:
        card = layer(a, [], card_color, (512, 160), "card")
        rect = objects.Rect(NVector(512, 160), NVector(116, 136))
        rect.rounded.value = 20
        card.shapes[0].insert_shape(0, rect)
    tents = [layer(a, [b, *trail], TENTACLE_COLOR, anc, f"tentacle{i}") for i, ((b, anc), trail) in enumerate(zip(TENTACLES, TRAILS))]
    return lid, faces, card, tents


def rnd(o):
    if isinstance(o, float):
        r = round(o, 1)
        return int(r) if r == int(r) else r
    if isinstance(o, list):
        return [rnd(x) for x in o]
    if isinstance(o, dict):
        # easing handles need more precision than coordinates
        return {k: (v if k in ("i", "o") and isinstance(v, dict) and "x" in v else rnd(v)) for k, v in o.items()}
    return o


def save(a, name):
    with open(f"{OUT}/{name}.json", "w") as f:
        json.dump(rnd(a.to_dict()), f, separators=(",", ":"))


for theme, card, green in [("light", "#fe640b", "#40a02b"), ("dark", "#f5a97f", "#a6da95")]:
    # 1. Idle float: 3 s loop. The box bobs and the tentacles wave by morphing, each a little behind the last.
    n = 180
    a = anim(n)
    lid, faces, _, tents = mascot(a)
    for l in (lid, faces, *tents):
        base = l.transform.anchor_point.value
        keys(l.transform.position, [(0, (0, 0)), (n // 2, (0, -22)), (n, (0, 0))], base)
    keys(lid.transform.rotation, [(0, 0), (60, -4), (120, 0), (n, 0)])
    for i, (t, (b, top)) in enumerate(zip(tents, TENTACLES)):
        wave_loop(t, b, top, n, cycles=1, amp=16, offset=i * 0.9)
    save(a, f"float-{theme}")

    # 2. Item drops in: lid opens, a card falls inside, lid shuts, tentacles ripple. 1.5 s, once.
    n = 90
    a = anim(n)
    lid, faces, cardl, tents = mascot(a, card)
    keys(lid.transform.rotation, [(0, 0), (16, -28), (46, -28), (58, 4), (66, 0)])
    keys(lid.transform.position, [(0, (0, 0)), (16, (-10, -40)), (46, (-10, -40)), (58, (0, 0))], (313, 246))
    keys(cardl.transform.position, [(0, (0, -260)), (14, (0, -260)), (40, (0, 200))], (512, 160))
    keys(cardl.transform.opacity, [(0, 0), (14, 0), (18, 100), (40, 100), (41, 0)])
    keys(cardl.transform.rotation, [(14, -12), (40, 6)])
    for l in [faces, *tents]:
        base = l.transform.anchor_point.value
        keys(l.transform.position, [(0, (0, 0)), (58, (0, 0)), (64, (0, 14)), (74, (0, -6)), (84, (0, 0))], base)
    for i, (t, (b, top)) in enumerate(zip(tents, TENTACLES)):
        morph(t, [(0, b), (58, b)] + [(60 + 6 * s + i * 2, wave(b, top, math.pi * s / 2, 22 * (1 - s / 5))) for s in range(1, 5)] + [(n, b)])
    save(a, f"drop-{theme}")

    # 3. Added: the lid morphs into a check mark (and turns green), holds, then morphs back. 2 s, once.
    n = 120
    a = anim(n)
    lid, faces, _, tents = mascot(a, lid_shape=LID_MORPH)
    lid.transform.anchor_point.value = lid.transform.position.value = NVector(cx, cy)
    morph(lid, [(0, LID_MORPH), (10, LID_MORPH), (34, CHECK_MORPH), (82, CHECK_MORPH), (106, LID_MORPH)])
    fc = fill_of(lid)
    for f, c in hue_steps(LID_COLOR, green, 12, 30) + hue_steps(green, LID_COLOR, 86, 106):
        fc.add_keyframe(f, c, easing.Linear())
    keys(lid.transform.position, [(0, (0, 0)), (10, (0, 0)), (34, (0, 190)), (82, (0, 190)), (106, (0, 0))], (cx, cy))
    keys(lid.transform.scale, [(10, NVector(100, 100)), (28, NVector(140, 140)), (38, NVector(128, 128)), (82, NVector(128, 128)), (106, NVector(100, 100))])
    for l in [faces, *tents]:
        base = l.transform.anchor_point.value
        keys(l.transform.scale, [(10, NVector(100, 100)), (30, NVector(70, 70)), (82, NVector(70, 70)), (106, NVector(100, 100))])
        keys(l.transform.opacity, [(10, 100), (30, 0), (82, 0), (106, 100)])
    save(a, f"added-{theme}")

    # 4. Expired: the box drifts up and fades; the tentacles wilt into thin limp strands. 2 s, holds.
    n = 120
    a = anim(n)
    lid, faces, _, tents = mascot(a)
    for l in [lid, faces, *tents]:
        base = l.transform.anchor_point.value
        keys(l.transform.position, [(0, (0, 0)), (20, (0, 16)), (n, (0, -70))], base)
        keys(l.transform.opacity, [(0, 100), (30, 100), (n, 30)])
    keys(lid.transform.rotation, [(0, 0), (50, -10), (n, -6)])
    for i, (t, (b, top)) in enumerate(zip(tents, TENTACLES)):
        morph(t, [(0, b), (20, b), (45 + i * 4, wave(b, top, i, 20)), (n, wilt(b, top))])
    save(a, f"expired-{theme}")

    # 5. Loading: tentacles wave twice per second, lid bobs. 1 s loop.
    n = 60
    a = anim(n)
    lid, faces, _, tents = mascot(a)
    keys(lid.transform.position, [(0, (0, 0)), (30, (0, -12)), (n, (0, 0))], (313, 246))
    for i, (t, (b, top)) in enumerate(zip(tents, TENTACLES)):
        wave_loop(t, b, top, n, cycles=1, amp=20, offset=i * 1.4, steps=6)
    save(a, f"loading-{theme}")

print("ok")
