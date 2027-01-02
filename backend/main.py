import io, json, os, re, uuid, asyncio, logging, time, secrets, zipfile
from collections import defaultdict
from pathlib import Path
from datetime import date
from typing import Annotated, Any
from fastapi import FastAPI, HTTPException, Request, Depends
from fastapi.responses import JSONResponse
from fastapi.responses import Response, FileResponse
from fastapi.staticfiles import StaticFiles
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from studio_project import StudioProject
from scene_pdf import FONT_DIR, SceneExport, ScenePDF
from photo_pick import rank, shortlist
from ai_planner import PhotoPlanRequest, plan_photos
from ai_provider import AIError, photo_provider, provider, vision_provider
from ai_vision import VisualPlanRequest
from vision_jobs import VisionJobs
from ai_designer import DesignRequest, LookRequest, plan_design, plan_look
from album_generator import _get_all_faces
import demo_pictures
import people as people_store

import config_loader
import source_router as ic
from layout_engine import (build_flow, generate_layout, extract_gps_locations,
                           default_slot_grid, rebuild_flow_from_photos)
from smart_layout import smart_generate_layout, smart_extract_gps, apply_config, _DEFAULTS as SMART_DEFAULTS
from map_generator import generate_map_image
from pdf_generator import generate_pdf
from page_sizes import PAGE_SIZES_MM, CUSTOM_SIZES_PATH, load_custom_sizes as _load_custom_sizes, profile_size_mm
from print_preflight import (asset_ids_for_print, print_placements, resolution_report, metadata_dimensions,
    source_dimensions, MAX_ORIGINAL_CACHE_BYTES, MAX_SINGLE_ORIGINAL_BYTES, PT_PER_MM)
from svg_exporter import generate_svg_zip

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

DATA_DIR = Path("/data")
PROFILES_DIR = DATA_DIR / "profiles"
CONFIG_PATH  = DATA_DIR / "config.json"

# ─── DEMO MODE ───────────────────────────────────────────────────────────────
_DEMO_MODE: bool     = os.environ.get("DEMO_MODE",     "").lower() in ("1", "true", "yes")
_DEV_TOOLS: bool     = os.environ.get("PHOTOBOOK_DEV", "").lower() in ("1", "true", "yes")

# ─── AUTH & RATE LIMITING ─────────────────────────────────────────────────────
# Set PHOTOBOOK_TOKEN env var to enable auth. If unset, access is unrestricted.
# Generate a token: python3 -c "import secrets; print(secrets.token_hex(32))"
_AUTH_TOKEN   = os.environ.get("PHOTOBOOK_TOKEN", "").strip()
_AUTH_ENABLED = bool(_AUTH_TOKEN)

_rate_buckets: dict = defaultdict(lambda: {"tokens": 10.0, "last": time.time()})

def _check_bucket(key: str, capacity: float, rate: float) -> bool:
    now = time.time()
    b = _rate_buckets[key]
    b["tokens"] = min(capacity, b["tokens"] + (now - b["last"]) * rate)
    b["last"] = now
    if b["tokens"] >= 1:
        b["tokens"] -= 1
        return True
    return False

def _ip(req: Request) -> str:
    xff = req.headers.get("x-forwarded-for", "")
    return (xff.split(",")[0].strip() or (req.client.host if req.client else "?"))

async def require_auth(req: Request):
    if not _AUTH_ENABLED:
        return
    header = req.headers.get("authorization", "")
    token  = header[7:].strip() if header.startswith("Bearer ") else req.cookies.get("pb_token", "")
    if not token or not secrets.compare_digest(token, _AUTH_TOKEN):
        raise HTTPException(401, "Autenticazione richiesta")

def rl_export(req: Request):
    if not _check_bucket(f"exp:{_ip(req)}", 4, 4/60):
        raise HTTPException(429, "Troppe richieste export. Riprova tra qualche minuto.")

def rl_browse(req: Request):
    """Lookups that follow a tap. Kept apart so that looking around never blocks making something."""
    if not _check_bucket(f"look:{_ip(req)}", 60, 2):
        raise HTTPException(429, "Too many requests. Try again in a moment.")

def rl_generate(req: Request):
    if not _check_bucket(f"gen:{_ip(req)}", 10, 10/60):
        raise HTTPException(429, "Troppe richieste. Attendi un momento.")

def rl_api(req: Request):
    if not _check_bucket(f"api:{_ip(req)}", 120, 2.0):
        raise HTTPException(429, "Troppo traffico. Riprova tra poco.")
CACHE_DIR    = DATA_DIR / "cache"
EXPORT_DIR   = DATA_DIR / "exports"
PROJECTS_DIR = DATA_DIR / "projects"
PRESETS_DIR  = DATA_DIR / "presets"
CALENDARS_DIR = DATA_DIR / "calendars"
SMART_CONFIG_PATH = DATA_DIR / "smart_config.json"

def _compute_dhash(img_bytes: bytes, size: int = 8) -> int | None:
    """64-bit difference hash (dHash) using only Pillow — ~1ms per thumbnail."""
    try:
        from PIL import Image
        import io
        img = Image.open(io.BytesIO(img_bytes)).convert('L').resize((size + 1, size), Image.LANCZOS)
        px = list(img.getdata())
        return sum((px[i] > px[i + 1]) << i for i in range(size * size))
    except Exception:
        return None

for d in [PROFILES_DIR, CACHE_DIR, EXPORT_DIR, PROJECTS_DIR, PRESETS_DIR, CALENDARS_DIR]:
    d.mkdir(parents=True, exist_ok=True)

