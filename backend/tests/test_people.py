import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import httpx

import immich_client
import people
import source_router
from album_generator import _get_all_faces
from photo_pick import shortlist

A, B = "aaaaaaaa-0000-4000-8000-000000000001", "bbbbbbbb-0000-4000-8000-000000000002"


def asset(i, day="2026-05-01", **kw):
    return {"id": f"p{i}", "type": "IMAGE", "localDateTime": f"{day}T10:00:{i % 60:02d}", "visibility": "timeline", **kw}


class TidyTest(unittest.TestCase):
    def test_people_are_named_visible_and_have_real_birthdays(self):
        rows = [{"id": A, "name": " Ann  Lee ", "birthDate": "1990-02-29"}, {"id": B, "name": "Bo", "birthDate": "2019-05-14", "isFavorite": True},
                {"id": "x1", "name": "", "birthDate": None}, {"id": "x2", "name": "Gone", "isHidden": True}, {"id": "../x", "name": "Bad"}]
        self.assertEqual([(p["name"], p["birthday"]) for p in people.tidy_people(rows)], [("Bo", "2019-05-14"), ("Ann Lee", None)])

    def test_period_uses_the_local_day_and_skips_what_should_not_show(self):
        rows = [asset(1, "2026-01-01"), asset(2, "2025-12-31"), asset(3, visibility="archive"), asset(4, type="VIDEO"), asset(5), asset(6, isTrashed=True)]
        self.assertEqual([a["id"] for a in people.usable(rows, "2026-01-01", "2026-12-31", ["p5"])], ["p1"])
        self.assertEqual(people.search_window("2026-01-01", "2026-12-31"), ("2025-12-31T00:00:00.000Z", "2027-01-02T00:00:00.000Z"))

    def test_someone_with_few_photos_is_not_crowded_out(self):
        many = [asset(i, f"2026-{i % 12 + 1:02d}-03") for i in range(3000)]
        few = [asset(9000 + i, f"2026-{i % 12 + 1:02d}-04") for i in range(30)]
        chosen = {a["id"] for a in people.gather([many, few], shortlist, 240)}
        self.assertEqual(len(chosen), 240)
        self.assertEqual(len(chosen & {a["id"] for a in few}), 30)

    def test_together_needs_someone_from_each_side(self):
        # p1 both grandparents only, p2 child with nan, p3 child with pop, p4 both children only
        kid, baby, nan, pop = [asset(2), asset(3), asset(4)], [asset(4)], [asset(1), asset(2)], [asset(1), asset(3)]
        self.assertEqual([a["id"] for a in people.gather(people.together([kid, baby], [nan, pop]), shortlist)], ["p2", "p3"])
        self.assertEqual(people.gather(people.together([baby], [nan, pop]), shortlist), [])

    def test_shared_moments_are_kept_first(self):
        both = [asset(50), asset(51)]
        chosen = people.gather([[asset(i) for i in range(50)] + both, [asset(i) for i in range(100, 150)] + both], shortlist, 20)
        self.assertTrue({"p50", "p51"} <= {a["id"] for a in chosen})


class StoreTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        for name, value in (("PEOPLE_DIR", Path(folder.name) / "albums"), ("NEVER_PATH", Path(folder.name) / "never.json"), ("GROUPS_PATH", Path(folder.name) / "groups.json")):
            p = patch.object(people, name, value)
            p.start()
            self.addCleanup(p.stop)

    def test_never_use_is_remembered_and_can_be_undone(self):
        people.set_never("p1", True); people.set_never("p2", True); people.set_never("p1", True)
        self.assertEqual(people.never_used(), ["p2", "p1"])
        self.assertEqual([a["id"] for a in people.without_never([asset(1), asset(3)])], ["p3"])
        people.set_never("p1", False)
        self.assertEqual(people.never_used(), ["p2"])

    def test_used_combinations_are_offered_again_once_each(self):
        people.remember_group(["kid"], ["nan", "pop"]); people.remember_group(["kid"], ["dad"]); people.remember_group(["pop", "nan"], ["kid"])
        self.assertEqual(people.recent_groups(), [{"people": ["pop", "nan"], "with": ["kid"]}, {"people": ["kid"], "with": ["dad"]}])
        for i in range(9):
            people.remember_group(["kid"], [f"x{i}"])
        self.assertEqual(len(people.recent_groups()), 6)
        people.GROUPS_PATH.write_text('[{"people": ["../x"], "with": ["kid"]}]')
        self.assertEqual(people.recent_groups(), [])

    def test_people_album_reads_like_any_album_and_ids_cannot_escape(self):
        made = people.save_album("Ann & Bo", [A, B], [asset(1), asset(2, isFavorite=True)])
        self.assertNotIn("assets", made)
        album = asyncio.run(source_router.get_album_detail(made["id"]))
        self.assertEqual((album["albumName"], len(album["assets"]), album["albumThumbnailAssetId"]), ("Ann & Bo", 2, "p2"))
        for bad in ("people_../../config", "people_", "people_" + "g" * 32):
            with self.assertRaises(ValueError):
                people.load_album(bad)


