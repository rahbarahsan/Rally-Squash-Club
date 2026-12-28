"""Draws the icon: the T, and a swipe that ends in the ball. python3 tools/icons.py

Needs rsvg-convert for the PNG copies."""
import math
import subprocess
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"
PATH = [(84, 462), (104, 300), (186, 172), (350, 150)]
BALL = 97


def bezier(t):
    a, b, c, d = PATH
    s = 1 - t
    return tuple(s**3 * a[i] + 3 * s * s * t * b[i] + 3 * s * t * t * c[i] + t**3 * d[i] for i in (0, 1))


def swipe(start, end, steps=36):
    left, right = [], []
    for i in range(steps + 1):
        t = i / steps
        x, y = bezier(t)
        (x1, y1), (x2, y2) = bezier(max(0, t - 0.01)), bezier(min(1, t + 0.01))
        size = math.hypot(x2 - x1, y2 - y1)
        nx, ny = -(y2 - y1) / size, (x2 - x1) / size
        w = (start + (end - start) * t**0.8) / 2
        left.append((x + nx * w, y + ny * w))
        right.append((x - nx * w, y - ny * w))
    return "M" + "L".join(f"{x:.0f} {y:.0f}" for x, y in left + right[::-1]) + "z"


def icon(corner=104, scale=1.0):
    x, y = PATH[-1]
    move = 256 * (1 - scale)
    dots = "".join(f'<circle cx="{x + a * BALL:.0f}" cy="{y + b * BALL:.0f}" r="15"/>' for a, b in ((-0.42, 0.02), (-0.02, 0.42)))
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">'
        f'<clipPath id="c"><rect width="512" height="512" rx="{corner}"/></clipPath>'
        '<g clip-path="url(#c)"><path fill="#d5fa68" d="M0 0h512v512H0z"/>'
        f'<g transform="translate({move:.0f} {move:.0f}) scale({scale})">'
        '<path d="M-99 214h710M256 214v400" stroke="#0b1f1d" stroke-width="24" fill="none"/>'
        f'<path d="{swipe(14, BALL * 1.72)}" fill="#f1eee3" stroke="#f1eee3" stroke-width="8" stroke-linejoin="round"/>'
        f'<circle cx="{x}" cy="{y}" r="{BALL}" fill="#0b1f1d"/><g fill="#ffd84a">{dots}</g>'
        "</g></g></svg>\n"
    )


def png(name, size, **shape):
    subprocess.run(["rsvg-convert", "-w", str(size), "-o", str(OUT / name)], input=icon(**shape).encode(), check=True)


OUT.mkdir(parents=True, exist_ok=True)
(OUT / "icon.svg").write_text(icon())
png("icon-192.png", 192)
png("icon-512.png", 512)
png("icon-180.png", 180, corner=0)
png("icon-maskable.png", 512, corner=0, scale=0.78)
