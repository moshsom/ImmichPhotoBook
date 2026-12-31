"""Validated calendar documents and single-pass, 12-page PDF rendering."""
import calendar
import io
import re
from datetime import date
from typing import Literal, Annotated

from pydantic import BaseModel, Field, field_validator, model_validator
from PIL import Image, ImageOps
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase.pdfmetrics import stringWidth
from ai_designer import DesignTheme

try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except ImportError:
    pass

AssetID = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")]
SIZES = {"letter": (792, 612), "a4": (841.89, 595.28), "square": (864, 864)}
THEMES = {"linen": ("#faf7f0", "#353d37", "#7f8d74"),
          "modern": ("#ffffff", "#222222", "#50748c"),
          "warm": ("#fcf3e7", "#513f35", "#b16d52")}
MONTHS = {"en": "January February March April May June July August September October November December".split(),
          "it": "Gennaio Febbraio Marzo Aprile Maggio Giugno Luglio Agosto Settembre Ottobre Novembre Dicembre".split()}
WEEKDAYS = {"en": "Mon Tue Wed Thu Fri Sat Sun".split(), "it": "Lun Mar Mer Gio Ven Sab Dom".split()}

class CalendarDraft(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    year: int = Field(ge=1900, le=2200)
    week_start: Literal["sunday", "monday"] = "sunday"
    size: Literal["letter", "a4", "square"] = "letter"
    theme: Literal["linen", "modern", "warm"] = "linen"
    custom_theme: DesignTheme | None = None
    layout: Literal["top", "left"] = "top"
    language: Literal["en", "it"] = "en"
    photos: list[AssetID | None] = Field(min_length=12, max_length=12)
    events: dict[str, str] = Field(default_factory=dict, max_length=366)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value):
        if not value.strip():
            raise ValueError("Name cannot be blank")
        return value.strip()

    @model_validator(mode="after")
    def validate_events(self):
        for key, label in self.events.items():
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", key):
                raise ValueError("Invalid event date")
            if date.fromisoformat(key).year != self.year:
                raise ValueError("Events must be in the calendar year")
            if not label.strip() or len(label) > 40 or any(ord(ch) < 32 for ch in label):
                raise ValueError("Event labels must be 1–40 printable characters")
        return self

def month_grid(year, month, week_start):
    weeks = calendar.Calendar(firstweekday=6 if week_start == "sunday" else 0).monthdayscalendar(year, month)
    return weeks + [[0]*7 for _ in range(6-len(weeks))]

def photo_bounds(width, height, layout):
    margin = 0.04 * min(width, height)
    if layout == "top":
        return (margin, height*0.48, width-2*margin, height*0.52-margin)
    return (margin, margin, width*0.46-margin, height-2*margin)

def crop_for_print(raw, width_pt, height_pt):
    """EXIF-corrected center crop. Report actual source DPI before downsampling."""
    with Image.open(io.BytesIO(raw)) as original:
        image = ImageOps.exif_transpose(original).convert("RGB")
        dpi = min(image.width/(width_pt/72), image.height/(height_pt/72))
        target = min(300, dpi)
        out = ImageOps.fit(image, (max(1, round(width_pt*target/72)),
                                   max(1, round(height_pt*target/72))),
                           method=Image.Resampling.LANCZOS)
        encoded = io.BytesIO()
        out.save(encoded, format="JPEG", quality=94, subsampling=0)
        encoded.seek(0)
        return encoded, round(dpi)

def fitted_text(c, text, font, size, width):
    # Standard PDF fonts have limited Unicode; no silent geometric overflow.
    while text and stringWidth(text, font, size) > width:
        text = text[:-1]
    return text

