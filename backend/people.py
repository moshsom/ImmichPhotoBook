"""Starting from people: their photos, their birthdays, and photos the owner never wants to see used.

Everything here is kept by this app. Nothing is written to the photo library.
"""
import hashlib
import json
import os
import re
import threading
from datetime import date, timedelta
from pathlib import Path

PEOPLE_DIR = Path("/data/people_albums")
NEVER_PATH = Path("/data/never_use.json")
GROUPS_PATH = Path("/data/people_groups.json")
PREFIX = "people_"
ID = re.compile(r"^[A-Za-z0-9_-]{1,128}$")
KEEP = ("id", "type", "originalFileName", "localDateTime", "fileCreatedAt", "isFavorite", "description", "checksum", "thumbhash")
KEEP_EXIF = ("exifImageWidth", "exifImageHeight", "imageWidth", "imageHeight", "orientation", "city", "state", "country",
             "latitude", "longitude", "dateTimeOriginal", "make", "model", "description")


def _write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(f".{os.getpid()}.{threading.get_ident()}.tmp")
    temp.write_text(json.dumps(data))
    temp.replace(path)


# ── Photos that must not be used again ───────────────────────────────────────

_lock = threading.Lock()


def never_used():
    try:
        return [x for x in json.loads(NEVER_PATH.read_text()) if isinstance(x, str) and ID.match(x)]
    except (OSError, ValueError, TypeError):
        return []


def set_never(asset_id, never):
    with _lock:
        ids = [x for x in never_used() if x != asset_id]
        _write(NEVER_PATH, ids + [asset_id] if never else ids)


def without_never(assets):
    never = set(never_used())
    return [a for a in assets if a.get("id") not in never] if never else assets


# ── People ───────────────────────────────────────────────────────────────────

def tidy_people(people):
    """Named, visible people. Favorites first, then the order Immich gives (most photos first)."""
    seen, out = set(), []
    for p in people:
        name = " ".join(str(p.get("name") or "").split())
        if not name or p.get("isHidden") or not ID.match(str(p.get("id") or "")) or p["id"] in seen:
            continue
        seen.add(p["id"])
        born = str(p.get("birthDate") or "")[:10]
        try:
            date.fromisoformat(born)
        except ValueError:
            born = None
        out.append({"id": p["id"], "name": name[:80], "birthday": born, "favorite": bool(p.get("isFavorite"))})
    return sorted(out, key=lambda p: not p["favorite"])


def day_of(asset):
    return str(asset.get("localDateTime") or asset.get("fileCreatedAt") or "")[:10]


def search_window(first, last):
    """Immich compares UTC times. Ask for a day more on each side, then filter by the local date."""
    after = f"{date.fromisoformat(first) - timedelta(days=1)}T00:00:00.000Z" if first else None
    before = f"{date.fromisoformat(last) + timedelta(days=2)}T00:00:00.000Z" if last else None
    return after, before


def usable(assets, first=None, last=None, never=()):
    never = set(never)
    return [a for a in assets if a.get("id") and a["id"] not in never
            and str(a.get("type", "IMAGE")).upper() == "IMAGE" and not a.get("isTrashed")
            and not a.get("isArchived") and a.get("visibility", "timeline") == "timeline"
            and (not first or day_of(a) >= first) and (not last or day_of(a) <= last)]


