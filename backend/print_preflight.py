"""Print geometry and resolution checks shared by preflight and original export."""
import io
import math
from PIL import Image, ImageOps

PT_PER_MM=72/25.4
COVER_FACES=("front","inside_front","inside_back","back")
MAX_ORIGINAL_CACHE_BYTES=512*1024*1024
MAX_SINGLE_ORIGINAL_BYTES=64*1024*1024

def element_photos(style,default_id=None):
    for el in (style or {}).get("elements",[]) or []:
        if el.get("type")=="photo" and el.get("enabled",True):
            aid=el.get("photo_id") or default_id
            if aid:
                yield aid,el

def asset_ids_for_print(pages,profile):
    ids=set()
    for page in pages:
        for entry in page.get("items",[]):
            item=entry.get("item") or {}
            if item.get("type")=="photo" and item.get("asset_id"):
                ids.add(item["asset_id"])
        if page.get("_album_divider"):
            default=(page.get("_album_info") or {}).get("best_photo_id")
            if default:ids.add(default)
            ids.update(aid for aid,_ in element_photos(page.get("_divider_style"),default))
    cover=profile.get("cover") or {}
    for face in COVER_FACES:
        ids.update(aid for aid,_ in element_photos(cover.get(face)))
    return ids

def _number(value,default):
    try:
        result=float(value)
        return result if math.isfinite(result) else default
    except (TypeError,ValueError):
        return default

def print_placements(pages,profile,transforms,trim_w_pt,trim_h_pt):
    placements=[]
    issues=[]
    margin=_number(profile.get("margin_mm"),5)
    ml=_number(profile.get("margin_left") or margin,margin)*PT_PER_MM
    mr=_number(profile.get("margin_right") or margin,margin)*PT_PER_MM
    mt=_number(profile.get("margin_top") or margin,margin)*PT_PER_MM
    mb=_number(profile.get("margin_bottom") or margin,margin)*PT_PER_MM
    gap=_number(profile.get("gap_mm"),3)*PT_PER_MM
    uw,uh=trim_w_pt-ml-mr,trim_h_pt-mt-mb
    if min(ml,mr,mt,mb,gap)<0 or uw<=0 or uh<=0:
        issues.append({"location":"Book","code":"invalid_margins"})
    if not profile.get("bleed"):
        issues.append({"location":"Book","code":"no_bleed"})
    if profile.get("duplex") and len(pages)%2:
        issues.append({"location":"Book","code":"odd_page_count"})
    for pi,page in enumerate(pages):
        if page.get("_album_separator") or page.get("_album_cover"):continue
        loc=f"Page {pi+1}"
        if page.get("_album_divider"):
            default=(page.get("_album_info") or {}).get("best_photo_id")
            for aid,el in element_photos(page.get("_divider_style"),default):
                placements.append((aid,loc,trim_w_pt*_number(el.get("w"),40)/100,
                                  trim_h_pt*_number(el.get("h"),30)/100,_number(el.get("photo_zoom") or 1,1)))
            continue
        for si,entry in enumerate(page.get("items",[])):
            slot=entry.get("slot") or {}
            item=entry.get("item") or {}
            x,y,w,h=[_number(slot.get(k),default) for k,default in (("x",0),("y",0),("w",100),("h",100))]
            label=f"{loc}, frame {si+1}"
            sw=w/100*uw-(0 if x<.5 else gap/2)-(0 if x+w>99.5 else gap/2)
            sh=h/100*uh-(0 if y<.5 else gap/2)-(0 if y+h>99.5 else gap/2)
            if x<0 or y<0 or x+w>100.0001 or y+h>100.0001 or sw<=0 or sh<=0:
                issues.append({"location":label,"code":"invalid_frame"})
                continue
            if not item:
                issues.append({"location":label,"code":"empty_frame"})
            elif item.get("type")=="photo":
                transform=transforms.get(f"{pi}_{si}") or {}
                zoom=_number(transform.get("zoom",1),1)
                placements.append((item.get("asset_id"),label,sw,sh,zoom))
                if zoom<1:
                    issues.append({"location":label,"code":"letterbox"})
            elif item.get("type")=="map":
                issues.append({"location":label,"code":"map_resolution_unchecked"})
    cover=profile.get("cover") or {}
    for face in COVER_FACES:
        for aid,el in element_photos(cover.get(face)):
            placements.append((aid,"Cover: "+face,trim_w_pt*_number(el.get("w"),40)/100,
                trim_h_pt*_number(el.get("h"),30)/100,_number(el.get("photo_zoom") or 1,1)))
    return placements,issues

def effective_dpi(width,height,w_pt,h_pt,zoom=1):
    if min(width,height,w_pt,h_pt,zoom)<=0:return None
    return int(min(width*72/w_pt,height*72/h_pt)/zoom)

def source_dimensions(raw):
    with Image.open(io.BytesIO(raw)) as img:
        oriented=ImageOps.exif_transpose(img)
        return oriented.size

def metadata_dimensions(asset):
    exif=asset.get("exifInfo") or {}
    w,h=exif.get("exifImageWidth"),exif.get("exifImageHeight")
    if not isinstance(w,(int,float)) or not isinstance(h,(int,float)) or min(w,h)<=0:return None
    if str(exif.get("orientation","")) in ("5","6","7","8"):
        w,h=h,w
    return int(w),int(h)

def resolution_report(placements,dimensions,target_dpi,issues=None):
    report=list(issues or [])
    measured=[]
    for aid,loc,w,h,zoom in placements:
        dims=dimensions.get(aid)
        dpi=effective_dpi(*dims,w,h,zoom) if dims else None
        if dpi is None:
            report.append({"location":loc,"code":"unknown_resolution"})
        else:
            measured.append(dpi)
            if dpi<target_dpi:
                report.append({"location":loc,"code":"low_dpi","dpi":dpi})
    return {"placements":len(placements),"checked":len(measured),"minimum_dpi":min(measured) if measured else None,
        "target_dpi":target_dpi,"issues":report}