class CalendarPDF:
    def __init__(self, draft):
        self.draft = draft
        self.buffer = io.BytesIO()
        self.w, self.h = SIZES[draft.size]
        self.c = canvas.Canvas(self.buffer, pagesize=(self.w,self.h), pageCompression=1)
        self.c.setTitle(draft.name)
        self.warnings = []
        self.month = 0

    def add_month(self, raw=None):
        d, c, w, h = self.draft, self.c, self.w, self.h
        self.month += 1
        if self.month > 12:
            raise ValueError("Only 12 months are allowed")
        m = self.month
        palette = (d.custom_theme.paper,d.custom_theme.ink,d.custom_theme.ink) if d.custom_theme else THEMES[d.theme]
        bg, ink, accent = map(HexColor, palette)
        c.setFillColor(bg)
        c.rect(0,0,w,h,fill=1,stroke=0)
        x,y,pw,ph = photo_bounds(w,h,d.layout)
        if raw:
            image, dpi = crop_for_print(raw,pw,ph)
            c.drawImage(ImageReader(image),x,y,pw,ph)
            if dpi < 300:
                self.warnings.append(f"{m}:{dpi}")
        margin = 0.04*min(w,h)
        gx = margin if d.layout == "top" else w*0.49
        gw = w-margin-gx
        top = h*0.48-margin/2 if d.layout == "top" else h-margin
        c.setFillColor(ink)
        heading = MONTHS[d.language][m-1] + " " + str(d.year)
        title_font = "Helvetica-Bold"
        title_align = "left"
        if d.custom_theme:
            base = {"serif":"Times","sans":"Helvetica","mono":"Courier"}[d.custom_theme.font]
            title_font = ("Times-BoldItalic" if base=="Times" else f"{base}-BoldOblique") if d.custom_theme.italic else f"{base}-Bold"
            title_align = d.custom_theme.align
        title_size = min(25,gw/15)
        while stringWidth(heading,title_font,title_size)>gw and title_size>7:
            title_size-=0.5
        c.setFont(title_font,title_size)
        if title_align=="center":
            c.drawCentredString(gx+gw/2,top-22,heading)
        elif title_align=="right":
            c.drawRightString(gx+gw,top-22,heading)
        else:
            c.drawString(gx,top-22,heading)
        grid_top = top-38
        cellw, cellh = gw/7, (grid_top-margin-18)/6
        labels = WEEKDAYS[d.language]
        if d.week_start == "sunday":
            labels = labels[-1:]+labels[:-1]
        c.setFont("Helvetica-Bold",9)
        for col,label in enumerate(labels):
            c.setFillColor(accent)
            c.drawCentredString(gx+(col+0.5)*cellw,grid_top,label)
        for row,week in enumerate(month_grid(d.year,m,d.week_start)):
            for col,day in enumerate(week):
                xx,yy = gx+col*cellw,grid_top-8-(row+1)*cellh
                c.setStrokeColor(accent)
                c.setLineWidth(0.3)
                c.rect(xx,yy,cellw,cellh,fill=0,stroke=1)
                if day:
                    c.setFillColor(ink)
                    c.setFont("Helvetica",9)
                    c.drawString(xx+3,yy+cellh-11,str(day))
                    label = d.events.get(f"{d.year:04d}-{m:02d}-{day:02d}")
                    if label:
                        c.setFillColor(accent)
                        c.setFont("Helvetica",7)
                        # Wrap into short lines, never into the neighboring day.
                        remaining = label
                        baseline = yy+cellh-21
                        while remaining and baseline >= yy+3:
                            line = fitted_text(c,remaining,"Helvetica",7,cellw-6)
                            if not line:
                                break
                            if len(line)<len(remaining) and " " in line:
                                line = line.rsplit(" ",1)[0]
                            c.drawString(xx+3,baseline,line)
                            remaining = remaining[len(line):].lstrip()
                            baseline -= 8
                        if remaining:
                            self.warnings.append(f"event-{m}-{day}")
        c.showPage()

    def finish(self):
        if self.month != 12:
            raise ValueError("A calendar must contain 12 months")
        self.c.save()
        return self.buffer.getvalue()
