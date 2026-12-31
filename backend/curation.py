"""Local-first photo curation for an editable book draft.

No model, cloud service or Immich write operation is required. The caller passes
asset metadata and optionally already-authorized thumbnails. Selection is a
suggestion: excluded assets remain available to the editor.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from datetime import datetime
from io import BytesIO
from math import log1p
from typing import Any, Mapping, Sequence

from PIL import Image, ImageFilter, ImageOps, ImageStat


@dataclass(frozen=True)
class Candidate:
    asset_id: str
    event: str
    timestamp: str
    score: float
    favorite: bool
    checksum: str


def _timestamp(asset: Mapping[str, Any]) -> str:
    value = asset.get("localDateTime") or asset.get("fileCreatedAt") or ""
    if not isinstance(value, str):
        return ""
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00")).replace(tzinfo=None).isoformat()
    except ValueError:
        return ""


def _positive(value: Any) -> float:
    try:
        result = float(value)
        return result if 0 < result < float("inf") else 0.0
    except (TypeError, ValueError):
        return 0.0


def _quality(asset: Mapping[str, Any], thumbnail: bytes | None) -> float:
    exif = asset.get("exifInfo") or {}
    if not isinstance(exif, Mapping):
        exif = {}
    w = _positive(exif.get("exifImageWidth") or exif.get("imageWidth"))
    h = _positive(exif.get("exifImageHeight") or exif.get("imageHeight"))
    # Resolution saturates: very large images should not dominate all other factors.
    resolution = min(1.0, log1p(w * h / 1_000_000) / log1p(12)) if w and h else 0.45
    visual = 0.5
    if thumbnail:
        try:
            with Image.open(BytesIO(thumbnail)) as image:
                gray = ImageOps.exif_transpose(image).convert("L")
                gray.thumbnail((256, 256))
                # Compare edge contrast, ignoring artificial filter borders.
                if min(gray.size) >= 8:
                    edge = gray.filter(ImageFilter.FIND_EDGES).crop((1, 1, gray.width - 1, gray.height - 1))
                    sharp = min(1.0, ImageStat.Stat(edge).stddev[0] / 30)
                    light = 1 - abs(ImageStat.Stat(gray).mean[0] - 128) / 128
                    visual = 0.65 * sharp + 0.35 * light
        except (OSError, ValueError, Image.DecompressionBombError):
            pass  # Invalid or absent thumbnail still has a meaningful metadata score.
    return round(0.35 * resolution + 0.45 * visual + 0.20 * bool(asset.get("isFavorite")), 6)


def curate_photos(
    assets: Sequence[Mapping[str, Any]],
    *,
    limit: int,
    thumbnails: Mapping[str, bytes] | None = None,
    pinned_ids: Sequence[str] = (),
) -> dict[str, Any]:
    """Select at most limit images with date coverage and exact deduplication.

    Pinned photos are always kept (or a clear error is raised), even if they
    share a checksum. Unpinned duplicates are omitted, not deleted. Selection
    balances each represented date before allocating additional slots.
    """
    if isinstance(limit, bool) or not isinstance(limit, int) or limit < 1:
        raise ValueError("limit must be a positive integer")
    thumbnails = thumbnails or {}
    candidates: dict[str, Candidate] = {}
    for asset in assets:
        aid = asset.get("id")
        if not isinstance(aid, str) or not aid or aid in candidates:
            continue
        if str(asset.get("type", "IMAGE")).upper() != "IMAGE":
            continue
        timestamp = _timestamp(asset)
        checksum = asset.get("checksum")
        candidates[aid] = Candidate(aid, timestamp[:10] or "undated", timestamp,
                                    _quality(asset, thumbnails.get(aid)),
                                    bool(asset.get("isFavorite")),
                                    checksum if isinstance(checksum, str) else "")
    pins = set(pinned_ids)
    if len(pins) > limit:
        raise ValueError("limit is smaller than the number of pinned photos")
    if pins - candidates.keys():
        raise ValueError("one or more pinned photos are unavailable")
    rank = lambda c: (-c.score, c.timestamp or "9999", c.asset_id)
    selected = {aid: candidates[aid] for aid in pins}
    excluded: dict[str, str] = {}
    checksums = {c.checksum for c in selected.values() if c.checksum}
    groups: dict[str, list[Candidate]] = defaultdict(list)
    # Deduplicate before allocating coverage; keep the best representative.
    for c in sorted(candidates.values(), key=rank):
        if c.asset_id in selected:
            continue
        if c.checksum and c.checksum in checksums:
            excluded[c.asset_id] = "exact_duplicate"
            continue
        if c.checksum:
            checksums.add(c.checksum)
        groups[c.event].append(c)
    coverage: dict[str, int] = defaultdict(int)
    for c in selected.values():
        coverage[c.event] += 1
    positions = defaultdict(int)
    while len(selected) < limit:
        available = [event for event, group in groups.items() if positions[event] < len(group)]
        if not available:
            break
        event = min(available, key=lambda e: (coverage[e], rank(groups[e][positions[e]]), e))
        candidate = groups[event][positions[event]]
        positions[event] += 1
        selected[candidate.asset_id] = candidate
        coverage[event] += 1
    ordered = sorted(selected.values(), key=lambda c: (c.timestamp or "9999", c.asset_id))
    for aid in candidates:
        if aid not in selected:
            excluded.setdefault(aid, "photo_budget")
    return {
        "selected_ids": [c.asset_id for c in ordered],
        "scores": {aid: c.score for aid, c in candidates.items()},
        "excluded": excluded,
        "date_coverage": dict(sorted(coverage.items())),
        "candidate_count": len(candidates),
    }