if _DEMO_MODE:
    def _s(*slots): return list(slots)
    _caption_style = {"font": "Georgia, serif", "size": 13, "color": "#e8e6e0",
                      "align": "center", "valign": "center", "bg": "#111116",
                      "italic": True, "bold": False}
    _pt_portrait = [
        {"id": "00000000-0000-0001-0001-000000000001", "label": "1 photo",
         "slots": _s({"x":0,"y":0,"w":100,"h":100})},
        {"id": "00000000-0000-0001-0001-000000000002", "label": "2 horizontal",
         "slots": _s({"x":0,"y":0,"w":100,"h":50},{"x":0,"y":50,"w":100,"h":50})},
        {"id": "00000000-0000-0001-0001-000000000003", "label": "2 vertical",
         "slots": _s({"x":0,"y":0,"w":50,"h":100},{"x":50,"y":0,"w":50,"h":100})},
        {"id": "00000000-0000-0001-0001-000000000004", "label": "3 top + 2 bottom",
         "slots": _s({"x":0,"y":0,"w":100,"h":55},{"x":0,"y":55,"w":50,"h":45},{"x":50,"y":55,"w":50,"h":45})},
        {"id": "00000000-0000-0001-0001-000000000005", "label": "2 top + big bottom",
         "slots": _s({"x":0,"y":0,"w":50,"h":40},{"x":50,"y":0,"w":50,"h":40},{"x":0,"y":40,"w":100,"h":60})},
        {"id": "00000000-0000-0001-0001-000000000006", "label": "big left + 2 right",
         "slots": _s({"x":0,"y":0,"w":60,"h":100},{"x":60,"y":0,"w":40,"h":50},{"x":60,"y":50,"w":40,"h":50})},
        {"id": "00000000-0000-0001-0001-000000000007", "label": "2 left + big right",
         "slots": _s({"x":0,"y":0,"w":40,"h":50},{"x":0,"y":50,"w":40,"h":50},{"x":40,"y":0,"w":60,"h":100})},
        {"id": "00000000-0000-0001-0001-000000000008", "label": "4 grid",
         "slots": _s({"x":0,"y":0,"w":50,"h":50},{"x":50,"y":0,"w":50,"h":50},
                     {"x":0,"y":50,"w":50,"h":50},{"x":50,"y":50,"w":50,"h":50})},
        {"id": "00000000-0000-0001-0001-000000000009", "label": "big left + 3 right",
         "slots": _s({"x":0,"y":0,"w":62,"h":100},{"x":62,"y":0,"w":38,"h":34},
                     {"x":62,"y":34,"w":38,"h":33},{"x":62,"y":67,"w":38,"h":33})},
        {"id": "00000000-0000-0001-0001-000000000010", "label": "big top + 3 bottom",
         "slots": _s({"x":0,"y":0,"w":100,"h":55},{"x":0,"y":55,"w":34,"h":45},
                     {"x":34,"y":55,"w":33,"h":45},{"x":67,"y":55,"w":33,"h":45})},
        {"id": "00000000-0000-0001-0001-000000000011", "label": "5 — top + 2×2",
         "slots": _s({"x":0,"y":0,"w":100,"h":44},{"x":0,"y":44,"w":50,"h":28},
                     {"x":50,"y":44,"w":50,"h":28},{"x":0,"y":72,"w":50,"h":28},{"x":50,"y":72,"w":50,"h":28})},
        {"id": "00000000-0000-0001-0001-000000000012", "label": "6 grid 2×3",
         "slots": _s({"x":0,"y":0,"w":50,"h":34},{"x":50,"y":0,"w":50,"h":34},
                     {"x":0,"y":34,"w":50,"h":33},{"x":50,"y":34,"w":50,"h":33},
                     {"x":0,"y":67,"w":50,"h":33},{"x":50,"y":67,"w":50,"h":33})},
        {"id": "00000000-0000-0001-0001-000000000013", "label": "3 columns",
         "slots": _s({"x":0,"y":0,"w":34,"h":100},{"x":34,"y":0,"w":33,"h":100},{"x":67,"y":0,"w":33,"h":100})},
    ]
    _pt_landscape = [
        {"id": "00000000-0000-0001-0002-000000000001", "label": "1 photo",
         "slots": _s({"x":0,"y":0,"w":100,"h":100})},
        {"id": "00000000-0000-0001-0002-000000000002", "label": "2 vertical",
         "slots": _s({"x":0,"y":0,"w":50,"h":100},{"x":50,"y":0,"w":50,"h":100})},
        {"id": "00000000-0000-0001-0002-000000000003", "label": "2 horizontal",
         "slots": _s({"x":0,"y":0,"w":100,"h":50},{"x":0,"y":50,"w":100,"h":50})},
        {"id": "00000000-0000-0001-0002-000000000004", "label": "big left + 2 right",
         "slots": _s({"x":0,"y":0,"w":60,"h":100},{"x":60,"y":0,"w":40,"h":50},{"x":60,"y":50,"w":40,"h":50})},
        {"id": "00000000-0000-0001-0002-000000000005", "label": "2 left + big right",
         "slots": _s({"x":0,"y":0,"w":40,"h":50},{"x":0,"y":50,"w":40,"h":50},{"x":40,"y":0,"w":60,"h":100})},
        {"id": "00000000-0000-0001-0002-000000000006", "label": "big top + 2 bottom",
         "slots": _s({"x":0,"y":0,"w":100,"h":60},{"x":0,"y":60,"w":50,"h":40},{"x":50,"y":60,"w":50,"h":40})},
        {"id": "00000000-0000-0001-0002-000000000007", "label": "2 top + big bottom",
         "slots": _s({"x":0,"y":0,"w":50,"h":42},{"x":50,"y":0,"w":50,"h":42},{"x":0,"y":42,"w":100,"h":58})},
        {"id": "00000000-0000-0001-0002-000000000008", "label": "4 grid",
         "slots": _s({"x":0,"y":0,"w":50,"h":50},{"x":50,"y":0,"w":50,"h":50},
                     {"x":0,"y":50,"w":50,"h":50},{"x":50,"y":50,"w":50,"h":50})},
        {"id": "00000000-0000-0001-0002-000000000009", "label": "big left + 3 right",
         "slots": _s({"x":0,"y":0,"w":62,"h":100},{"x":62,"y":0,"w":38,"h":34},
                     {"x":62,"y":34,"w":38,"h":33},{"x":62,"y":67,"w":38,"h":33})},
        {"id": "00000000-0000-0001-0002-000000000010", "label": "big top + 3 bottom",
         "slots": _s({"x":0,"y":0,"w":100,"h":55},{"x":0,"y":55,"w":34,"h":45},
                     {"x":34,"y":55,"w":33,"h":45},{"x":67,"y":55,"w":33,"h":45})},
        {"id": "00000000-0000-0001-0002-000000000011", "label": "5 — 3 top + 2 bottom",
         "slots": _s({"x":0,"y":0,"w":34,"h":55},{"x":34,"y":0,"w":33,"h":55},{"x":67,"y":0,"w":33,"h":55},
                     {"x":0,"y":55,"w":50,"h":45},{"x":50,"y":55,"w":50,"h":45})},
        {"id": "00000000-0000-0001-0002-000000000012", "label": "6 grid 3×2",
         "slots": _s({"x":0,"y":0,"w":34,"h":50},{"x":34,"y":0,"w":33,"h":50},{"x":67,"y":0,"w":33,"h":50},
                     {"x":0,"y":50,"w":34,"h":50},{"x":34,"y":50,"w":33,"h":50},{"x":67,"y":50,"w":33,"h":50})},
        {"id": "00000000-0000-0001-0002-000000000013", "label": "3 rows",
         "slots": _s({"x":0,"y":0,"w":100,"h":34},{"x":0,"y":34,"w":100,"h":33},{"x":0,"y":67,"w":100,"h":33})},
    ]
    _base = {"duplex": False, "margin_mm": 10.0, "bleed": False, "bleed_mm": 3.0, "gap_mm": 3.0,
             "caption_style": _caption_style, "export_dpi": 300, "color_profile": "srgb",
             "crop_marks": False, "body_paper_gsm": 90.0}
    _portrait = {**_base, "name": "Demo A4 Portrait", "page_size": "A4",
                 "orientation": "portrait", "page_types": _pt_portrait}
    _landscape = {**_base, "name": "Demo A4 Landscape", "page_size": "A4",
                  "orientation": "landscape", "page_types": _pt_landscape}
    (PROFILES_DIR / "00000000-0000-0000-0000-000000000101.json").write_text(json.dumps(_portrait, indent=2))
    (PROFILES_DIR / "00000000-0000-0000-0000-000000000102.json").write_text(json.dumps(_landscape, indent=2))

def _load_smart_config() -> dict:
    if SMART_CONFIG_PATH.exists():
        try:
            return json.loads(SMART_CONFIG_PATH.read_text())
        except Exception:
            pass
    return dict(SMART_DEFAULTS)

# Apply smart layout config at startup
apply_config(_load_smart_config())

app = FastAPI(title="PhotoBook Creator")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

# ── Auth middleware: blocks /api/* unless valid token provided ─────────────────
@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    path = request.url.path
    # Always allow: auth endpoints, static files, SPA fallback
    if not path.startswith("/api/") or path.startswith("/api/auth"):
        return await call_next(request)
    if not _AUTH_ENABLED:
        return await call_next(request)
    header = request.headers.get("authorization", "")
    token  = header[7:].strip() if header.startswith("Bearer ") else request.cookies.get("pb_token", "")
    if token and secrets.compare_digest(token, _AUTH_TOKEN):
        return await call_next(request)
    return JSONResponse({"detail": "Autenticazione richiesta"}, status_code=401)

# ── Auth endpoints (no auth required) ─────────────────────────────────────────
@app.post("/api/auth/login")
async def login(request: Request):
    if not _AUTH_ENABLED:
        return {"ok": True, "token": ""}
    body = await request.json()
    password = body.get("password", "")
    if not password or not secrets.compare_digest(password, _AUTH_TOKEN):
        raise HTTPException(401, "Password errata")
    resp = JSONResponse({"ok": True, "token": _AUTH_TOKEN})
    resp.set_cookie("pb_token", _AUTH_TOKEN, httponly=True, samesite="strict", max_age=60*60*24*30)
    return resp

@app.post("/api/auth/logout")
async def logout():
    resp = JSONResponse({"ok": True})
    resp.delete_cookie("pb_token")
    return resp

@app.get("/api/auth/status")
async def auth_status():
    return {"enabled": _AUTH_ENABLED}

# ─── CONFIG ──────────────────────────────────────────────────────────────────

class ConfigModel(BaseModel):
    immich_url: str = ""
    api_key: str = ""
    stadia_api_key: str = ""
    source_type: str = "immich"
    local_photos_path: str = ""

def _mask_key(key: str) -> str:
    if not key:
        return ""
    return key[:4] + "•" * max(0, len(key) - 8) + key[-4:] if len(key) > 8 else "•" * len(key)

@app.get("/api/config")
async def get_config():
    if CONFIG_PATH.exists():
        data = json.loads(CONFIG_PATH.read_text())
        key = data.get("api_key", "")
        if key:
            data["api_key"] = _mask_key(key)
            data["api_key_set"] = True
        else:
            data["api_key_set"] = False
        skey = data.get("stadia_api_key", "")
        if skey:
            data["stadia_api_key"] = _mask_key(skey)
            data["stadia_api_key_set"] = True
        else:
            # Also check env var
            data["stadia_api_key_set"] = bool(os.getenv("STADIA_MAPS_API_KEY", "").strip())
        return data
    return {"immich_url": "", "api_key": "", "api_key_set": False,
            "stadia_api_key": "", "stadia_api_key_set": bool(os.getenv("STADIA_MAPS_API_KEY", "").strip())}

@app.post("/api/config")
async def save_config(cfg: ConfigModel):
    if _DEMO_MODE:
        return {"ok": True}
    payload = cfg.dict()
    existing = json.loads(CONFIG_PATH.read_text()) if CONFIG_PATH.exists() else {}
    if "•" in payload.get("api_key", ""):
        payload["api_key"] = existing.get("api_key", "")
    if "•" in payload.get("stadia_api_key", ""):
        payload["stadia_api_key"] = existing.get("stadia_api_key", "")
    CONFIG_PATH.write_text(json.dumps(payload, indent=2))
    return {"ok": True}

@app.get("/api/config/test")
async def test_config():
    ok = await ic.test_connection()
    cfg = json.loads(CONFIG_PATH.read_text()) if CONFIG_PATH.exists() else {}
    return {"connected": ok, "demo": _DEMO_MODE, "dev_tools": _DEV_TOOLS,
            "source_type": cfg.get("source_type", "immich")}

@app.get("/api/custom-sizes")
async def get_custom_sizes():
    return _load_custom_sizes()

class CustomSize(BaseModel):
    name: str
    w_mm: float
    h_mm: float

@app.post("/api/custom-sizes")
async def add_custom_size(size: CustomSize):
    sizes = _load_custom_sizes()
    entry = {"id": str(uuid.uuid4()), "name": size.name, "w_mm": size.w_mm, "h_mm": size.h_mm}
    sizes.append(entry)
    CUSTOM_SIZES_PATH.write_text(json.dumps(sizes, indent=2))
    return entry

@app.delete("/api/custom-sizes/{sid}")
async def delete_custom_size(sid: str):
    sizes = [s for s in _load_custom_sizes() if s.get("id") != sid]
    CUSTOM_SIZES_PATH.write_text(json.dumps(sizes, indent=2))
    return {"ok": True}

# ─── PROFILES ────────────────────────────────────────────────────────────────

