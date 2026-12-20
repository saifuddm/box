"""Generate the favicons and home-screen icons from public/box.svg: the Boxjelly mark on a dark tile.

Usage (needs Pillow): npm run icons
  = python3 scripts/gen_icons.py

Writes favicon.ico, icon0.svg, icon1.png, apple-icon.png, and the web app manifest icons to public/.
Run npm run splash afterwards, since the launch screens are made from the 512px icon.
The square PNGs fill the whole square because iOS and Android round or mask the corners themselves;
icon0.svg and favicon.ico show the mark alone on a clear background, for browser tabs.
"""
import re
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
SVG = (PUBLIC / "box.svg").read_text()
PATHS = re.findall(r'<path id="[^"]+" fill="([^"]+)" d="([^"]+)"', SVG)

TILE = "#24273a"  # Catppuccin Macchiato base, the dark tile behind the mark.
SCALE = 0.85  # The mark's size on the home-screen tiles, relative to box.svg's 1024px square.
TAB_SCALE = 1.25  # Bigger in browser tabs, with no tile around it, so it still reads at 16px.
SS = 4  # Supersampling factor for smooth edges.


def polygon(d, size, scale):
    """Flatten an absolute M/L/Q/C/Z path into points, placed on a size x size tile."""
    k = size / 1024 * scale
    off = size * (1 - scale) / 2
    tok = re.findall(r"[MLQCZ]|-?\d+(?:\.\d+)?", d)
    pts, i, cur = [], 0, (0.0, 0.0)

    def num():
        nonlocal i
        i += 1
        return float(tok[i - 1])

    while i < len(tok):
        cmd = tok[i]
        i += 1
        if cmd in "ML":
            cur = (num(), num())
            pts.append(cur)
        elif cmd == "Q":
            c, end = (num(), num()), (num(), num())
            for s in range(1, 17):
                t = s / 16
                pts.append(tuple((1 - t) ** 2 * cur[j] + 2 * (1 - t) * t * c[j] + t * t * end[j] for j in (0, 1)))
            cur = end
        elif cmd == "C":
            c1, c2, end = (num(), num()), (num(), num()), (num(), num())
            for s in range(1, 17):
                t = s / 16
                u = 1 - t
                pts.append(tuple(u**3 * cur[j] + 3 * u * u * t * c1[j] + 3 * u * t * t * c2[j] + t**3 * end[j] for j in (0, 1)))
            cur = end
    return [(x * k + off, y * k + off) for x, y in pts]


def render(size, tab=False):
    big = size * SS
    image = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    if not tab:
        draw.rectangle((0, 0, big, big), fill=TILE)
    for fill, d in PATHS:
        draw.polygon(polygon(d, big, TAB_SCALE if tab else SCALE), fill=fill)
    return image.resize((size, size), Image.LANCZOS)


def main():
    assert PATHS, "public/box.svg needs <path id=... fill=... d=...> elements"
    for name, size in [("apple-icon.png", 180), ("icon1.png", 96), ("web-app-manifest-192x192.png", 192), ("web-app-manifest-512x512.png", 512)]:
        render(size).save(PUBLIC / name, optimize=True)
    render(256, tab=True).save(PUBLIC / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
    paths = "\n".join(f'    <path fill="{fill}" d="{d}"/>' for fill, d in PATHS)
    (PUBLIC / "icon0.svg").write_text(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">\n'
        f'  <g transform="translate({1024 * (1 - TAB_SCALE) / 2:g} {1024 * (1 - TAB_SCALE) / 2:g}) scale({TAB_SCALE})">\n{paths}\n  </g>\n</svg>\n'
    )
    print("Wrote icons to public/")


main()
