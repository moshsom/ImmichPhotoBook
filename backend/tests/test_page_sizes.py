import re
import unittest
from unittest.mock import patch

from album_generator import _get_page_ar
from page_sizes import profile_size_mm
from pdf_generator import generate_pdf

SQUARE = [{"id": "abc", "name": "Square", "w_mm": 210, "h_mm": 210}]


class PageSizeTests(unittest.TestCase):
    def test_catalogue_custom_and_legacy_sizes(self):
        self.assertEqual(profile_size_mm({"page_size": "A4"}, []), (210, 297))
        self.assertEqual(profile_size_mm({"page_size": "abc"}, SQUARE), (210, 210))
        self.assertEqual(profile_size_mm({"page_size": "Custom_210x297"}, []), (210, 297))
        self.assertEqual(profile_size_mm({}, []), (200, 300))
        self.assertEqual(profile_size_mm({"page_size": "missing"}, []), (200, 300))

    def test_stored_size_survives_deleted_custom_size(self):
        profile = {"page_size": "abc", "page_size_mm": [210, 210]}
        self.assertEqual(profile_size_mm(profile, []), (210, 210))
        self.assertEqual(profile_size_mm({"page_size": "abc", "page_size_mm": ["x", 0]}, []), (200, 300))

    def test_custom_size_reaches_layout_and_pdf(self):
        profile = {"page_size": "abc", "orientation": "landscape", "margin_mm": 5, "gap_mm": 3}
        with patch("page_sizes.load_custom_sizes", return_value=SQUARE):
            self.assertEqual(_get_page_ar(profile), 1)
            pdf = generate_pdf({"albumName": "Test"}, [{"items": []}], profile, {})
        x, y, w, h = map(float, re.search(rb"/MediaBox \[([^\]]*)\]", pdf).group(1).split())
        self.assertAlmostEqual(w / 72 * 25.4, 210, places=1)
        self.assertAlmostEqual(h / 72 * 25.4, 210, places=1)


if __name__ == "__main__":
    unittest.main()