class Profile(BaseModel):
    name: str
    page_size: str = "20x30"
    orientation: str = "portrait"
    duplex: bool = False
    margin_mm: float = 5.0
    margin_top: float | None = None     # if None, falls back to margin_mm
    margin_right: float | None = None
    margin_bottom: float | None = None
    margin_left: float | None = None
    bleed: bool = False
    bleed_mm: float = 3.0
    gap_mm: float = 3.0
    page_types: list[dict] = []
    caption_style: dict = {
        "font": "Georgia, serif",
        "size": 13,
        "color": "#e8e6e0",
        "align": "center",
        "valign": "center",
        "bg": "#111116",
        "italic": True,
        "bold": False,
    }
    cover_style: dict | None = None        # legacy — kept for backward compat
    cover: dict | None = None              # new 5-element cover structure
    body_paper_gsm: float = 90.0           # inner pages gsm — used for spine width estimate
    divider_style: dict | None = None  # layout della pagina divisore album
    map_style: dict | None = None
    export_dpi: int = 300
    color_profile: str = "srgb"    # srgb | adobe_rgb | fogra39 | fogra51 | swop
    crop_marks: bool = False        # stampa crocini di taglio agli angoli

@app.post("/api/profiles/{pid}/duplicate")
async def duplicate_profile(pid: str):
    path = PROFILES_DIR / f"{pid}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    data = json.loads(path.read_text())
    new_data = {**data, "name": f"{data.get('name','')} (copia)"}
    # Give fresh UUIDs to all page types
    new_data["page_types"] = [
        {**pt, "id": str(uuid.uuid4())}
        for pt in data.get("page_types", [])
    ]
    new_pid = str(uuid.uuid4())
    (PROFILES_DIR / f"{new_pid}.json").write_text(json.dumps(new_data, indent=2))
    new_data["id"] = new_pid
    return new_data

def _with_size(data: dict) -> dict:
    """Attach the resolved trim size so the editor and exporters agree on it."""
    return {**data, "page_size_mm": list(profile_size_mm(data))}

def _default_page_types():
    return [
        {"id": str(uuid.uuid4()), "label": "1 foto", "slots": default_slot_grid(1)},
        {"id": str(uuid.uuid4()), "label": "2 foto", "slots": default_slot_grid(2)},
        {"id": str(uuid.uuid4()), "label": "4 foto", "slots": default_slot_grid(4)},
    ]

@app.get("/api/profiles")
async def list_profiles():
    profiles = []
    for f in PROFILES_DIR.glob("*.json"):
        try:
            data = _with_size(json.loads(f.read_text()))
            data["id"] = f.stem
            profiles.append(data)
        except Exception:
            pass
    return profiles

@app.post("/api/profiles")
async def create_profile(profile: Profile):
    pid = str(uuid.uuid4())
    data = _with_size(profile.dict())
    if not data["page_types"]:
        data["page_types"] = _default_page_types()
    (PROFILES_DIR / f"{pid}.json").write_text(json.dumps(data, indent=2))
    data["id"] = pid
    return data

@app.put("/api/profiles/{pid}")
async def update_profile(pid: str, profile: Profile):
    path = PROFILES_DIR / f"{pid}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    data = profile.dict()
    previous = json.loads(path.read_text())
    if previous.get("page_size") == data["page_size"]:
        data["page_size_mm"] = previous.get("page_size_mm")
    data = _with_size(data)
    path.write_text(json.dumps(data, indent=2))
    data["id"] = pid
    return data

@app.delete("/api/profiles/{pid}")
async def delete_profile(pid: str):
    path = PROFILES_DIR / f"{pid}.json"
    if path.exists():
        path.unlink()
    return {"ok": True}

@app.get("/api/profiles/{pid}")
async def get_profile(pid: str):
    path = PROFILES_DIR / f"{pid}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    data = _with_size(json.loads(path.read_text()))
    data["id"] = pid
    return data

# ─── ALBUMS ──────────────────────────────────────────────────────────────────

@app.get("/api/albums")
async def list_albums():
    try:
        albums = await ic.get_albums()
        return albums
    except Exception as e:
        raise HTTPException(502, f"Immich error: {e}")

@app.get("/api/albums/{album_id}")
async def get_album(album_id: str):
    try:
        album = await ic.get_album_detail(album_id)
        return album
    except Exception as e:
        raise HTTPException(502, f"Immich error: {e}")

# ─── PHOTO PROXY ─────────────────────────────────────────────────────────────

@app.get("/api/thumb/{asset_id}")
async def get_thumbnail(asset_id: str, size: str = "thumbnail", t: str = ""):
    safe_t = t[:20].replace(":", "").replace("/", "").replace(".", "") if t else ""
    suffix = f"_{safe_t}" if safe_t else ""
    cache_key = CACHE_DIR / f"{asset_id}_{size}{suffix}.jpg"
    _NC = {"Cache-Control": "no-cache, must-revalidate"}
    if cache_key.exists():
        return Response(cache_key.read_bytes(), media_type="image/jpeg", headers=_NC)
    try:
        data = await ic.get_asset_thumbnail(asset_id, size)
        if not demo_pictures.is_drawn(data):
            cache_key.write_bytes(data)
        return Response(data, media_type="image/jpeg", headers=_NC)
    except Exception as e:
        raise HTTPException(502, f"Thumb error: {e}")

@app.get("/api/mapcache/{key}")
async def get_map_cache(key: str):
    """Serve a pre-generated map PNG from the cache."""
    cache_path = CACHE_DIR / f"{key}.png"
    if not cache_path.exists():
        raise HTTPException(404, "Map not found")
    return Response(cache_path.read_bytes(), media_type="image/png")

# ─── CAPTION → IMMICH DESCRIPTION ────────────────────────────────────────────

class CaptionSyncRequest(BaseModel):
    asset_id: str
    description: str

@app.post("/api/assets/{asset_id}/description")
async def sync_caption_description(asset_id: str, body: CaptionSyncRequest):
    """Sync a caption text back to the asset description in Immich."""
    ok = await ic.update_asset_description(asset_id, body.description)
    if not ok:
        raise HTTPException(500, "Failed to update description in Immich")
    return {"ok": True}

# ─── NEW UNIFIED LAYOUT GENERATOR ────────────────────────────────────────────

from album_generator import generate_album, recalculate_from_items
from curation import curate_photos

# In-memory store for last generation log (keyed by session, simplified to one global)
_last_log: dict[str, str] = {}

class GenerateRequest(BaseModel):
    album_id: str
    profile_id: str
    config: dict = {}

