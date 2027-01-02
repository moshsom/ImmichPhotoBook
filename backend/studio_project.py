"""Saved studio projects: calendars, cards and prints share one validated document."""
import re
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, Field, field_validator, model_validator

AssetID = Annotated[str, Field(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9_-]+$")]
Hex = Annotated[str, Field(pattern=r"^#[0-9a-fA-F]{6}$")]
Unit = Annotated[float, Field(ge=0, le=1)]
FontKey = Literal["gloock", "youngserif", "cormorant", "italiana", "josefin", "bebas",
                  "fredoka", "caveat", "vibes", "bodybold", "body"]
SizeKey = Literal["letter-tall", "letter", "a4-tall", "a4", "tabloid-tall", "a3-tall", "square", "5x7", "7x5",
                  "a6-tall", "a6", "8x10", "10x8", "11x14", "12x18", "18x12", "12x12"]
PAGES = {"calendar": 13, "card": 2, "print": 1}


class Look(BaseModel):
    name: str = Field(default="Gallery", min_length=1, max_length=60)
    paper: Hex = "#ffffff"
    ink: Hex = "#1b1d1f"
    accent: Hex = "#2f5f8a"
    second: Hex = "#c8a24a"
    display: FontKey = "gloock"
    frame: Literal["plain", "round", "arch", "print"] = "plain"
    grid: Literal["open", "lines", "boxes", "soft"] = "open"
    decor: Literal["none", "garden", "floral", "hearts", "stars", "confetti", "seasons", "waves", "shapes", "festive"] = "none"
    head: Literal["left", "center"] = "left"
    caps: bool = False


class PlacedPhoto(BaseModel):
    id: AssetID
    ar: float = Field(default=1.5, gt=0.05, lt=20)
    fx: Unit = 0.5
    fy: Unit = 0.42
    zoom: float = Field(default=1, ge=1, le=5)
    round: bool = False
    score: float = 0


class PoolPhoto(PlacedPhoto):
    date: str = Field(default="", max_length=40)
    place: str = Field(default="", max_length=120)


class Extra(BaseModel):
    id: str = Field(min_length=1, max_length=40)
    kind: Literal["text", "sticker"]
    x: float = Field(ge=-0.5, le=1.5)
    y: float = Field(ge=-0.5, le=1.5)
    size: float = Field(gt=0, le=1.5)
    rot: float = Field(default=0, ge=-180, le=180)
    color: Hex | None = None
    text: str = Field(default="", max_length=400)
    font: FontKey = "body"
    style: Literal["plain", "shadow", "label"] = "plain"
    name: str = Field(default="", max_length=30)


class Page(BaseModel):
    arrange: Literal["inset", "edge", "band", "full", "snaps"] = "inset"
    template: int = Field(default=0, ge=0, le=20)
    photos: list[PlacedPhoto | None] = Field(default_factory=list, max_length=9)
    extras: list[Extra] = Field(default_factory=list, max_length=60)


_OLD_LOOKS = {"linen": {"name": "Linen", "paper": "#faf7f0", "ink": "#353d37", "accent": "#5d6c52"},
              "modern": {"name": "Modern", "paper": "#ffffff", "ink": "#222222", "accent": "#50748c"},
              "warm": {"name": "Warm", "paper": "#fcf3e7", "ink": "#513f35", "accent": "#b16d52"}}


def upgrade(doc):
    """Convert a first-version calendar (one photo per month, no cover) to pages."""
    if not isinstance(doc, dict) or "pages" in doc or not isinstance(doc.get("photos"), list) or len(doc["photos"]) != 12:
        return doc
    photos = [[{"id": p}] if p else [] for p in doc["photos"]]
    look = dict(_OLD_LOOKS.get(doc.get("theme"), _OLD_LOOKS["linen"]), grid="boxes")
    custom = doc.get("custom_theme")
    if isinstance(custom, dict):
        look.update({k: custom[k] for k in ("name", "paper", "ink") if custom.get(k)}, accent=custom.get("ink") or look["accent"],
                    display={"serif": "youngserif", "mono": "josefin"}.get(custom.get("font"), "bodybold"))
    arrange = "band" if doc.get("layout", "top") == "top" and doc.get("size") != "square" else "inset"
    kept = {k: doc[k] for k in ("name", "year", "week_start", "size", "language", "events") if k in doc}
    return {**kept, "kind": "calendar", "title": doc.get("name", ""), "look": look,
            "pages": [{"photos": next((p for p in photos if p), [])}] + [{"arrange": arrange, "photos": p} for p in photos]}


class StudioProject(BaseModel):
    version: Literal[2] = 2
    kind: Literal["calendar", "card", "print"] = "calendar"
    name: str = Field(min_length=1, max_length=100)
    title: str = Field(default="", max_length=80)
    subtitle: str = Field(default="", max_length=120)
    message: str = Field(default="", max_length=1200)
    signature: str = Field(default="", max_length=80)
    year: int = Field(default=2027, ge=1900, le=2200)
    week_start: Literal["sunday", "monday"] = "sunday"
    language: Literal["en", "it"] = "en"
    size: SizeKey = "letter-tall"
    look: Look = Field(default_factory=Look)
    events: dict[str, str] = Field(default_factory=dict, max_length=366)
    day_photos: dict[str, PlacedPhoto] = Field(default_factory=dict, max_length=366)
    palette: list[Hex] = Field(default_factory=list, max_length=3)
    pool: list[PoolPhoto] = Field(default_factory=list, max_length=400)
    hidden: list[AssetID] = Field(default_factory=list, max_length=2000)
    people: list[AssetID] = Field(default_factory=list, max_length=30)
    pages: list[Page]

    @model_validator(mode="before")
    @classmethod
    def from_first_version(cls, doc):
        return upgrade(doc)

    @field_validator("name")
    @classmethod
    def name_not_blank(cls, value):
        if not value.strip():
            raise ValueError("Name cannot be blank")
        return value.strip()

    @model_validator(mode="after")
    def consistent(self):
        if len(self.pages) != PAGES[self.kind]:
            raise ValueError("Wrong number of pages")
        for key in [*self.events, *self.day_photos]:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", key):
                raise ValueError("Invalid event date")
            if date.fromisoformat(key).year != self.year:
                raise ValueError("Events must be in the calendar year")
        for label in self.events.values():
            if not label.strip() or len(label) > 40 or any(ord(ch) < 32 for ch in label):
                raise ValueError("Event labels must be 1-40 printable characters")
        return self

    def cover_photo(self):
        return next((p.id for page in self.pages for p in page.photos if p), None)
