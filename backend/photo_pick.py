"""Chooses a person's best photos for the automatic designer. Runs locally, without a model."""
import colorsys
import io
import re
from collections import defaultdict

from PIL import Image, ImageOps

from curation import _quality

MAX_SCAN = 240
SCREEN = re.compile(r"screen[ _-]?(shot|recording)|schermata|bildschirmfoto|captura", re.I)


def shortlist(assets, limit=MAX_SCAN):
    """Metadata only: drop screenshots and repeats, keep favorites, spread the rest over the year."""
    seen, months = set(), defaultdict(list)
    for a in assets:
        aid = a.get("id")
        if not aid or aid in seen or str(a.get("type", "IMAGE")).upper() != "IMAGE" or a.get("isTrashed"):
            continue
        if SCREEN.search(a.get("originalFileName") or ""):
            continue
        seen.add(aid)
        months[(a.get("localDateTime") or a.get("fileCreatedAt") or "")[5:7]].append(a)
    if len(seen) <= limit:
        return [a for group in months.values() for a in group]
    share, chosen, left = max(1, limit // len(months)), [], []
    for group in months.values():
        group.sort(key=lambda a: (a.get("localDateTime") or a.get("fileCreatedAt") or "", a["id"]))
        picked = []
        # Favorites first, then photos of several chosen people together, then the rest, each spread over the month.
        for tier in (lambda a: a.get("isFavorite"), lambda a: not a.get("isFavorite") and a.get("_together"),
                     lambda a: not a.get("isFavorite") and not a.get("_together")):
            picked += spread([a for a in group if tier(a)], share - len(picked))
        ids = {a["id"] for a in picked}
        chosen += picked
        left += [a for a in group if a["id"] not in ids]
    return chosen + spread(left, limit - len(chosen))


def spread(rows, count):
    """Up to count rows, evenly spaced."""
    return rows if len(rows) <= count else [rows[i * len(rows) // count] for i in range(max(0, count))]


def difference_hash(image, size=8):
    px = list(image.convert("L").resize((size + 1, size), Image.Resampling.BILINEAR).getdata())
    return sum((px[r * (size + 1) + i] > px[r * (size + 1) + i + 1]) << (r * size + i) for r in range(size) for i in range(size))


def _tones(image):
    small = image.convert("RGB").resize((24, 24), Image.Resampling.BOX)
    return [colorsys.rgb_to_hsv(r / 255, g / 255, b / 255) for r, g, b in small.getdata()]


def palette(tones):
    """Up to three clearly different, usable colors from the photos."""
    bins = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0])
    for h, s, v in tones:
        if s < 0.18 or not 0.2 < v < 0.97:
            continue
        b = bins[int(h * 18) % 18]
        weight = s * v
        for i, x in enumerate((weight, h * weight, s * weight, v * weight)):
            b[i] += x
    picked = []
    for weight, h, s, v in sorted(bins.values(), key=lambda b: -b[0]):
        hue = h / weight
        if all(min(abs(hue - o), 1 - abs(hue - o)) > 0.09 for o, _ in picked):
            r, g, b = colorsys.hsv_to_rgb(hue, min(0.72, max(0.45, s / weight * 1.25)), min(0.72, max(0.42, v / weight)))
            picked.append((hue, "#%02x%02x%02x" % tuple(round(c * 255) for c in (r, g, b))))
        if len(picked) == 3:
            break
    return [color for _, color in picked]


def rank(assets, thumbs, faces_of, keep_similar=False):
    """Score, find the subject and leave out near-identical shots taken together.

    _together marks a photo showing several of the chosen people; it is worth a little more."""
    rows = []
    for a in assets:
        raw = thumbs.get(a["id"])
        if not raw:
            continue
        try:
            with Image.open(io.BytesIO(raw)) as opened:
                image = ImageOps.exif_transpose(opened).convert("RGB")
        except (OSError, ValueError, Image.DecompressionBombError):
            continue
        faces = faces_of(a)
        fx, fy = 0.5, 0.42
        if faces:
            x1, x2 = min(f["x1"] for f in faces), max(f["x2"] for f in faces)
            y1, y2 = min(f["y1"] for f in faces), max(f["y2"] for f in faces)
            fx, fy = (x1 + x2) / 2, (y1 + y2) / 2
        exif = a.get("exifInfo") or {}
        ar = image.width / image.height
        score = _quality(a, raw) + (0.1 if faces else 0) + (0.08 if a.get("_together") else 0) - (0.15 if not 0.4 < ar < 2.4 else 0)
        rows.append({"id": a["id"], "ar": round(ar, 4), "fx": round(min(1, max(0, fx)), 3), "fy": round(min(1, max(0, fy)), 3),
                     "score": round(min(1, max(0, score)), 4), "date": (a.get("localDateTime") or a.get("fileCreatedAt") or "")[:19],
                     "place": ", ".join(str(exif[k]) for k in ("city", "country") if exif.get(k))[:120],
                     "_hash": difference_hash(image), "_tones": _tones(image)})
    rows.sort(key=lambda r: (-r["score"], r["date"], r["id"]))
    kept = []
    for r in rows:
        if keep_similar or not any(k["date"][:10] == r["date"][:10] and (k["_hash"] ^ r["_hash"]).bit_count() <= 6 for k in kept):
            kept.append(r)
    tones = [t for r in kept[:30] for t in r["_tones"]]
    return {"photos": [{k: v for k, v in r.items() if k[0] != "_"} for r in kept], "palette": palette(tones),
            "checked": len(rows), "similar": len(rows) - len(kept)}