@app.post("/api/layout/generate")
async def generate_layout_new(req: GenerateRequest, _rl: None = Depends(rl_generate)):
    """
    Unified layout generator — replaces /api/layout and /api/layout/smart.
    Uses the profile's page_types and the config options passed by the client.
    """
    try:
        album = await ic.get_album_detail(req.album_id)
    except Exception as e:
        raise HTTPException(502, f"Immich error: {e}")

    path = PROFILES_DIR / f"{req.profile_id}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    profile = _with_size(json.loads(path.read_text()))
    profile["id"] = req.profile_id

    assets = sorted(
        people_store.without_never([a for a in album.get("assets", []) if a.get("type","IMAGE").upper() != "VIDEO"]),
        key=lambda a: a.get("localDateTime", "")
    )

    cfg = dict(req.config or {})
    ai_selected_ids = cfg.pop("ai_selected_ids", None)
    ai_exclusions = []
    if ai_selected_ids is not None:
        if (not isinstance(ai_selected_ids, list) or not 1 <= len(ai_selected_ids) <= 60
                or any(not isinstance(aid, str) for aid in ai_selected_ids)
                or len(set(ai_selected_ids)) != len(ai_selected_ids)
                or not set(ai_selected_ids).issubset({a["id"] for a in assets})):
            raise HTTPException(422, "AI selection must contain unique photos from this album")
        selected = set(ai_selected_ids)
        for asset in assets:
            if asset["id"] not in selected:
                ai_exclusions.append({"asset_id": asset["id"], "filename": asset.get("originalFileName", ""),
                    "datetime": asset.get("localDateTime", ""), "reason": "ai_shortlist",
                    "detail": "Not selected for this draft; original photo is unchanged."})
        assets = [a for a in assets if a["id"] in selected]
        cfg.update({"curation_target": 0, "quality_filter": False, "remove_duplicates": False})
    curation_target = cfg.get("curation_target", 0)
    if isinstance(curation_target, bool) or not isinstance(curation_target, int) or not 0 <= curation_target <= 1000:
        raise HTTPException(422, "curation_target must be an integer between 0 and 1000")

    # Enrich assets with people/faces + checksum + isFavorite when needed.
    # The album endpoint may return isFavorite unreliably — fetch from individual asset API
    # when favorites_full_page is on to guarantee accuracy.
    needs_faces = cfg.get("face_crop", True)
    needs_dedup = cfg.get("remove_duplicates", False)
    needs_favs  = cfg.get("favorites_full_page", False)
    # thumbhash always needed for thumbnail cache invalidation (detects Immich UI rotations)
    enrich_fields = ["thumbhash"]
    if needs_faces:
        enrich_fields.extend(["people", "faces"])
    if needs_dedup or curation_target:
        enrich_fields.extend(["checksum"])
    if needs_favs or curation_target:
        enrich_fields.append("isFavorite")
    assets = await ic.enrich_assets(assets, fields=enrich_fields)

    # Always re-fetch all thumbnails from Immich during layout generation.
    # Immich UI edits (rotation, crop) are reflected in the thumbnail immediately
    # but thumbhash/updatedAt may not update synchronously — so cache invalidation
    # heuristics are unreliable. Re-fetching in parallel is fast (~60KB each).
    fetched_thumbs = await ic.fetch_assets_bulk(
        [a["id"] for a in assets], hires=False, max_concurrent=8
    )
    for asset in assets:
        aid  = asset["id"]
        data = fetched_thumbs.get(aid)
        if data:
            cache_path = CACHE_DIR / f"{aid}_thumbnail.jpg"
            try:
                if not demo_pictures.is_drawn(data):
                    cache_path.write_bytes(data)
                th = (asset.get("thumbhash") or "").strip()
                if th:
                    (CACHE_DIR / f"{aid}_thumbhash.txt").write_text(th)
            except Exception:
                pass
            try:
                from PIL import Image
                import io as _io
                with Image.open(_io.BytesIO(data)) as _img:
                    asset["_thumb_w"], asset["_thumb_h"] = _img.size
                if needs_dedup:
                    asset["_dhash"] = _compute_dhash(data)
            except Exception:
                pass

    curation_exclusions = []
    if curation_target and len(assets) > curation_target:
        selection = curate_photos(assets, limit=curation_target, thumbnails=fetched_thumbs)
        selected_ids = set(selection["selected_ids"])
        for asset in assets:
            aid = asset["id"]
            if aid not in selected_ids:
                reason = selection["excluded"].get(aid, "photo_budget")
                curation_exclusions.append({
                    "asset_id": aid,
                    "filename": asset.get("originalFileName", ""),
                    "datetime": asset.get("localDateTime", ""),
                    "reason": reason,
                    "detail": "Excluded from suggested draft; original photo is unchanged.",
                })
        assets = [a for a in assets if a["id"] in selected_ids]

    pages, transforms, log_text, page_logs, excluded_photos = generate_album(assets, profile, cfg)
    excluded_photos = ai_exclusions + curation_exclusions + excluded_photos
    locations = extract_gps_locations(assets)

    # Post-process map items: generate PNG, save to cache, replace locations with map_key
    if cfg.get("fill_empty_with_map"):
        import hashlib as _hl
        _map_style = profile.get("map_style") or {}
        # Build page_num → slot_idx → slot_log lookup for back-filling map_key
        plog_index: dict[int, dict[int, dict]] = {}
        for pl in page_logs:
            plog_index[pl["page_num"]] = {s["slot_idx"]: s for s in pl.get("slots", [])}
        for pi, page in enumerate(pages):
            page_num = pi + 1
            for si, it in enumerate(page.get("items", [])):
                item = it.get("item")
                if item and item.get("type") == "map":
                    locs = item.pop("locations", [])
                    if locs:
                        # Include map_style in cache key so style changes invalidate cache
                        key = "map_" + _hl.md5(
                            json.dumps({"locs": locs, "style": _map_style}, sort_keys=True).encode()
                        ).hexdigest()[:12]
                        cache_path = CACHE_DIR / f"{key}.png"
                        if not cache_path.exists():
                            img_bytes = generate_map_image(locs, 800, 500, map_style=_map_style)
                            if img_bytes:
                                cache_path.write_bytes(img_bytes)
                        item["map_key"] = key
                        # Propagate map_key to the corresponding slot_log
                        sl = plog_index.get(page_num, {}).get(si)
                        if sl:
                            sl["map_key"] = key

    # Store log for download
    _last_log["latest"] = log_text

    # Best photo for divider: first favorite, or first asset
    _favs = [a for a in assets if a.get("isFavorite")]
    _pool = _favs or assets
    best_photo_id = _pool[0]["id"] if _pool else None

    # Date range from actual photo timestamps
    _english = cfg.get("lang") == "en"
    _MONTHS = (['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'] if _english else
               ['gen','feb','mar','apr','mag','giu','lug','ago','set','ott','nov','dic'])
    def _fmt_date(iso: str) -> str:
        try:
            d = iso[:10]; y,m,day = int(d[:4]),int(d[5:7]),int(d[8:10])
            return f"{day} {_MONTHS[m-1]} {y}"
        except Exception:
            return iso[:10]
    _dates = sorted(a.get("localDateTime","") for a in assets if a.get("localDateTime"))
    if len(_dates) >= 2 and _dates[0][:10] != _dates[-1][:10]:
        _span = "{} – {}" if _english else "dal {} al {}"
        date_range = _span.format(_fmt_date(_dates[0]), _fmt_date(_dates[-1]))
    elif _dates:
        date_range = _fmt_date(_dates[0])
    else:
        date_range = ""

    return {
        "album": {
            "id":            album["id"],
            "albumName":     album.get("albumName", ""),
            "description":   album.get("description", ""),
            "assetCount":    len(assets),
            "best_photo_id": best_photo_id,
            "dateRange":     date_range,
        },
        "profile":          profile,
        "pages":            pages,
        "locations":        locations,
        "photo_transforms": transforms,
        "page_logs":        page_logs,
        "excluded_photos":  excluded_photos,
    }

@app.get("/api/layout/generate/log")
async def download_generation_log():
    """Download the log from the last album generation."""
    log = _last_log.get("latest", "Nessun log disponibile. Genera un album prima.")
    return Response(
        content=log.encode("utf-8"),
        media_type="text/plain; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="album_generation_log.txt"'},
    )

# ─── LAYOUT GENERATION ───────────────────────────────────────────────────────

class LayoutRequest(BaseModel):
    album_id: str
    profile_id: str

@app.post("/api/layout")
async def generate_layout_endpoint(req: LayoutRequest):
    # Load album
    try:
        album = await ic.get_album_detail(req.album_id)
    except Exception as e:
        raise HTTPException(502, f"Immich error: {e}")

    # Load profile
    path = PROFILES_DIR / f"{req.profile_id}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    profile = _with_size(json.loads(path.read_text()))
    profile["id"] = req.profile_id

    assets = sorted(
        album.get("assets", []),
        key=lambda a: a.get("localDateTime", "")
    )

    flow = build_flow(assets)
    pages = generate_layout(flow, profile)
    locations = extract_gps_locations(assets)

    return {
        "album": {
            "id": album["id"],
            "albumName": album.get("albumName", ""),
            "description": album.get("description", ""),
            "assetCount": len(assets),
        },
        "profile": profile,
        "pages": pages,
        "locations": locations,
    }


class RecalcRequest(BaseModel):
    photo_items: list[dict]   # photo items in desired order (no captions, no nulls)
    profile_id: str
    gen_config: dict = {}     # generation options used for this layout

@app.post("/api/layout/recalculate")
async def recalculate_layout(req: RecalcRequest):
    """Re-pack a custom-ordered list of photos into pages using the full generation algorithm."""
    path = PROFILES_DIR / f"{req.profile_id}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    profile = _with_size(json.loads(path.read_text()))
    profile["id"] = req.profile_id

    pages, log_text = recalculate_from_items(req.photo_items, profile, req.gen_config)
    _last_log["latest"] = log_text
    return {"pages": pages}


@app.get("/api/smart-config")
async def get_smart_config():
    cfg = _load_smart_config()
    return {**SMART_DEFAULTS, **cfg}

class SmartConfigModel(BaseModel):
    event_gap_min:        float = 60
    event_clustering:     bool  = True
    min_quality:          float = 0.05
    similarity_threshold: float = 0.97
    max_per_page:         int   = 6
    remove_duplicates:    bool  = True
    quality_filter:       bool  = True
    rhythm_alternation:   bool  = True
    favorite_full_page:   bool  = True
    face_aware_crop:      bool  = True

@app.put("/api/smart-config")
async def save_smart_config(cfg: SmartConfigModel):
    data = cfg.dict()
    SMART_CONFIG_PATH.write_text(json.dumps(data, indent=2))
    apply_config(data)
    return data

class SmartLayoutRequest(BaseModel):
    album_id:  str
    profile_id: str

@app.post("/api/layout/smart")
async def smart_layout_endpoint(req: SmartLayoutRequest):
    """Layout intelligente: analisi qualità, clustering, face-aware crop, preferiti."""
    try:
        album = await ic.get_album_detail(req.album_id)
    except Exception as e:
        raise HTTPException(502, f"Immich error: {e}")

    path = PROFILES_DIR / f"{req.profile_id}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    profile = _with_size(json.loads(path.read_text()))
    profile["id"] = req.profile_id

    assets = sorted(album.get("assets", []), key=lambda a: a.get("localDateTime", ""))

    photo_cache: dict[str, bytes] = {}

    async def fetch_thumb(asset_id: str):
        try:
            data = await ic.get_asset_thumbnail(asset_id, "thumbnail")
            photo_cache[asset_id] = data
        except Exception:
            pass

    await asyncio.gather(*[fetch_thumb(a["id"]) for a in assets])

    from album_generator import _get_page_ar as _compute_page_ar
    page_ar = _compute_page_ar(profile)
    pages, suggested_transforms = smart_generate_layout(assets, photo_cache, page_ar)
    locations = smart_extract_gps(assets)

    return {
        "album": {
            "id": album["id"],
            "albumName": album.get("albumName", ""),
            "description": album.get("description", ""),
            "assetCount": len(assets),
        },
        "profile": profile,
        "pages": pages,
        "locations": locations,
        "photo_transforms": suggested_transforms,  # crop centrati sui volti
        "engine": "smart",
    }

# ─── MAP ─────────────────────────────────────────────────────────────────────

class MapRequest(BaseModel):
    locations: list[dict]
    map_style: dict = {}

@app.post("/api/map")
async def get_map(req: MapRequest):
    img_bytes = generate_map_image(req.locations, 800, 400, map_style=req.map_style or {})
    if img_bytes:
        return Response(img_bytes, media_type="image/png")
    raise HTTPException(404, "No locations")

