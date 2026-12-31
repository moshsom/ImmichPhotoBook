"""Draws pages prepared by the browser (frontend/src/studio/scene.js) as a print PDF.

A page is a flat list of rectangles, vector paths, photos and single text lines, measured
in points from the top left. The same list is drawn on screen, so this file must not make
layout decisions of its own."""
import io
import re
from pathlib import Path
from typing import Annotated, Literal, Union

from PIL import Image, ImageOps
from pydantic import BaseModel, Field
from reportlab.lib.colors import Color, HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

from studio_project import AssetID, FontKey, Hex

try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:
    pass

FONT_DIR = Path(__file__).parent / "print_fonts"
PRINT_DPI = 300
Num = Annotated[float, Field(ge=-20000, le=20000, allow_inf_nan=False)]
Size = Annotated[float, Field(gt=0, le=20000, allow_inf_nan=False)]
Opacity = Annotated[float, Field(ge=0, le=1)]
Rotation = Annotated[list[Num], Field(min_length=3, max_length=3)]


class RectNode(BaseModel):
    t: Literal["rect"]
    x: Num
    y: Num
    w: Size
    h: Size
    r: Num = 0
    fill: Hex
    stroke: Hex | None = None
    sw: Num = 1
    opacity: Opacity = 1
    rot: Rotation | None = None


class PathNode(BaseModel):
    t: Literal["path"]
    d: str = Field(max_length=20000, pattern=r"^[MLCZ0-9 .eE+-]+$")
    x: Num
    y: Num
    s: Size
    deg: Num = 0
    flip: bool = False
    fill: Hex | None = None
    stroke: Hex | None = None
    sw: Num = 1
    opacity: Opacity = 1


class TextNode(BaseModel):
    t: Literal["text"]
    x: Num
    y: Num
    size: Size
    font: FontKey
    fill: Hex
    text: str = Field(max_length=500)
    spacing: Num = 0
    opacity: Opacity = 1
    rot: Rotation | None = None


class PhotoNode(BaseModel):
    t: Literal["photo"]
    id: AssetID | None = None
    x: Num
    y: Num
    w: Size
    h: Size
    r: Num = 0
    shape: Literal["rect", "arch"] = "rect"
    fx: Opacity = 0.5
    fy: Opacity = 0.42
    zoom: float = Field(default=1, ge=1, le=5)
    rot: Rotation | None = None


Node = Annotated[Union[RectNode, PathNode, TextNode, PhotoNode], Field(discriminator="t")]


class Scene(BaseModel):
    w: float = Field(ge=72, le=3000)
    h: float = Field(ge=72, le=3000)
    nodes: list[Node] = Field(max_length=6000)


class SceneExport(BaseModel):
    title: str = Field(default="PhotoBook Studio", max_length=100)
    pages: list[Scene] = Field(min_length=1, max_length=40)


def ink(value, opacity=1):
    # ReportLab takes the opacity from the color; a separate setFillAlpha would be reset by it.
    color = HexColor(value)
    return Color(color.red, color.green, color.blue, alpha=opacity)


def register_fonts():
    for path in FONT_DIR.glob("*.ttf"):
        if f"pb-{path.stem}" not in pdfmetrics.getRegisteredFontNames():
            pdfmetrics.registerFont(TTFont(f"pb-{path.stem}", str(path)))


PRINT_FONTS = {path.stem for path in FONT_DIR.glob("*.ttf")}
EMOJI = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\u200D\uFE0F]")


def printable(text):
    """The print fonts have no emoji. Leave them out instead of printing empty boxes."""
    return re.sub(" {2,}", " ", EMOJI.sub("", text)).strip()


def draw_path(c, d, fill, stroke, width, opacity=1):
    path = c.beginPath()
    for command, body in re.findall(r"([MLCZ])([^MLCZ]*)", d):
        v = [float(x) for x in body.split()]
        if command == "Z":
            path.close()
        elif command == "M" and len(v) == 2:
            path.moveTo(*v)
        elif command == "L" and len(v) == 2:
            path.lineTo(*v)
        elif command == "C" and v and len(v) % 6 == 0:
            for i in range(0, len(v), 6):
                path.curveTo(*v[i:i + 6])
        else:
            raise ValueError("Unsupported path data")
    if fill:
        c.setFillColor(ink(fill, opacity))
    if stroke:
        c.setStrokeColor(ink(stroke, opacity))
        c.setLineWidth(width)
        c.setLineCap(1)
        c.setLineJoin(1)
    c.drawPath(path, stroke=bool(stroke), fill=bool(fill), fillMode=1)


