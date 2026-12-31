import unittest
from unittest.mock import MagicMock

from pdf_generator import _draw_divider_page

THEME = {"paper": "#e7eff0"}


class PaperEdgesTest(unittest.TestCase):
    def draw(self, page):
        c = MagicMock()
        _draw_divider_page(c, page, {}, 600, 400, 30, 30, 30, 30, 0, 0, False)
        rects = [call.args for call in c.rect.call_args_list]
        texts = [call.args[2] for name in ("drawString", "drawCentredString", "drawRightString")
                 for call in getattr(c, name).call_args_list]
        return rects, texts

    def test_themed_section_page_is_painted_to_the_edge_with_the_books_own_label(self):
        style = {"bg": "#e7eff0", "elements": [
            {"id": "n", "type": "photo_count", "x": 50, "y": 50, "font": "sans", "font_size": 3, "color": "#314851"}]}
        info = {"assetCount": 16, "countLabel": "16 photos"}
        rects, texts = self.draw({"_divider_style": style, "_album_info": info, "_studio_theme": THEME})
        self.assertEqual(rects[0], (0, 0, 600, 400))
        self.assertIn("16 photos", texts)
        rects, texts = self.draw({"_divider_style": style, "_album_info": {"assetCount": 16}})
        self.assertNotIn((0, 0, 600, 400), rects)
        self.assertIn("16 fotografie", texts)


if __name__ == "__main__":
    unittest.main()