_TORINO_TEST = [
    {"lat": 45.0703, "lon": 7.6869, "name": "Torino"},
    {"lat": 45.0752, "lon": 7.6750, "name": "Porta Susa"},
    {"lat": 45.0637, "lon": 7.6919, "name": "Gran Madre"},
    {"lat": 45.0781, "lon": 7.6825, "name": "Lingotto"},
    {"lat": 45.0710, "lon": 7.7024, "name": "Sassi"},
]

class MapPreviewRequest(BaseModel):
    map_style: dict = {}

@app.post("/api/map-preview")
async def map_preview_endpoint(req: MapPreviewRequest):
    img_bytes = generate_map_image(_TORINO_TEST, 400, 400, map_style=req.map_style)
    if not img_bytes:
        raise HTTPException(404, "Generation failed")
    return Response(img_bytes, media_type="image/png")

# ─── PDF + SVG EXPORT ────────────────────────────────────────────────────────

class ExportRequest(BaseModel):
    album_id: str
    profile_id: str
    pages: list[dict]
    locations: list[dict] = []
    photo_transforms: dict = {}
    format: str = "pdf"           # "pdf" | "svg"
    date_range: str = ""          # as shown on the cover in the editor
    count_label: str = ""
    album_name:  str = ""   # title chosen for the book, if it is not the album's own
    quality: str = "hires"        # "hires" | "preview"
    cover_override:   dict | None = None  # live cover config from frontend (overrides saved profile)
    profile_override: dict | None = None  # hot-editable fields from export modal (dpi, color, gsm…)

# ── Export progress + cancel tracking ────────────────────────────────────────
_export_progress: dict[str, Any] = {"pct": 0, "step": "", "done": False, "error": ""}
_export_cancel: bool = False

@app.get("/api/export/progress")
async def export_progress():
    return _export_progress

@app.delete("/api/export")
async def cancel_export():
    global _export_cancel
    _export_cancel = True
    return {"ok": True}

@app.get("/api/export/color_profiles")
async def get_color_profiles():
    from pdf_generator import ICC_PROFILES, _icc_path
    result = {}
    for pid, path in ICC_PROFILES.items():
        if path is None:
            result[pid] = {"available": False, "reason": "File ICC non incluso in questa installazione. Verrà usato sRGB come fallback."}
        elif _icc_path(pid) is not None:
            result[pid] = {"available": True, "reason": ""}
        else:
            result[pid] = {"available": False, "reason": f"File ICC mancante sul server ({path}). Verrà usato sRGB come fallback."}
    return result

def _set_progress(pct: int, step: str):
    _export_progress.update({"pct": pct, "step": step, "done": False, "error": ""})

def _check_cancel():
    if _export_cancel:
        raise HTTPException(499, "Export annullato dall'utente")

# Max foto hi-res in RAM contemporaneamente (evita OOM)
# 200 foto × ~4MB preview JPEG ≈ 800MB — limite ragionevole per un server entry-level
# Value configured via config_loader cfg('performance', 'max_hires_photos')

async def _fetch_photos(asset_ids: set, hires: bool = False) -> dict:
    """
    Fetch photos for export using a shared HTTP client with connection pooling.
    Limits concurrency via semaphore to avoid OOM and Immich overload.
    """
    ids   = list(asset_ids)
    total = len(ids)
    mode  = "preview hi-res" if hires else "thumbnail"
    logger.info(f"Fetching {total} photos [{mode}]")

    _max_hires = config_loader.cfg('performance', 'max_hires_photos')
    if hires and total > _max_hires:
        raise ValueError(
            f"Troppo foto hi-res ({total} > {_max_hires}). "
            f"Usa la modalità 'Anteprima' oppure dividi l'album in parti più piccole."
        )

    def on_progress(done: int, tot: int):
        pct = 10 + int(done / tot * 60)   # 10% → 70%
        _set_progress(pct, f"Scaricamento foto {done}/{tot}")

    photo_cache = await ic.fetch_assets_bulk(
        ids,
        hires=hires,
        on_progress=on_progress,
        max_concurrent=config_loader.cfg('performance', 'concurrent_hires_downloads') if hires else config_loader.cfg('performance', 'concurrent_thumb_downloads'),
    )
    logger.info(f"Fetch done: {len(photo_cache)}/{total}")
    return photo_cache

def _export_profile(req):
    if Path(req.profile_id).name != req.profile_id:
        raise HTTPException(422, "Invalid profile")
    path = PROFILES_DIR / f"{req.profile_id}.json"
    if not path.exists():
        raise HTTPException(404, "Profile not found")
    profile = json.loads(path.read_text())
    if req.cover_override is not None:
        profile["cover"] = req.cover_override
    if req.profile_override:
        for key in ("body_paper_gsm","export_dpi","color_profile","crop_marks"):
            if key in req.profile_override:
                profile[key] = req.profile_override[key]
    return profile

def _print_report(req,profile,dimensions):
    w,h = profile_size_mm(profile)
    if profile.get("orientation")=="landscape":
        w,h=h,w
    placements,issues=print_placements(req.pages,profile,req.photo_transforms,w*PT_PER_MM,h*PT_PER_MM)
    result=resolution_report(placements,dimensions,int(profile.get("export_dpi") or 300),issues)
    result.update({"trim_mm":[w,h],"bleed_mm":profile.get("bleed_mm",3) if profile.get("bleed") else 0})
    return result

@app.post("/api/print/preflight")
async def print_preflight(req: ExportRequest, _rl: None=Depends(rl_generate)):
    profile=_export_profile(req)
    album=await ic.get_album_detail(req.album_id)
    by_id={a["id"]:a for a in album.get("assets",[]) if a.get("id")}
    ids=asset_ids_for_print(req.pages,profile)
    dimensions={aid:metadata_dimensions(by_id.get(aid,{})) for aid in ids}
    # Fetch missing details from other albums or when album metadata is incomplete.
    missing=[aid for aid in ids if not dimensions[aid]][:200]
    semaphore=asyncio.Semaphore(6)
    async def check(aid):
        async with semaphore:
            try:
                dimensions[aid]=metadata_dimensions(await ic.get_asset_detail(aid))
            except Exception:
                pass
    await asyncio.gather(*(check(aid) for aid in missing))
    return {**_print_report(req,profile,dimensions),"source":"metadata_estimate","demo":_DEMO_MODE}

async def _fetch_print_originals(ids):
    cache={}
    dimensions={}
    total=0
    for index,aid in enumerate(sorted(ids)):
        _check_cancel()
        try:
            raw,_=await ic.get_asset_print_original(aid)
            if len(raw)>MAX_SINGLE_ORIGINAL_BYTES or total+len(raw)>MAX_ORIGINAL_CACHE_BYTES:
                raise ValueError("Original photo export exceeds the memory budget; split the book or use preview quality.")
            dimensions[aid]=await asyncio.to_thread(source_dimensions,raw)
        except ValueError:
            raise
        except Exception:
            raise ValueError("An original photo could not be downloaded or decoded. Export stopped.")
        cache[aid]=raw
        total+=len(raw)
        _set_progress(10+int((index+1)/max(len(ids),1)*60),f"Original photos {index+1}/{len(ids)}")
    return cache,dimensions