def gather(found, shortlist, limit=240):
    """Merge each person's photos. Everyone gets a fair share and shared moments come first."""
    count, by_id = {}, {}
    for assets in found:
        for a in {a["id"]: a for a in assets}.values():
            count[a["id"]] = count.get(a["id"], 0) + 1
            by_id[a["id"]] = a
    marked = {aid: {**a, "_together": count[aid] > 1} for aid, a in by_id.items()}
    if len(marked) <= limit:
        chosen = shortlist(list(marked.values()), limit)
    else:
        share, picked = max(1, limit // max(1, len(found))), {}
        for assets in sorted(found, key=len):
            rest = [marked[a["id"]] for a in assets if a["id"] not in picked]
            picked.update({a["id"]: a for a in shortlist(rest, share)})
        room = limit - len(picked)
        if room > 0:
            picked.update({a["id"]: a for a in shortlist([a for a in marked.values() if a["id"] not in picked], room)})
        chosen = list(picked.values())
    return sorted(chosen, key=lambda a: (day_of(a), a["id"]))


def together(mine, others):
    """Keep only photos that show at least one person from each side."""
    shared = {a["id"] for rows in mine for a in rows} & {a["id"] for rows in others for a in rows}
    return [[a for a in rows if a["id"] in shared] for rows in [*mine, *others]]


def recent_groups():
    """Combinations such as the children with their grandparents, newest first, to offer again."""
    try:
        return [g for g in json.loads(GROUPS_PATH.read_text())
                if all(g[k] and all(isinstance(x, str) and ID.match(x) for x in g[k]) for k in ("people", "with"))]
    except (OSError, ValueError, TypeError, KeyError):
        return []


def remember_group(people_ids, with_ids, keep=6):
    with _lock:
        same = lambda g: {frozenset(g["people"]), frozenset(g["with"])} == {frozenset(people_ids), frozenset(with_ids)}
        _write(GROUPS_PATH, [{"people": people_ids, "with": with_ids}, *[g for g in recent_groups() if not same(g)]][:keep])


def save_album(name, people_ids, assets):
    """A fixed set of photos that the rest of the app reads as an album."""
    slim = []
    for a in assets:
        row = {k: a[k] for k in KEEP if a.get(k) is not None}
        row["exifInfo"] = {k: v for k, v in (a.get("exifInfo") or {}).items() if k in KEEP_EXIF and v is not None}
        slim.append({**row, **{k: a[k] for k in ("people", "_picsum_id", "_width", "_height") if a.get(k)}})
    key = hashlib.sha256(json.dumps([sorted(people_ids), [a["id"] for a in slim]]).encode()).hexdigest()[:32]
    album = {"id": PREFIX + key, "albumName": name, "description": "", "assetCount": len(slim), "assets": slim, "people_ids": people_ids,
             "albumThumbnailAssetId": next((a["id"] for a in slim if a.get("isFavorite")), slim[0]["id"] if slim else None),
             "startDate": slim[0].get("localDateTime") if slim else None, "endDate": slim[-1].get("localDateTime") if slim else None}
    _write(PEOPLE_DIR / f"{album['id']}.json", album)
    return {k: v for k, v in album.items() if k != "assets"}


def load_album(album_id):
    if not re.fullmatch(PREFIX + r"[0-9a-f]{32}", album_id):
        raise ValueError("Unknown album")
    return json.loads((PEOPLE_DIR / f"{album_id}.json").read_text())


# ── Faces ────────────────────────────────────────────────────────────────────

def only_people(asset, people_ids):
    """The same photo with just the chosen people's faces, for framing. All faces when none match."""
    wanted = set(people_ids)
    people = [p for p in asset.get("people") or [] if p.get("id") in wanted]
    faces = [f for f in asset.get("faces") or [] if (f.get("person") or {}).get("id") in wanted]
    return {**asset, "people": people, "faces": faces} if any(p.get("faces") for p in people) or faces else asset


def portrait(asset, row, faces_of, person_id):
    """How well a photo shows one person in a small square, and how far to zoom in on the face."""
    focused = only_people(asset, [person_id])
    faces = faces_of(focused) if focused is not asset else []
    if not faces:
        return None
    face = max(faces, key=lambda f: (f["x2"] - f["x1"]) * (f["y2"] - f["y1"]))
    tall, others = face["y2"] - face["y1"], max(0, len(faces_of(asset)) - 1)
    small = 0.4 if tall < 0.06 else 0
    return {"id": row["id"], "ar": row["ar"], "fx": round(min(1, max(0, (face["x1"] + face["x2"]) / 2)), 3),
            "fy": round(min(1, max(0, (face["y1"] + face["y2"]) / 2)), 3), "zoom": round(min(4, max(1, 0.5 / max(tall, 0.01))), 2),
            "score": row["score"], "_rank": row["score"] - 0.12 * min(others, 3) - small}
