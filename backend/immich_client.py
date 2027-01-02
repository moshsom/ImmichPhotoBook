"""
immich_client.py — Async HTTP client for Immich.
Uses a shared httpx.AsyncClient with connection pooling for the duration of each
fetch session, instead of creating a new client per request.
"""
import time
import asyncio
import httpx
import json
import logging
import os

logger = logging.getLogger(__name__)

DEMO_MODE: bool = os.environ.get("DEMO_MODE", "").lower() in ("1", "true", "yes")

CONFIG_PATH = "/data/config.json"

def load_config():
    if os.path.exists(CONFIG_PATH):
        with open(CONFIG_PATH) as f:
            return json.load(f)
    return {"immich_url": "", "api_key": ""}

def get_headers():
    cfg = load_config()
    return {"x-api-key": cfg.get("api_key", ""), "Accept": "application/json"}

def get_base_url():
    cfg = load_config()
    url = cfg.get("immich_url", "").rstrip("/")
    return f"{url}/api"

def _make_client(read_timeout: float = 60.0) -> httpx.AsyncClient:
    """Create a reusable async client with connection pooling and sane timeouts."""
    return httpx.AsyncClient(
        timeout=httpx.Timeout(
            connect=10.0,
            read=read_timeout,
            write=10.0,
            pool=5.0,
        ),
        limits=httpx.Limits(
            max_connections=20,
            max_keepalive_connections=10,
            keepalive_expiry=30.0,
        ),
        follow_redirects=True,
    )

# ── Demo mode helpers ─────────────────────────────────────────────────────────

_demo_offline_until = 0.0

async def _demo_fetch_image(asset_id: str, hires: bool = False) -> bytes:
    global _demo_offline_until
    import demo_data as _dd
    import demo_pictures
    asset = _dd.ASSET_MAP.get(asset_id)
    if not asset:
        raise Exception(f"Demo asset not found: {asset_id}")
    picsum_id = asset["_picsum_id"]
    w, h = asset["_width"], asset["_height"]
    if not hires:
        scale = 320 / max(w, h)
        w, h = max(1, int(w * scale)), max(1, int(h * scale))
    url = f"https://picsum.photos/id/{picsum_id}/{w}/{h}"
    if time.monotonic() >= _demo_offline_until:
        try:
            async with _make_client(8.0) as client:
                r = await client.get(url)
                r.raise_for_status()
                return r.content
        except httpx.HTTPError as e:
            logger.warning("Sample photo site not reachable, using drawn pictures: %s", type(e).__name__)
            _demo_offline_until = time.monotonic() + 300
    return await asyncio.to_thread(demo_pictures.picture, asset, hires)


async def _demo_fetch_bulk(
    asset_ids: list[str],
    hires: bool = False,
    on_progress=None,
    max_concurrent: int = 4,
) -> dict[str, bytes]:
    results: dict[str, bytes] = {}
    total = len(asset_ids)
    done = 0
    sem = asyncio.Semaphore(max_concurrent)

    async def _one(aid: str):
        nonlocal done
        async with sem:
            try:
                data = await _demo_fetch_image(aid, hires)
                if data:
                    results[aid] = data
            except Exception as e:
                logger.warning(f"Demo: skip {aid}: {e}")
            done += 1
            if on_progress:
                on_progress(done, total)

    await asyncio.gather(*[_one(aid) for aid in asset_ids])
    return results


# ── Public API ────────────────────────────────────────────────────────────────

async def test_connection() -> bool:
    if DEMO_MODE:
        return True
    try:
        async with _make_client(10.0) as client:
            r = await client.get(f"{get_base_url()}/server/ping", headers=get_headers())
            return r.status_code == 200
    except Exception:
        return False

async def get_albums() -> list:
    if DEMO_MODE:
        import demo_data as _dd
        return _dd.DEMO_ALBUMS
    async with _make_client(30.0) as client:
        r = await client.get(f"{get_base_url()}/albums", headers=get_headers())
        r.raise_for_status()
        return r.json()

async def get_album_detail(album_id: str) -> dict:
    if DEMO_MODE:
        import demo_data as _dd
        detail = _dd.DEMO_ALBUM_DETAILS.get(album_id)
        if not detail:
            raise Exception(f"Demo album not found: {album_id}")
        return detail
    async with _make_client(60.0) as client:
        r = await client.get(
            f"{get_base_url()}/albums/{album_id}",
            headers=get_headers(),
            params={"withoutAssets": "false"},
        )
        r.raise_for_status()
        album = r.json()
    # Immich 3 and later describe an album without listing its photos.
    if not album.get("assets") and album.get("assetCount"):
        album["assets"] = await find_assets(album_id=album_id, limit=20000)
    return album