@app.post("/api/export")
async def export_book(req: ExportRequest, _rl: None = Depends(rl_export)):
    global _export_cancel
    _export_cancel = False
    _export_progress.update({"pct": 0, "step": "Avvio…", "done": False, "error": ""})
    try:
        _set_progress(2, "Caricamento album da Immich…")
        _check_cancel()
        try:
            album = await ic.get_album_detail(req.album_id)
        except Exception as e:
            raise HTTPException(502, f"Immich error: {e}")

        profile = _export_profile(req)
        package = bool((profile.get("cover") or {}).get("export_print_package"))
        if package and (req.format != "pdf" or req.quality != "original" or profile.get("crop_marks")):
            raise HTTPException(422,"Print package requires original-quality PDF without crop marks")
        asset_ids = asset_ids_for_print(req.pages,profile)
        original_report = None
        _set_progress(8, f"Download {len(asset_ids)} foto…")
        _check_cancel()
        if req.quality=="original":
            if req.format!="pdf":
                raise HTTPException(422,"Original-quality mode is available for PDF only")
            try:
                photo_cache,dimensions=await _fetch_print_originals(asset_ids)
                original_report=_print_report(req,profile,dimensions)
            except ValueError as e:
                raise HTTPException(422,str(e))
        else:
            hires = req.quality != "preview"
            photo_cache = await _fetch_photos(asset_ids, hires=hires)
        print_headers = {}
        if original_report:
            print_headers["X-Print-Warnings"]=str(len(original_report["issues"]))
            print_headers["X-Print-Min-DPI"]=str(original_report["minimum_dpi"] or 0)
        _check_cancel()

        _set_progress(72, "Generazione mappa GPS…")
        map_image = None
        if req.locations:
            map_image = generate_map_image(req.locations, 800, 400, map_style=profile.get("map_style"))

        # Per-divider maps: each divider page can carry its own album's GPS locations
        divider_maps: dict[int, bytes] = {}
        _map_style = profile.get("map_style") or {}
        for _pidx, _page in enumerate(req.pages):
            if not _page.get("_album_divider"):
                continue
            _locs = _page.get("_album_info", {}).get("locations", [])
            if not _locs:
                continue
            try:
                _img = generate_map_image(_locs, 800, 500, map_style=_map_style)
                if _img:
                    divider_maps[_pidx] = _img
            except Exception as _e:
                logger.warning(f"Divider map gen failed page {_pidx}: {_e}")

        album_info = {
            "albumName":   req.album_name.strip()[:120] or album.get("albumName", ""),
            "description": album.get("description", ""),
            "assets":      album.get("assets", []),
            "dateRange":   req.date_range,
            "countLabel":  req.count_label,
        }
        # A header may only hold plain characters; the browser names the file itself.
        album_slug = re.sub(r"[^A-Za-z0-9._-]+", "_", album_info["albumName"]).strip("_") or "photobook"

        if req.format == "svg":
            _set_progress(75, "Composizione SVG…")
            try:
                zip_bytes = generate_svg_zip(
                    album=album_info, pages=req.pages, profile=profile,
                    photo_cache=photo_cache, pan_offsets=req.photo_transforms,
                    map_image=map_image,
                )
            except Exception as e:
                logger.exception("SVG export failed")
                _export_progress.update({"pct": 0, "done": True, "error": str(e)})
                raise HTTPException(500, f"SVG error: {e}")
            _export_progress.update({"pct": 100, "step": "Completato", "done": True, "error": ""})
            return Response(
                zip_bytes, media_type="application/zip",
                headers={"Content-Disposition": f'attachment; filename="{album_slug}_svg.zip"'}
            )

        # PDF — run in thread executor so async loop stays responsive
        # Progress callback: called from worker thread, so use thread-safe update
        n_pages = len(req.pages)
        pdf_timeout = max(config_loader.cfg('performance', 'pdf_min_timeout_sec'), n_pages * config_loader.cfg('performance', 'pdf_timeout_per_page_sec'))   # at least 8s per page, min 5min

        def _pdf_progress(page_idx: int, total_pages: int):
            pct = 75 + int(page_idx / max(total_pages, 1) * 22)  # 75% → 97%
            _set_progress(pct, f"Composizione PDF pagina {page_idx}/{total_pages}…")

        _set_progress(75, f"Composizione PDF ({n_pages} pagine)…")
        # Collect per-slot map images from disk cache
        map_cache: dict[str, bytes] = {}
        for _p in req.pages:
            for _it in _p.get("items", []):
                _item = _it.get("item")
                if _item and _item.get("type") == "map":
                    _mk = _item.get("map_key")
                    if _mk:
                        _cp = CACHE_DIR / f"{_mk}.png"
                        try:
                            if _cp.exists():
                                map_cache[_mk] = _cp.read_bytes()
                        except Exception:
                            pass

        try:
            import gc
            pdf_bytes = await asyncio.wait_for(
                asyncio.get_event_loop().run_in_executor(
                    None,
                    lambda: generate_pdf(
                        album=album_info, pages=req.pages, profile=profile,
                        photo_cache=photo_cache, map_image=map_image,
                        divider_maps=divider_maps,
                        on_page_progress=_pdf_progress,
                        pan_offsets=req.photo_transforms,
                        map_cache=map_cache,
                        strict_images=req.quality=="original",
                    )
                ),
                timeout=pdf_timeout,
            )
            # Free photo cache memory immediately after PDF is built
            photo_cache.clear()
            gc.collect()
        except asyncio.TimeoutError:
            logger.error(f"PDF timeout after {pdf_timeout}s for {n_pages} pages")
            _export_progress.update({"pct": 0, "done": True,
                "error": f"Timeout ({pdf_timeout}s) — album troppo grande, prova con meno foto o qualità 'Anteprima'"})
            raise HTTPException(500, "PDF generation timed out")
        except ValueError as e:
            _export_progress.update({"pct": 0, "done": True, "error": str(e)})
            raise HTTPException(400, str(e))
        except Exception as e:
            logger.exception("PDF generation failed")
            _export_progress.update({"pct": 0, "done": True, "error": str(e)})
            raise HTTPException(500, f"PDF error: {e}")

        _export_progress.update({"pct": 100, "step": "Completato", "done": True, "error": ""})

        # export_cover_separate: pdf_bytes is a (body_bytes, cover_bytes) tuple
        if isinstance(pdf_bytes, tuple):
            body_pdf, cover_pdf = pdf_bytes
            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
                if package:
                    import hashlib
                    trim_w, trim_h = original_report["trim_mm"]
                    bleed = original_report["bleed_mm"]
                    spine = float(profile["cover"]["spine_width_mm"])
                    page_count = n_pages + int(bool(profile.get("duplex")) and n_pages % 2 == 1)
                    zf.writestr("interior.pdf", body_pdf)
                    zf.writestr("cover.pdf", cover_pdf)
                    zf.writestr("print-manifest.json", json.dumps({
                        "page_count": page_count, "trim_mm": [trim_w, trim_h],
                        "bleed_mm": bleed, "spine_mm": spine,
                        "outer_cover_mm": [2*trim_w + spine + 2*bleed, trim_h + 2*bleed],
                        "sha256": {name: hashlib.sha256(data).hexdigest() for name,data in
                                   (("interior.pdf",body_pdf),("cover.pdf",cover_pdf))},
                        "preflight": original_report,
                        "note": "Verify dimensions, bleed, page count and binding against printer template. Inside covers omitted."
                    }, indent=2))
                else:
                    zf.writestr(f"{album_slug}_album.pdf", body_pdf)
                    zf.writestr(f"{album_slug}_copertina.pdf", cover_pdf)
            buf.seek(0)
            return Response(
                buf.read(), media_type="application/zip",
                headers={"Content-Disposition": f'attachment; filename="{album_slug}_export.zip"',**print_headers}
            )

        return Response(
            pdf_bytes, media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="{album_slug}.pdf"',**print_headers}
        )

    except HTTPException:
        raise
    except Exception as e:
        _export_progress.update({"pct": 0, "done": True, "error": str(e)})
        raise

@app.get("/api/page-sizes")
async def page_sizes():
    return [{"key": k, "w": v[0], "h": v[1]} for k, v in PAGE_SIZES_MM.items()]

# ─── PRESETS ──────────────────────────────────────────────────────────────────

def _preset_path(kind: str) -> Path:
    return PRESETS_DIR / f"{kind}_presets.json"

@app.get("/api/presets/{kind}")
async def get_presets(kind: str):
    path = _preset_path(kind)
    return json.loads(path.read_text()) if path.exists() else []

@app.post("/api/presets/{kind}")
async def save_preset(kind: str, body: dict):
    name = (body.get("name") or "").strip()
    if not name:
        raise HTTPException(400, "Name required")
    path = _preset_path(kind)
    presets = json.loads(path.read_text()) if path.exists() else []
    presets = [p for p in presets if p.get("name") != name]
    presets.insert(0, {"name": name, "style": body.get("style"), "ts": body.get("ts", int(time.time() * 1000))})
    path.write_text(json.dumps(presets[:20]))
    return presets[:20]

@app.delete("/api/presets/{kind}/{name}")
async def delete_preset(kind: str, name: str):
    from urllib.parse import unquote
    path = _preset_path(kind)
    if not path.exists():
        return []
    presets = json.loads(path.read_text())
    presets = [p for p in presets if p.get("name") != unquote(name)]
    path.write_text(json.dumps(presets))
    return presets

# ─── HEALTHCHECK ─────────────────────────────────────────────────────────────

def _read_version() -> str:
    try:
        pkg = Path(__file__).parent / 'package.json'
        return json.loads(pkg.read_text()).get('version', 'unknown')
    except Exception:
        return 'unknown'

_APP_VERSION = _read_version()

@app.get("/api/health")
async def health():
    return {"status": "ok", "version": _APP_VERSION, "demo": _DEMO_MODE}

@app.get("/api/deep-config")
async def get_deep_config():
    return {
        "current": config_loader.get_all(),
        "defaults": config_loader.get_defaults(),
        "schema": config_loader.SCHEMA,
    }

@app.post("/api/deep-config")
async def save_deep_config(request: Request):
    data = await request.json()
    config_loader.save_user(data)
    return {"ok": True}

# ─── PROJECTS (save / load / list / delete) ──────────────────────────────────

from datetime import datetime

class ProjectSave(BaseModel):
    name: str
    album: dict
    profile: dict
    pages: list[dict]
    locations: list[dict] = []
    photo_transforms: dict = {}   # pan/zoom state keyed by "pageIdx_slotIdx"
    current_page: int = 0

@app.get("/api/projects")
async def list_projects():
    projects = []
    for f in sorted(PROJECTS_DIR.glob("*.json"), key=lambda p: -p.stat().st_mtime):
        try:
            data = json.loads(f.read_text())
            projects.append({
                "id": f.stem,
                "name": data.get("name", "Senza nome"),
                "album_name": data.get("album", {}).get("albumName", ""),
                "saved_at": data.get("saved_at", ""),
                "page_count": len(data.get("pages", [])),
                "profile_name": data.get("profile", {}).get("name", ""),
                "cover_asset_id": next((slot["item"].get("asset_id")
                    for page in data.get("pages", []) for slot in page.get("items") or []
                    if (slot.get("item") or {}).get("type") == "photo"), None),
            })
        except Exception:
            pass
    return projects

@app.post("/api/projects")
async def save_project(project: ProjectSave):
    pid = str(uuid.uuid4())
    data = project.dict()
    data["saved_at"] = datetime.now().isoformat(timespec="seconds")
    (PROJECTS_DIR / f"{pid}.json").write_text(json.dumps(data, indent=2))
    return {"id": pid, "saved_at": data["saved_at"]}

@app.get("/api/projects/{pid}")
async def load_project(pid: str):
    path = PROJECTS_DIR / f"{pid}.json"
    if not path.exists():
        raise HTTPException(404, "Project not found")
    data = json.loads(path.read_text())
    data["id"] = pid
    return data

