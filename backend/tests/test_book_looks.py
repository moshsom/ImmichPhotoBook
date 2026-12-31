import io
import unittest

from PIL import Image
from pdf_generator import _prepare_image, generate_pdf

PAGE = {"bg": "#fdf3f4", "lines": [], "elements": [
    {"id": "t", "type": "title", "enabled": True, "x": 50, "y": 80, "font": "vibes", "font_size": 9, "color": "#112233", "align": "center"},
    {"id": "a", "type": "art", "enabled": True, "x": 50, "y": 88, "w": 5, "parts": [{"d": "M0 0L10 0L10 10Z", "fill": "#aa0000"}]}]}


class BookLookTests(unittest.TestCase):
    def pdf(self, name, inside=None):
        blank = {"bg": "#ffffff", "elements": [], "lines": []}
        profile = {"page_size": "A4", "cover": {"front": PAGE, "inside_front": inside or blank, "inside_back": blank, "back": blank}}
        page = {"items": [{"slot": {"x": 0, "y": 0, "w": 100, "h": 100}, "item": {"type": "caption", "text": "Caffè \U0001F389", "caption_style": {"font": "pb-caveat"}}}]}
        return generate_pdf({"albumName": name, "assets": []}, [page], profile, {})

    def test_print_fonts_are_embedded(self):
        data = self.pdf("Nonna\u2019s 80th \U0001F389")
        self.assertIn(b"StudioPrint", data.replace(b" ", b"").replace(b"#20", b""))

    def test_titles_the_font_cannot_spell_still_export(self):
        self.assertTrue(self.pdf("Лето 2024").startswith(b"%PDF"))

    def test_a_blank_page_stays_blank(self):
        self.assertNotIn(b"Helvetica-Bold", self.pdf("Quiet"))

    def test_photo_position_matches_the_preview(self):
        raw = io.BytesIO()
        Image.new("RGB", (400, 100)).save(raw, "JPEG")
        # The left edge of the photo shows when the preview is moved all the way.
        _, ox, _, width, _ = _prepare_image(raw.getvalue(), 100, 100, 72, "srgb", 50, 0, 1, True)
        self.assertAlmostEqual(ox, 0, places=3)
        _, ox, _, width, _ = _prepare_image(raw.getvalue(), 100, 100, 72, "srgb", -50, 0, 1, True)
        self.assertAlmostEqual(ox, width - 100, places=3)


if __name__ == "__main__":
    unittest.main()
