import unittest
from album_generator import _filter_quality


class QualityFilterTest(unittest.TestCase):
    def test_small_photos_drop_but_ordinary_and_unmeasured_ones_stay(self):
        photo = lambda i, w=None, h=None: {"id": i, "exifInfo": {"exifImageWidth": w, "exifImageHeight": h}}
        kept, dropped = _filter_quality(
            [photo("chat", 1600, 1200), photo("icon", 200, 200), photo("unknown")], 0.51, [])
        self.assertEqual([p["id"] for p in kept], ["chat", "unknown"])
        self.assertEqual([p["asset_id"] for p in dropped], ["icon"])


if __name__ == "__main__":
    unittest.main()