@app.put("/api/projects/{pid}")
async def update_project(pid: str, project: ProjectSave):
    path = PROJECTS_DIR / f"{pid}.json"
    if not path.exists():
        raise HTTPException(404, "Project not found")
    data = project.dict()
    # preserve original saved_at, add updated_at
    existing = json.loads(path.read_text())
    data["saved_at"] = existing.get("saved_at", datetime.now().isoformat(timespec="seconds"))
    data["updated_at"] = datetime.now().isoformat(timespec="seconds")
    path.write_text(json.dumps(data, indent=2))
    return {"id": pid, "updated_at": data["updated_at"]}

@app.delete("/api/projects/{pid}")
async def delete_project(pid: str):
    path = PROJECTS_DIR / f"{pid}.json"
    if path.exists():
        path.unlink()
    return {"ok": True}

# ─── OPTIONAL AI ────────────────────────────────────────────────────────

@app.get("/api/ai/status")
async def ai_status():
    """Which tools are on: words only, photo details, photo previews. Never the key or the model."""
    found = provider()
    return {"provider": found.name if found else None, "configured": found is not None,
            "photos_configured": photo_provider() is not None, "vision_configured": vision_provider() is not None}

def ai_error(error):
    # Only our own fixed word: the provider's message may quote part of the key.
    logger.warning("AI request failed: %s", error.reason)
    return HTTPException(502, {"reason": error.reason})

@app.post("/api/ai/photo-plan")
async def ai_photo_plan(req: PhotoPlanRequest, _rl: None = Depends(rl_generate)):
    if not photo_provider():
        raise HTTPException(503, {"reason": "setup"})
    try:
        album = await ic.get_album_detail(req.album_id)
        return await plan_photos(req, album.get("assets", []))
    except AIError as error:
        raise ai_error(error)
    except ValueError:
        raise HTTPException(422, "No eligible photos or model returned an invalid selection")
    except Exception:
        logger.exception("AI photo planning failed")
        raise HTTPException(502, "AI planner unavailable.")

@app.post("/api/ai/design")
async def ai_design(req: DesignRequest, _rl: None = Depends(rl_generate)):
    if not provider():
        raise HTTPException(503, {"reason": "setup"})
    try:
        return await plan_design(req)
    except AIError as error:
        raise ai_error(error)
    except ValueError:
        raise HTTPException(422, "Model returned an invalid design. Try another prompt.")
    except Exception:
        logger.exception("AI design failed")
        raise HTTPException(502, "AI designer unavailable.")

_vision_jobs = VisionJobs()

@app.post("/api/ai/visual-plan")
async def start_visual_plan(req: VisualPlanRequest, _rl: None = Depends(rl_generate)):
    if not vision_provider():
        raise HTTPException(503, {"reason": "setup"})
    async def load_assets(album_id):
        album = await ic.get_album_detail(album_id)
        return album.get("assets", [])
    async def fetch_photo(asset_id):
        return await ic.get_asset_thumbnail(asset_id, "preview")
    try:
        return {"job_id": _vision_jobs.start(req, load_assets, fetch_photo)}
    except RuntimeError:
        raise HTTPException(409, "Another visual planning job is running")

@app.get("/api/ai/visual-plan/{job_id}")
async def visual_plan_status(job_id: str):
    job = _vision_jobs.get(job_id)
    if job is None:
        raise HTTPException(404, "Visual planning job expired or not found")
    return job

@app.delete("/api/ai/visual-plan/{job_id}")
async def cancel_visual_plan(job_id: str):
    if not _vision_jobs.cancel(job_id):
        raise HTTPException(404, "Visual planning job not found")
    return {"cancelled": True}

# ─── CALENDAR STUDIO ──────────────────────────────────────────────────────────

@app.get("/api/calendars")
async def list_calendars():
    result = []
    for path in sorted(CALENDARS_DIR.glob("*.json"), key=lambda p: -p.stat().st_mtime):
        try:
            draft = StudioProject.model_validate_json(path.read_text())
            result.append({"id": path.stem, "kind": draft.kind, "name": draft.name, "year": draft.year,
                           "cover_asset_id": draft.cover_photo()})
        except (ValueError, OSError):
            continue
    return result

@app.post("/api/calendars")
async def create_calendar(draft: StudioProject):
    pid = uuid.uuid4()
    (CALENDARS_DIR / f"{pid}.json").write_text(draft.model_dump_json())
    return {"id": str(pid)}

@app.get("/api/calendars/{pid}")
async def load_calendar(pid: uuid.UUID):
    path = CALENDARS_DIR / f"{pid}.json"
    if not path.is_file():
        raise HTTPException(404, "Project not found")
    return StudioProject.model_validate_json(path.read_text())

@app.put("/api/calendars/{pid}")
async def update_calendar(pid: uuid.UUID, draft: StudioProject):
    path = CALENDARS_DIR / f"{pid}.json"
    if not path.is_file():
        raise HTTPException(404, "Project not found")
    temp = CALENDARS_DIR / f"{pid}.{uuid.uuid4()}.tmp"
    temp.write_text(draft.model_dump_json())
    temp.replace(path)
    return {"id": str(pid)}

@app.delete("/api/calendars/{pid}")
async def delete_calendar(pid: uuid.UUID):
    path = CALENDARS_DIR / f"{pid}.json"
    if not path.is_file():
        raise HTTPException(404, "Project not found")
    path.unlink()
    return {"ok": True}

@app.get("/api/print-fonts/{name}.ttf")
async def print_font(name: str):
    path = FONT_DIR / f"{name}.ttf"
    if not re.fullmatch(r"[a-z]+", name) or not path.is_file():
        raise HTTPException(404, "Font not found")
    return FileResponse(str(path), media_type="font/ttf", headers={"Cache-Control": "private, max-age=604800"})

# ─── PEOPLE ───────────────────────────────────────────────────────────────────

PersonID = Annotated[str, Field(pattern=people_store.ID.pattern)]
Day = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$")]

def _valid_day(value):
    try:
        return str(date.fromisoformat(value)) if value else None
    except ValueError:
        raise HTTPException(422, "Invalid date")

@app.get("/api/people")
async def list_people():
    """Named people with their birthdays. An empty list is normal; reason says when access is missing."""
    try:
        return {"people": people_store.tidy_people(await ic.get_people()), "groups": people_store.recent_groups(), "reason": ""}
    except Exception as e:
        denied = getattr(getattr(e, "response", None), "status_code", 0) in (401, 403)
        logger.warning("Could not read people: %s", type(e).__name__)
        return {"people": [], "groups": [], "reason": "permission" if denied else "unavailable"}

@app.get("/api/people/{person_id}/thumb")
async def person_thumb(person_id: str):
    if not people_store.ID.match(person_id):
        raise HTTPException(404, "Person not found")
    try:
        return Response(await ic.get_person_thumbnail(person_id), media_type="image/jpeg", headers={"Cache-Control": "private, max-age=3600"})
    except Exception:
        raise HTTPException(404, "Person not found")

class PeopleAlbumRequest(BaseModel):
    people: list[PersonID] = Field(min_length=1, max_length=12)
    together_with: list[PersonID] = Field(default_factory=list, max_length=12)
    name: str = Field(min_length=1, max_length=200)
    first: Day | None = None
    last: Day | None = None

@app.post("/api/people-album")
async def people_album(req: PeopleAlbumRequest, _rl: None = Depends(rl_browse)):
    """The photos of some people, from a period, as an album the rest of the app can read.

    With together_with, every photo shows at least one person from each side.
    """
    first, last = _valid_day(req.first), _valid_day(req.last)
    after, before = people_store.search_window(first, last)
    people = list(dict.fromkeys(req.people))
    others = [p for p in dict.fromkeys(req.together_with) if p not in people]
    # Shared photos can be far back, so look further before comparing.
    limit, gate = 20000 if others else 5000, asyncio.Semaphore(6)

    async def photos_of(person):
        async with gate:
            return await ic.find_assets(person_id=person, after=after, before=before, limit=limit)

    try:
        found = await asyncio.gather(*[photos_of(p) for p in people + others])
    except Exception as e:
        logger.exception("Could not search photos of people")
        raise HTTPException(502, "Could not read the photos") from e
    never = people_store.never_used()
    found = [people_store.usable(rows, first, last, never) for rows in found]
    if others:
        found = people_store.together(found[:len(people)], found[len(people):])
    assets = people_store.gather(found, shortlist)
    if not assets:
        raise HTTPException(422, "No photos of these people")
    if others:
        people_store.remember_group(people, others)
    return people_store.save_album(req.name.strip() or "People", people + others, assets)

class BirthdayPhotosRequest(BaseModel):
    people: list[PersonID] = Field(min_length=1, max_length=60)

@app.post("/api/birthday-photos")
async def birthday_photos(req: BirthdayPhotosRequest, _rl: None = Depends(rl_browse)):
    """One good close-up for each person. People without one are left out."""
    never, gate = people_store.never_used(), asyncio.Semaphore(3)

    async def best(person):
        async with gate:
            try:
                recent = people_store.usable(await ic.find_assets(person_id=person, limit=200), never=never)
                recent = [a for a in recent if a.get("isFavorite")][:6] + [a for a in recent if not a.get("isFavorite")]
                assets = await ic.enrich_assets(recent[:16], fields=["people", "faces"])
                thumbs = await ic.fetch_assets_bulk([a["id"] for a in assets], hires=False, max_concurrent=8)
                rows = (await asyncio.to_thread(rank, assets, thumbs, _get_all_faces))["photos"]
            except Exception as e:
                logger.warning("No birthday photo: %s", type(e).__name__)
                return person, None
            by_id = {a["id"]: a for a in assets}
            options = [o for o in (people_store.portrait(by_id[r["id"]], r, _get_all_faces, person) for r in rows) if o]
            top = max(options, key=lambda o: o["_rank"], default=None)
            return person, {k: v for k, v in top.items() if k != "_rank"} if top else None

    return {person: photo for person, photo in await asyncio.gather(*[best(p) for p in dict.fromkeys(req.people)]) if photo}

