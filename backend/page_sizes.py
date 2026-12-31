"""Page size catalogue shared by layout generation, preflight and the exporters."""
import json
from pathlib import Path

CUSTOM_SIZES_PATH = Path("/data/custom_sizes.json")
DEFAULT_SIZE_MM = (200.0, 300.0)

# Portrait, millimetres.
PAGE_SIZES_MM: dict[str, tuple[float, float]] = {
    "A4":     (210,   297),
    "A3":     (297,   420),
    "A5":     (148,   210),
    "20x20":  (200,   200),
    "20x30":  (200,   300),
    "30x30":  (300,   300),
    "30x40":  (300,   400),
    "Letter": (215.9, 279.4),
    "Custom": (200,   300),
}


def load_custom_sizes() -> list:
    try:
        return json.loads(CUSTOM_SIZES_PATH.read_text())
    except (OSError, ValueError):
        return []


def _pair(w, h) -> tuple[float, float] | None:
    try:
        w, h = float(w), float(h)
    except (TypeError, ValueError):
        return None
    return (w, h) if 0 < w < 5000 and 0 < h < 5000 else None


def profile_size_mm(profile: dict, custom_sizes: list | None = None) -> tuple[float, float]:
    """Portrait trim size of a print profile, before orientation is applied.

    page_size_mm is stored with the profile so that a book keeps its size even
    if the custom size it was made with is deleted later.
    """
    name = profile.get("page_size") or "20x30"
    if name in PAGE_SIZES_MM:
        return PAGE_SIZES_MM[name]
    for size in load_custom_sizes() if custom_sizes is None else custom_sizes:
        if name in (size.get("id"), size.get("name")):
            found = _pair(size.get("w_mm"), size.get("h_mm"))
            if found:
                return found
    stored = profile.get("page_size_mm")
    if isinstance(stored, (list, tuple)) and len(stored) == 2:
        found = _pair(*stored)
        if found:
            return found
    # "210x210" and the legacy "Custom_210x297"
    parts = name.removeprefix("Custom_").split("x")
    return (_pair(*parts) if len(parts) == 2 else None) or DEFAULT_SIZE_MM
