import unittest
from io import BytesIO
from PIL import Image, ImageDraw
from curation import curate_photos


def asset(aid, date="2026-01-01", **kwargs):
    return {"id": aid, "type": "IMAGE", "localDateTime": date + "T12:00:00",
            "exifInfo": {"exifImageWidth": 4000, "exifImageHeight": 3000}, **kwargs}


def jpeg(sharp):
    image = Image.new("L", (128, 128), 128)
    if sharp:
        draw = ImageDraw.Draw(image)
        for x in range(0, 128, 8):
            draw.rectangle((x, 0, x + 3, 127), fill=10)
    output = BytesIO()
    image.save(output, "JPEG")
    return output.getvalue()


class CurationTests(unittest.TestCase):
    def test_date_coverage_and_chronology(self):
        pool = [asset("a", isFavorite=True), asset("b"), asset("c", "2026-01-02")]
        result = curate_photos(pool, limit=2)
        self.assertEqual(result["selected_ids"], ["a", "c"])
        self.assertEqual(result["excluded"], {"b": "photo_budget"})

    def test_dedup_and_pins(self):
        pool = [asset("a", checksum="x", isFavorite=True), asset("b", checksum="x"), asset("c")]
        result = curate_photos(pool, limit=2, pinned_ids=["b"])
        self.assertIn("b", result["selected_ids"])
        self.assertEqual(result["excluded"]["a"], "exact_duplicate")
        self.assertEqual(curate_photos(pool, limit=2, pinned_ids=["a", "b"])["selected_ids"], ["a", "b"])

    def test_quality_prefers_detail_when_otherwise_equal(self):
        pool = [asset("a"), asset("b")]
        result = curate_photos(pool, limit=1, thumbnails={"a": jpeg(False), "b": jpeg(True)})
        self.assertEqual(result["selected_ids"], ["b"])

    def test_filters_video_and_handles_missing_metadata(self):
        pool = [{"id": "video", "type": "VIDEO"}, {"id": "photo", "exifInfo": None}]
        result = curate_photos(pool, limit=4, thumbnails={"photo": b"invalid"})
        self.assertEqual(result["selected_ids"], ["photo"])
        self.assertEqual(result["candidate_count"], 1)

    def test_validation(self):
        for bad in (0, -1, True, 2.5):
            with self.assertRaises(ValueError):
                curate_photos([], limit=bad)
        with self.assertRaises(ValueError):
            curate_photos([asset("a")], limit=1, pinned_ids=["missing"])
        with self.assertRaises(ValueError):
            curate_photos([asset("a"), asset("b")], limit=1, pinned_ids=["a", "b"])

    def test_deterministic_under_reordering(self):
        pool = [asset("z"), asset("a"), asset("b", "2026-01-02")]
        self.assertEqual(curate_photos(pool, limit=2), curate_photos(list(reversed(pool)), limit=2))


if __name__ == "__main__":
    unittest.main()