class NearRequest(BaseModel):
    id: PersonID
    date: Day
    people: list[PersonID] = Field(default_factory=list, max_length=30)

@app.post("/api/photo-near")
async def photos_near(req: NearRequest, _rl: None = Depends(rl_browse)):
    """Other photos from the same day, near-copies included: often the same moment with a better smile."""
    day = _valid_day(req.date)
    after, before = people_store.search_window(day, day)
    try:
        found = people_store.usable(await ic.find_assets(after=after, before=before, limit=1000), day, day, people_store.never_used())
    except Exception as e:
        logger.warning("Could not search the same day: %s", type(e).__name__)
        return {"photos": []}
    found.sort(key=lambda a: a.get("localDateTime") or "")
    here = next((i for i, a in enumerate(found) if a["id"] == req.id), None)
    # The shots taken just before and after come first.
    near = sorted(range(len(found)), key=lambda i: abs(i - here) if here is not None else i)
    assets = shortlist([found[i] for i in near if found[i]["id"] != req.id][:18])
    if not assets:
        return {"photos": []}
    assets = await ic.enrich_assets(assets, fields=["people", "faces"])
    thumbs = await ic.fetch_assets_bulk([a["id"] for a in assets], hires=False, max_concurrent=8)
    faces = lambda a: _get_all_faces(people_store.only_people(a, req.people))
    return {"photos": (await asyncio.to_thread(rank, assets, thumbs, faces, True))["photos"]}

@app.get("/api/never-use")
async def list_never_use():
    return {"ids": people_store.never_used()}

class NeverUseRequest(BaseModel):
    id: PersonID
    never: bool

@app.post("/api/never-use")
async def change_never_use(req: NeverUseRequest):
    """Kept by this app only. The photo stays in the library exactly as it is."""
    people_store.set_never(req.id, req.never)
    return {"ok": True}

class PhotoPickRequest(BaseModel):
    album_ids: list[str] = Field(min_length=1, max_length=30)

@app.post("/api/photo-pick")
async def pick_photos(req: PhotoPickRequest, _rl: None = Depends(rl_generate)):
    """Best photos of the chosen albums, with their subject position and main colors."""
    try:
        albums = await asyncio.gather(*[ic.get_album_detail(a) for a in dict.fromkeys(req.album_ids)])
    except Exception as e:
        logger.exception("Photo pick could not read the albums")
        raise HTTPException(502, "Could not read the albums") from e
    people = {p for album in albums for p in album.get("people_ids", [])}
    assets = shortlist(people_store.without_never([a for album in albums for a in album.get("assets", [])]))
    if not assets:
        raise HTTPException(422, "No photos in these albums")
    assets = await ic.enrich_assets(assets, fields=["people", "faces"])
    for a in assets:
        a["_together"] = len(people & {p.get("id") for p in a.get("people") or []}) > 1
    thumbs = await ic.fetch_assets_bulk([a["id"] for a in assets], hires=False, max_concurrent=8)
    result = await asyncio.to_thread(rank, assets, thumbs, lambda a: _get_all_faces(people_store.only_people(a, people)))
    if not result["photos"]:
        raise HTTPException(502, "Could not load the photos")
    return result

@app.post("/api/ai/look")
async def ai_look(req: LookRequest, _rl: None = Depends(rl_generate)):
    if not provider():
        raise HTTPException(503, {"reason": "setup"})
    try:
        return await plan_look(req)
    except AIError as error:
        raise ai_error(error)
    except ValueError:
        raise HTTPException(422, "Model returned an invalid look. Try other words.")
    except Exception:
        logger.exception("AI look failed")
        raise HTTPException(502, "AI designer unavailable.")

@app.post("/api/scene-export")
async def export_scenes(req: SceneExport, _rl: None = Depends(rl_export)):
    """Print PDF of designed pages. Photos are read as originals, a page at a time."""
    pdf = ScenePDF(req.title)
    gate = asyncio.Semaphore(4)

    async def original(aid):
        async with gate:
            return aid, (await ic.get_asset_print_original(aid))[0]

    for number, page in enumerate(req.pages, start=1):
        try:
            ids = {n.id for n in page.nodes if n.t == "photo" and n.id}
            photos = dict(await asyncio.gather(*[original(aid) for aid in ids]))
            await asyncio.to_thread(pdf.add_page, page, photos)
        except Exception as e:
            logger.exception("Print page %s failed", number)
            raise HTTPException(422, {"page": number}) from e
    data = await asyncio.to_thread(pdf.finish)
    return Response(data, media_type="application/pdf", headers={
        "X-Low-Dpi": ",".join(f"{page}:{dpi}" for page, dpi in pdf.low_dpi.items())})

# ─── SERVE FRONTEND ──────────────────────────────────────────────────────────

# Search multiple locations: Docker path, local dev paths
_frontend_candidates = [
    Path("/app/frontend/dist"),          # Docker
    Path(__file__).parent / "frontend" / "dist",  # same dir
    Path(__file__).parent.parent / "frontend" / "dist",  # dev: backend/../frontend/dist
]
frontend_dist = next((p for p in _frontend_candidates if p.exists()), None)

# ─── DEBUG: Immich raw asset data ─────────────────────────────────────────────
# Defined BEFORE the SPA catch-all so FastAPI matches these routes first.

@app.get("/api/debug/asset/{asset_id}")
async def debug_asset(asset_id: str):
    """Returns raw Immich data for a single asset — for debugging face/checksum fields."""
    from album_generator import _display_dims, _get_all_faces
    try:
        async with __import__('httpx').AsyncClient(timeout=15) as client:
            r = await client.get(
                f"{ic.get_base_url()}/assets/{asset_id}",
                headers=ic.get_headers()
            )
            r.raise_for_status()
            data = r.json()

        exif = data.get("exifInfo") or {}
        phys_w = exif.get("exifImageWidth") or exif.get("imageWidth") or 0
        phys_h = exif.get("exifImageHeight") or exif.get("imageHeight") or 0
        orientation = exif.get("orientation")
        disp_w, disp_h = _display_dims(data)
        normalized_faces = _get_all_faces(data)

        raw_faces = []
        for person in (data.get("people") or []):
            for face in (person.get("faces") or []):
                raw_faces.append({
                    "person": person.get("name"),
                    "x1": face.get("boundingBoxX1"),
                    "y1": face.get("boundingBoxY1"),
                    "x2": face.get("boundingBoxX2"),
                    "y2": face.get("boundingBoxY2"),
                    "face_imageW": face.get("imageWidth"),
                    "face_imageH": face.get("imageHeight"),
                })
        if not raw_faces:
            for face in (data.get("faces") or []):
                raw_faces.append({
                    "person": None,
                    "x1": face.get("boundingBoxX1"),
                    "y1": face.get("boundingBoxY1"),
                    "x2": face.get("boundingBoxX2"),
                    "y2": face.get("boundingBoxY2"),
                    "face_imageW": face.get("imageWidth"),
                    "face_imageH": face.get("imageHeight"),
                })

        return {
            "id":               data.get("id"),
            "originalFileName": data.get("originalFileName"),
            "exif": {
                "physicalW":    phys_w,
                "physicalH":    phys_h,
                "orientation":  orientation,
                "displayW":     disp_w,
                "displayH":     disp_h,
            },
            "raw_faces":        raw_faces,
            "normalized_faces": normalized_faces,
        }
    except Exception as e:
        raise HTTPException(502, f"Immich error: {e}")

@app.get("/api/debug/album/{album_id}/sample")
async def debug_album_sample(album_id: str, n: int = 3):
    """Returns raw Immich data for the first N assets of an album — for debugging."""
    try:
        album = await ic.get_album_detail(album_id)
    except Exception as e:
        raise HTTPException(502, f"Immich error: {e}")

    assets = (album.get("assets") or [])[:n]
    results = []
    async with __import__('httpx').AsyncClient(timeout=30) as client:
        for a in assets:
            try:
                r = await client.get(
                    f"{ic.get_base_url()}/assets/{a['id']}",
                    headers=ic.get_headers()
                )
                data = r.json() if r.status_code == 200 else {}
                results.append({
                    "from_album": {k: a.get(k) for k in ["id","originalFileName","localDateTime","checksum","thumbhash","isFavorite","people","faces"]},
                    "from_asset_api": {
                        "id":       data.get("id"),
                        "people":   data.get("people"),
                        "faces":    data.get("faces"),
                    }
                })
            except Exception as e:
                results.append({"id": a.get("id"), "error": str(e)})
    return {"album_id": album_id, "n_total": len(album.get("assets",[])), "samples": results}

# ─── SPA / static files ───────────────────────────────────────────────────────

if frontend_dist:
    logger.info(f"Serving frontend from {frontend_dist}")
    _assets = frontend_dist / "assets"
    if _assets.exists():
        app.mount("/assets", StaticFiles(directory=str(_assets)), name="assets")
    _public = frontend_dist / "public"
    if _public.exists():
        app.mount("/public", StaticFiles(directory=str(_public)), name="public")

    from fastapi.responses import FileResponse

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa_fallback(full_path: str):
        candidate = frontend_dist / full_path
        if candidate.exists() and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(frontend_dist / "index.html"))
else:
    logger.warning("Frontend dist not found. Run 'npm run build' in frontend/")
    @app.get("/")
    async def root():
        return {"status": "API running", "message": "Frontend not built. Run: cd frontend && npm run build"}

