import io
import random
import unittest

from PIL import Image

from photo_pick import palette, rank, shortlist


def noise(seed, tint=(200, 80, 40)):
    r = random.Random(seed)
    small = Image.new("RGB", (12, 9))
    small.putdata([tuple(min(255, max(0, c + r.randint(-60, 60))) for c in tint) for _ in range(108)])
    out = io.BytesIO()
    small.resize((240, 180), Image.Resampling.BICUBIC).save(out, "JPEG", quality=90)
    return out.getvalue()


def asset(i, **kw):
    return {"id": f"p{i}", "type": "IMAGE", "originalFileName": f"IMG_{i}.jpg", "localDateTime": f"2025-{i % 12 + 1:02d}-03T10:00:00", **kw}


class PhotoPickTest(unittest.TestCase):
    def test_shortlist_skips_screenshots_videos_and_repeats_and_covers_the_year(self):
        many = [asset(i) for i in range(900)] + [asset(5), asset(901, originalFileName="Screenshot 1.png"), asset(902, type="VIDEO")]
        chosen = shortlist(many, 240)
        self.assertLessEqual(len(chosen), 240)
        self.assertEqual(len({a["id"] for a in chosen}), len(chosen))
        self.assertEqual(len({a["localDateTime"][5:7] for a in chosen}), 12)
        self.assertFalse({"p901", "p902"} & {a["id"] for a in shortlist([asset(901, originalFileName="Screenshot 1.png"), asset(902, type="VIDEO"), asset(1)])})
        big_month = [asset(12 * i) for i in range(500)] + [asset(1, isFavorite=True)]
        self.assertIn("p1", {a["id"] for a in shortlist(big_month, 60)})

    def test_rank_drops_near_copies_and_centers_faces(self):
        same = "2025-05-01T10:00:00"
        rows = [asset(1, localDateTime=same), asset(2, localDateTime=same, isFavorite=True), asset(3, localDateTime=same), asset(4)]
        thumbs = {"p1": noise(1), "p2": noise(1), "p3": noise(9)}
        faces = lambda a: [{"x1": .6, "x2": .8, "y1": .1, "y2": .3}] if a["id"] == "p3" else []
        result = rank(rows, thumbs, faces)
        self.assertEqual({p["id"] for p in result["photos"]}, {"p2", "p3"})
        self.assertEqual(result["similar"], 1)
        self.assertEqual([(p["fx"], p["fy"]) for p in result["photos"] if p["id"] == "p3"], [(.7, .2)])

    def test_palette_ignores_gray_photos(self):
        self.assertEqual(palette([(0, 0, .5)] * 50), [])
        self.assertEqual(len(palette([(.6, .7, .6)] * 50 + [(.05, .7, .6)] * 20)), 2)


if __name__ == "__main__":
    unittest.main()