def crop_photo(raw, w, h, fx=0.5, fy=0.42, zoom=1.0):
    """Cut the visible part out of the original. Same rule as placePhoto in SceneView.jsx."""
    with Image.open(io.BytesIO(raw)) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
    scale = max(w / image.width, h / image.height) * zoom
    # Rounding must not push the crop a hair outside the photo.
    cw, ch = min(w / scale, image.width), min(h / scale, image.height)
    left = min(max(fx * image.width - cw / 2, 0), image.width - cw)
    top = min(max(fy * image.height - ch / 2, 0), image.height - ch)
    dpi = 72 / scale
    target = min(PRINT_DPI, dpi)
    out = image.resize((max(1, round(w * target / 72)), max(1, round(h * target / 72))),
                       Image.Resampling.LANCZOS, box=(left, top, min(left + cw, image.width), min(top + ch, image.height)), reducing_gap=3)
    encoded = io.BytesIO()
    out.save(encoded, format="JPEG", quality=93, subsampling=0)
    encoded.seek(0)
    return encoded, round(dpi)


class ScenePDF:
    """Pages are drawn with the y axis pointing down, like the browser does."""

    def __init__(self, title):
        register_fonts()
        self.buffer = io.BytesIO()
        self.c = canvas.Canvas(self.buffer, pageCompression=1)
        self.c.setTitle(title)
        self.c.setCreator("PhotoBook Studio")
        self.low_dpi = {}
        self.number = 0

    def add_page(self, scene, photos):
        c = self.c
        self.number += 1
        c.setPageSize((scene.w, scene.h))
        c.saveState()
        c.translate(0, scene.h)
        c.scale(1, -1)
        for node in scene.nodes:
            c.saveState()
            if getattr(node, "rot", None):
                deg, cx, cy = node.rot
                c.translate(cx, cy)
                c.rotate(deg)
                c.translate(-cx, -cy)
            getattr(self, "_" + node.t)(node, photos)
            c.restoreState()
        c.restoreState()
        c.showPage()

    def _rect(self, n, _):
        c = self.c
        c.setFillColor(ink(n.fill, n.opacity))
        if n.stroke:
            c.setStrokeColor(ink(n.stroke, n.opacity))
            c.setLineWidth(n.sw)
        radius = min(n.r, n.w / 2, n.h / 2)
        if radius > 0:
            c.roundRect(n.x, n.y, n.w, n.h, radius, stroke=bool(n.stroke), fill=1)
        else:
            c.rect(n.x, n.y, n.w, n.h, stroke=bool(n.stroke), fill=1)

    def _path(self, n, _):
        c = self.c
        c.translate(n.x, n.y)
        c.scale(-n.s if n.flip else n.s, n.s)
        c.rotate(n.deg)
        draw_path(c, n.d, n.fill, n.stroke, n.sw, n.opacity)

    def _text(self, n, _):
        c = self.c
        font = f"pb-{n.font}"
        known = pdfmetrics.getFont(font).face.charToGlyph
        fallback = pdfmetrics.getFont("pb-body").face.charToGlyph
        c.translate(n.x, n.y)
        c.scale(1, -1)
        line = c.beginText(0, 0)
        line.setFillColor(ink(n.fill, n.opacity))
        line.setCharSpace(n.spacing)
        # Characters a decorative font lacks are set in the text font, as browsers do.
        for part in re.findall(r"\s+|\S+", n.text):
            ok = all(ord(ch) in known for ch in part)
            line.setFont(font if ok else "pb-body", n.size)
            line.textOut(part if ok else "".join(ch for ch in part if ord(ch) in fallback))
        c.drawText(line)

    def _photo(self, n, photos):
        if not n.id:
            return
        c = self.c
        image, dpi = crop_photo(photos[n.id], n.w, n.h, n.fx, n.fy, n.zoom)
        if dpi < 150:
            self.low_dpi[self.number] = min(dpi, self.low_dpi.get(self.number, dpi))
        radius = min(n.r, n.w / 2, n.h / 2)
        path = c.beginPath()
        if n.shape == "arch":
            a, k = n.w / 2, 0.5522847498 * n.w / 2
            path.moveTo(n.x, n.y + n.h)
            path.lineTo(n.x, n.y + a)
            path.curveTo(n.x, n.y + a - k, n.x + a - k, n.y, n.x + a, n.y)
            path.curveTo(n.x + a + k, n.y, n.x + n.w, n.y + a - k, n.x + n.w, n.y + a)
            path.lineTo(n.x + n.w, n.y + n.h)
            path.close()
        elif radius > 0:
            path.roundRect(n.x, n.y, n.w, n.h, radius)
        if n.shape == "arch" or radius > 0:
            c.clipPath(path, stroke=0, fill=0)
        c.translate(n.x, n.y + n.h)
        c.scale(1, -1)
        c.drawImage(ImageReader(image), 0, 0, n.w, n.h)

    def finish(self):
        self.c.save()
        return self.buffer.getvalue()

