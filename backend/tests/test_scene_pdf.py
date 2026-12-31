import io
import re
import unittest

from PIL import Image
from pydantic import ValidationError
from reportlab.pdfbase import pdfmetrics

from scene_pdf import SceneExport, ScenePDF, Scene, crop_photo


def picture(w, h, left="red", right="blue"):
    image = Image.new("RGB", (w, h), left)
    image.paste(right, (w // 2, 0, w, h))
    out = io.BytesIO()
    image.save(out, "JPEG", quality=95)
    return out.getvalue()


NODES = [{"t": "rect", "x": 0, "y": 0, "w": 300, "h": 400, "fill": "#ffffff"},
         {"t": "photo", "id": "a", "x": 20, "y": 20, "w": 200, "h": 220, "shape": "arch", "rot": [4, 120, 130]},
         {"t": "photo", "x": 20, "y": 20, "w": 20, "h": 20},
         {"t": "path", "d": "M0 0C1 2 3 4 5 6 7 8 9 10 11 12L4 5Z", "x": 5, "y": 5, "s": 1, "fill": "#112233", "opacity": .5},
         {"t": "text", "x": 20, "y": 300, "size": 20, "font": "vibes", "fill": "#000000", "text": "Zoë \u4e2d ok"}]


class ScenePdfTest(unittest.TestCase):
    def test_pages_sizes_and_resolution_warning(self):
        pdf = ScenePDF("Test")
        for _ in range(2):
            pdf.add_page(Scene(w=300, h=400, nodes=NODES), {"a": picture(200, 220)})
        data = pdf.finish()
        self.assertEqual(len(re.findall(rb"/Type /Page\b", data)), 2)
        self.assertIn(b"/MediaBox [ 0 0 300 400 ]", data)
        self.assertEqual(pdf.low_dpi, {1: 72, 2: 72})

    def test_opacity_reaches_the_pdf(self):
        pdf = ScenePDF("Test")
        pdf.add_page(Scene(w=300, h=400, nodes=[{"t": "text", "x": 1, "y": 9, "size": 9, "font": "body", "fill": "#000000", "text": "a", "opacity": .25},
                                                {"t": "rect", "x": 0, "y": 0, "w": 9, "h": 9, "fill": "#000000", "opacity": .5}]), {})
        data = pdf.finish()
        self.assertIn(b"/ca .25", data)
        self.assertIn(b"/ca .5", data)

    def test_crop_follows_the_subject_and_never_leaves_the_photo(self):
        for focus, dominant in ((0.0, 0), (1.0, 2)):
            data, dpi = crop_photo(picture(1200, 400), 100, 100, fx=focus)
            with Image.open(data) as out:
                pixel = out.getpixel((out.width // 2, out.height // 2))
                self.assertEqual(max(range(3), key=lambda i: pixel[i]), dominant)
                self.assertEqual(out.size, (400, 400))
            self.assertEqual(dpi, 288)

    def test_odd_sizes_never_crop_outside_the_photo(self):
        for i in range(60):
            crop_photo(picture(301 + i, 203 + 2 * i), 97.3 + i / 7, 61.7 + i / 3, zoom=1 + (i % 3) / 7)

    def test_unsafe_input_is_refused(self):
        for bad in ({"t": "path", "d": "M0 0 Q1 1", "x": 0, "y": 0, "s": 1}, {"t": "photo", "id": "../x", "x": 0, "y": 0, "w": 1, "h": 1},
                    {"t": "rect", "x": float("inf"), "y": 0, "w": 1, "h": 1, "fill": "#000000"}, {"t": "script"}):
            with self.assertRaises(ValidationError):
                SceneExport(pages=[{"w": 300, "h": 400, "nodes": [bad]}])

    def test_fonts_cover_european_names(self):
        ScenePDF("x")
        for key in ("body", "gloock", "vibes", "caveat", "bebas"):
            known = pdfmetrics.getFont("pb-" + key).face.charToGlyph
            self.assertTrue(all(ord(ch) in known for ch in "Zoë Müller perché 0123"), key)


if __name__ == "__main__":
    unittest.main()