async def find_assets(person_id: str | None = None, album_id: str | None = None,
                      after: str | None = None, before: str | None = None, limit: int = 1000) -> list[dict]:
    """Photos of a person, in an album, or from a period (UTC). Newest first, read a page at a time."""
    if DEMO_MODE:
        import demo_data as _dd
        source = _dd.DEMO_ALBUM_DETAILS[album_id]["assets"] if album_id else _dd.ALL_ASSETS
        rows = [a for a in source if (not person_id or any(p["id"] == person_id for p in a["people"]))
                and (not after or a["fileCreatedAt"] >= after) and (not before or a["fileCreatedAt"] <= before)]
        return sorted(rows, key=lambda a: a["fileCreatedAt"], reverse=True)[:limit]
    query = {"type": "IMAGE", "withExif": True, "size": min(1000, limit)}
    if person_id:
        query["personIds"] = [person_id]
    if album_id:
        query["albumIds"] = [album_id]
    if after:
        query["takenAfter"] = after
    if before:
        query["takenBefore"] = before
    found, page = [], 1
    async with _make_client(60.0) as client:
        while len(found) < limit:
            r = await client.post(f"{get_base_url()}/search/metadata", headers=get_headers(), json={**query, "page": page})
            r.raise_for_status()
            result = r.json().get("assets") or {}
            items = result.get("items") or []
            found += items
            following = result.get("nextPage")
            if not items or not following or int(following) <= page:
                break
            page = int(following)
    return found[:limit]


async def get_people() -> list[dict]:
    if DEMO_MODE:
        import demo_data as _dd
        return _dd.DEMO_PEOPLE
    found, page = [], 1
    async with _make_client(30.0) as client:
        while page <= 20:
            r = await client.get(f"{get_base_url()}/people", headers=get_headers(),
                                 params={"page": page, "size": 500, "withHidden": "false"})
            r.raise_for_status()
            result = r.json()
            found += result.get("people") or []
            if not result.get("hasNextPage") or not result.get("people"):
                break
            page += 1
    return found


async def get_person_thumbnail(person_id: str) -> bytes:
    if DEMO_MODE:
        import io
        import demo_data as _dd
        from PIL import Image
        asset, face = _dd.DEMO_PORTRAITS[person_id]
        with Image.open(io.BytesIO(await _demo_fetch_image(asset["id"], hires=True))) as image:
            k = image.width / face["imageWidth"]
            box = [face[key] * k for key in ("boundingBoxX1", "boundingBoxY1", "boundingBoxX2", "boundingBoxY2")]
            half = .62 * max(box[2] - box[0], box[3] - box[1])
            x, y = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2
            half = min(half, x, y, image.width - x, image.height - y)
            out = io.BytesIO()
            image.convert("RGB").crop((int(x - half), int(y - half), int(x + half), int(y + half))).resize((250, 250)).save(out, "JPEG")
            return out.getvalue()
    async with _make_client(30.0) as client:
        r = await client.get(f"{get_base_url()}/people/{person_id}/thumbnail", headers={**get_headers(), "Accept": "image/jpeg"})
        r.raise_for_status()
        return r.content

async def get_asset_thumbnail(asset_id: str, size: str = "thumbnail") -> bytes:
    if DEMO_MODE:
        return await _demo_fetch_image(asset_id, hires=False)
    async with _make_client(30.0) as client:
        r = await client.get(
            f"{get_base_url()}/assets/{asset_id}/thumbnail",
            headers={**get_headers(), "Accept": "image/jpeg"},
            params={"size": size, "edited": "true"},
        )
        r.raise_for_status()
        return r.content

async def get_asset_original(
    asset_id: str,
    client: httpx.AsyncClient | None = None,
) -> tuple[bytes, str]:
    if DEMO_MODE:
        data = await _demo_fetch_image(asset_id, hires=True)
        return data, "image/jpeg"
    _client = client or _make_client(180.0)
    close_after = client is None

    async def _do(c: httpx.AsyncClient) -> tuple[bytes, str]:
        try:
            r = await c.get(
                f"{get_base_url()}/assets/{asset_id}/thumbnail",
                headers={**get_headers(), "Accept": "image/jpeg"},
                params={"size": "preview", "edited": "true"},
            )
            if r.status_code == 200 and len(r.content) > 1000:
                return r.content, "image/jpeg"
        except Exception as e:
            logger.debug(f"Preview fetch failed for {asset_id}: {e}")

        r = await c.get(
            f"{get_base_url()}/assets/{asset_id}/original",
            headers={**get_headers(), "Accept": "*/*"},
        )
        r.raise_for_status()
        return r.content, r.headers.get("content-type", "image/jpeg")

    if close_after:
        async with _make_client(180.0) as c:
            return await _do(c)
    return await _do(_client)

async def get_asset_print_original(asset_id: str) -> tuple[bytes, str]:
    """Fetch the actual original, without falling back to an edited preview."""
    if DEMO_MODE:
        return await _demo_fetch_image(asset_id, hires=True), "image/jpeg"
    async with _make_client(180.0) as client:
        r = await client.get(
            f"{get_base_url()}/assets/{asset_id}/original",
            headers={**get_headers(), "Accept": "*/*"},
        )
        r.raise_for_status()
        return r.content, r.headers.get("content-type", "application/octet-stream")