class FacesTest(unittest.TestCase):
    def box(self, x):
        return {"boundingBoxX1": x, "boundingBoxY1": 10, "boundingBoxX2": x + 20, "boundingBoxY2": 30, "imageWidth": 100, "imageHeight": 100}

    def test_framing_follows_the_chosen_person_in_old_and_new_immich(self):
        old = {"id": "p1", "people": [{"id": A, "faces": [self.box(0)]}, {"id": B, "faces": [self.box(70)]}]}
        new = {"id": "p1", "people": [{"id": A}, {"id": B}], "faces": [{**self.box(0), "person": {"id": A}}, {**self.box(70), "person": {"id": B}}]}
        for shape in (old, new):
            self.assertEqual([f["x1"] for f in _get_all_faces(people.only_people(shape, [B]))], [.7])
            self.assertEqual(len(_get_all_faces(people.only_people(shape, ["nobody"]))), 2)
            best = people.portrait(shape, {"id": "p1", "ar": 1, "score": .5}, _get_all_faces, B)
            self.assertEqual((best["fx"], best["fy"], best["zoom"]), (.8, .2, 2.5))
        self.assertIsNone(people.portrait(new, {"id": "p1", "ar": 1, "score": .5}, _get_all_faces, "nobody"))


class NewImmichTest(unittest.TestCase):
    """Immich 3 and later: albums come without photos, and face positions have their own address."""
    def setUp(self):
        self.calls = []

        def answer(request):
            path, body = request.url.path, json.loads(request.content or "{}")
            self.calls.append((request.method, path, body))
            if path == "/api/albums/al":
                return httpx.Response(200, json={"id": "al", "albumName": "Trip", "assetCount": 3})
            if path == "/api/search/metadata":
                second = body["page"] == 2
                return httpx.Response(200, json={"assets": {"items": [asset(3)] if second else [asset(1), asset(2)], "nextPage": None if second else "2"}})
            if path == "/api/people":
                return httpx.Response(200, json={"people": [{"id": A, "name": "Ann"}], "hasNextPage": request.url.params["page"] == "1", "total": 2, "hidden": 0})
            if path == "/api/faces":
                return httpx.Response(200, json=[{"id": "f", "person": {"id": A}}])
            return httpx.Response(200, json={"id": "p1", "people": [{"id": A, "name": "Ann"}]})
        real = httpx.AsyncClient
        for p in (patch.object(immich_client, "_make_client", lambda *_: real(transport=httpx.MockTransport(answer))), patch.object(immich_client, "DEMO_MODE", False),
                  patch.object(immich_client, "load_config", lambda: {"immich_url": "http://immich.test", "api_key": "k"})):
            p.start()
            self.addCleanup(p.stop)

    def test_album_photos_are_found_by_search(self):
        album = asyncio.run(immich_client.get_album_detail("al"))
        self.assertEqual([a["id"] for a in album["assets"]], ["p1", "p2", "p3"])
        self.assertEqual(self.calls[1][2]["albumIds"], ["al"])
        self.assertTrue(self.calls[1][2]["withExif"])

    def test_people_are_read_to_the_last_page(self):
        self.assertEqual(len(asyncio.run(immich_client.get_people())), 2)

    def test_face_positions_are_added(self):
        rows = asyncio.run(immich_client.enrich_assets([asset(1)], ["people", "faces"]))
        self.assertEqual(rows[0]["faces"][0]["person"]["id"], A)

    def test_nothing_is_ever_changed_in_immich(self):
        asyncio.run(immich_client.find_assets(person_id=A, after="2026-01-01T00:00:00.000Z"))
        self.assertEqual({(m, p) for m, p, _ in self.calls}, {("POST", "/api/search/metadata")})
        self.assertEqual(self.calls[0][2]["personIds"], [A])


if __name__ == "__main__":
    unittest.main()
