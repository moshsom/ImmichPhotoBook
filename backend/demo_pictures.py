"""Drawn sample photos for demo mode, used when the sample photo site cannot be reached."""
import functools
import io
import math
import random

from PIL import Image, ImageDraw

SKIES = [((94, 140, 180), (244, 206, 168)), ((52, 84, 128), (238, 170, 130)), ((150, 186, 206), (236, 236, 226)),
         ((214, 140, 110), (250, 220, 170)), ((120, 160, 170), (220, 232, 226))]
HILLS = [(60, 84, 78), (70, 74, 96), (92, 80, 66), (44, 78, 92)]
PEOPLE = {"Emma": ((241, 200, 170), (150, 90, 50), (226, 120, 96)), "Marco Rossi": ((222, 176, 142), (62, 46, 38), (62, 98, 130)),
          "Laura Rossi": ((236, 190, 160), (92, 54, 40), (222, 170, 76)), "Nonna Lucia": ((232, 192, 166), (206, 206, 210), (120, 92, 140))}
LONG_SIDE = 2000
MARK = b"photobook demo drawing"


def is_drawn(data):
    """Drawings are not kept on disk, so the sample photos come back when their site does."""
    return MARK in data[:400]


@functools.lru_cache(maxsize=256)
def _draw(number, width, height, figures):
    r = random.Random(number)
    top, low = r.choice(SKIES)
    image = Image.new("RGB", (width, height))
    d = ImageDraw.Draw(image)
    for y in range(height):
        t = min(1, y / height * 1.5)
        d.line([(0, y), (width, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(top, low)))
    x, y, size = r.uniform(.2, .8) * width, r.uniform(.15, .3) * height, .05 * width
    d.ellipse([x - size, y - size, x + size, y + size], fill=(255, 244, 220))
    color = r.choice(HILLS)
    step = max(2, width // 250)
    for k in range(4):
        a, b, c = (r.uniform(0, 6.3) for _ in range(3))
        base, light = height * (.48 + .13 * k), 1.5 - k * .27
        edge = [(x, base - height * .05 * (math.sin(x / width * 5 + a) + .6 * math.sin(x / width * 11 + b) + .3 * math.sin(x / width * 27 + c)))
                for x in range(0, width + step, step)]
        d.polygon(edge + [(width, height), (0, height)], fill=tuple(min(255, int(v * light)) for v in color))
    for name, x1, y1, x2, y2 in figures:
        skin, hair, shirt = PEOPLE.get(name, PEOPLE["Emma"])
        x1, x2, y1, y2 = x1 * width, x2 * width, y1 * height, y2 * height
        # Face boxes follow the photo's shape. Heads do not.
        mid, middle, tall = (x1 + x2) / 2, (y1 + y2) / 2, min(y2 - y1, (x2 - x1) * 1.25)
        w, h = tall * .8, tall
        x1, x2, y1, y2 = mid - w / 2, mid + w / 2, middle - h / 2, middle + h / 2
        d.ellipse([mid - w * 1.05, y2 + h * .02, mid + w * 1.05, y2 + h * 3], fill=shirt)
        d.rectangle([mid - w * .17, y2 - h * .2, mid + w * .17, y2 + h * .2], fill=skin)
        d.ellipse([x1 - w * .06, y1 - h * .1, x2 + w * .06, y2 - h * .12], fill=hair)
        d.ellipse([x1 + w * .06, y1 + h * .12, x2 - w * .06, y2], fill=skin)
        for side in (-1, 1):
            ex = mid + side * w * .18
            d.ellipse([ex - w * .04, y1 + h * .5, ex + w * .04, y1 + h * .58], fill=(50, 40, 38))
        d.arc([mid - w * .18, y1 + h * .58, mid + w * .18, y1 + h * .82], 20, 160, fill=(150, 70, 60), width=max(1, int(w * .03)))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=88, comment=MARK)
    return out.getvalue()


def picture(asset, hires=False):
    scale = min(1, (LONG_SIDE if hires else 320) / max(asset["_width"], asset["_height"]))
    figures = tuple((p["name"], f["boundingBoxX1"] / f["imageWidth"], f["boundingBoxY1"] / f["imageHeight"],
                     f["boundingBoxX2"] / f["imageWidth"], f["boundingBoxY2"] / f["imageHeight"])
                    for p in asset.get("people") or [] for f in p.get("faces") or [])
    return _draw(asset["_picsum_id"], max(1, int(asset["_width"] * scale)), max(1, int(asset["_height"] * scale)), figures)