async def update_asset_description(asset_id: str, description: str) -> bool:
    if DEMO_MODE:
        return True
    try:
        async with _make_client(30.0) as client:
            r = await client.put(
                f"{get_base_url()}/assets/{asset_id}",
                headers={**get_headers(), "Content-Type": "application/json"},
                json={"description": description},
            )
            return r.status_code in (200, 204)
    except Exception:
        return False

async def get_asset_detail(asset_id: str) -> dict:
    if DEMO_MODE:
        import demo_data as _dd
        asset = _dd.ASSET_MAP.get(asset_id)
        if not asset:
            raise Exception(f"Demo asset not found: {asset_id}")
        return asset
    async with _make_client(15.0) as client:
        r = await client.get(
            f"{get_base_url()}/assets/{asset_id}",
            headers=get_headers(),
        )
        r.raise_for_status()
        return r.json()

async def fetch_assets_bulk(
    asset_ids: list[str],
    hires: bool = False,
    on_progress: "callable | None" = None,
    max_concurrent: int = 4,
) -> dict[str, bytes]:
    if DEMO_MODE:
        return await _demo_fetch_bulk(asset_ids, hires, on_progress, max_concurrent)
    results: dict[str, bytes] = {}
    total = len(asset_ids)
    done_count = 0
    sem = asyncio.Semaphore(max_concurrent if hires else 8)

    # Use a single long-lived client for ALL fetches → connection pooling
    read_timeout = 180.0 if hires else 30.0
    async with _make_client(read_timeout) as client:

        async def fetch_one(aid: str):
            nonlocal done_count
            async with sem:
                for attempt in range(3):  # up to 3 attempts
                    try:
                        if hires:
                            data, _ = await get_asset_original(aid, client=client)
                        else:
                            data = await get_asset_thumbnail(aid, "thumbnail")
                        if data:
                            results[aid] = data
                        break
                    except (httpx.TimeoutException, httpx.NetworkError) as e:
                        if attempt == 2:
                            # Last attempt: try thumbnail fallback
                            try:
                                data = await client.get(
                                    f"{get_base_url()}/assets/{aid}/thumbnail",
                                    headers={**get_headers(), "Accept": "image/jpeg"},
                                    params={"size": "thumbnail", "edited": "true"},
                                )
                                if data.status_code == 200:
                                    results[aid] = data.content
                                    logger.warning(f"Used thumbnail fallback for {aid}")
                            except Exception:
                                logger.warning(f"Skipping {aid} after 3 failures: {e}")
                        else:
                            wait = 2 ** attempt   # 1s, 2s backoff
                            logger.debug(f"Retry {attempt+1} for {aid} after {wait}s")
                            await asyncio.sleep(wait)
                    except Exception as e:
                        logger.warning(f"Could not fetch {aid}: {e}")
                        break
                done_count += 1
                if on_progress:
                    on_progress(done_count, total)

        await asyncio.gather(*[fetch_one(aid) for aid in asset_ids])

    logger.info(f"Bulk fetch complete: {len(results)}/{total} assets fetched")
    return results

async def enrich_assets(assets: list[dict], fields: list[str] = None) -> list[dict]:
    if DEMO_MODE:
        return assets
    if not assets:
        return assets

    # Use only fields that are exclusive to the individual asset API as early-exit indicators.
    # Fields like isFavorite are already present in album endpoint responses (always not-None),
    # so they cannot confirm that per-asset enrichment has been done.
    _ALBUM_ENDPOINT_FIELDS = frozenset({"isFavorite", "localDateTime", "fileCreatedAt", "originalFileName"})
    requested = fields or ["people", "checksum"]
    indicator_fields = [f for f in requested if f not in _ALBUM_ENDPOINT_FIELDS]
    check_fields = indicator_fields if indicator_fields else requested
    first = assets[0]
    if all(first.get(f) is not None for f in check_fields):
        return assets

    BATCH = 20
    enriched = list(assets)

    async with _make_client(15.0) as client:
        async def fetch_one(idx: int, asset: dict):
            try:
                r = await client.get(
                    f"{get_base_url()}/assets/{asset['id']}",
                    headers=get_headers(),
                )
                r.raise_for_status()
                detail = r.json()
                for field in ["people", "faces", "checksum", "thumbhash", "isFavorite",
                              "localDateTime", "fileCreatedAt", "exifInfo"]:
                    if detail.get(field) is not None:
                        enriched[idx] = {**enriched[idx], field: detail[field]}
                # Immich 3 and later list the people in a photo but give their positions separately.
                people = detail.get("people") or []
                if "faces" in requested and people and not detail.get("faces") and not any(p.get("faces") for p in people):
                    r = await client.get(f"{get_base_url()}/faces", headers=get_headers(), params={"id": asset["id"]})
                    if r.status_code == 200:
                        enriched[idx] = {**enriched[idx], "faces": r.json()}
            except Exception:
                pass

        for start in range(0, len(assets), BATCH):
            batch = assets[start:start + BATCH]
            await asyncio.gather(*[fetch_one(start + i, a) for i, a in enumerate(batch)])

    return enriched

