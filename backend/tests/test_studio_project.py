import unittest

from pydantic import ValidationError

from studio_project import StudioProject


def project(**kw):
    return StudioProject(**{"name": "Family", "year": 2028, "pages": [{} for _ in range(13)], **kw})


class StudioProjectTest(unittest.TestCase):
    def test_first_version_calendar_opens_with_photos_dates_and_colors(self):
        old = {"name": "Family", "year": 2028, "size": "letter", "theme": "warm", "layout": "left", "language": "it",
               "photos": [None, "b"] + [None] * 10, "events": {"2028-02-29": "Birthday"},
               "custom_theme": {"name": "Coastal", "paper": "#e8f0ef", "ink": "#263f43", "font": "serif",
                                "align": "center", "italic": True, "preferred_layout": "gallery"}}
        p = StudioProject.model_validate(old)
        self.assertEqual(len(p.pages), 13)
        self.assertEqual((p.pages[2].photos[0].id, p.pages[1].photos, p.cover_photo()), ("b", [], "b"))
        self.assertEqual((p.look.name, p.look.paper, p.events["2028-02-29"], p.language), ("Coastal", "#e8f0ef", "Birthday", "it"))
        self.assertEqual(StudioProject.model_validate_json(p.model_dump_json()), p)

    def test_validation(self):
        for bad in [{"events": {"2028-02-30": "x"}}, {"events": {"2027-02-20": "x"}}, {"events": {"2028-02-20": "x" * 41}},
                    {"pages": [{}]}, {"kind": "card"}, {"name": "  "}, {"look": {"paper": "red"}},
                    {"pages": [{"photos": [{"id": "../bad"}]}] + [{}] * 12}, {"day_photos": {"2027-01-01": {"id": "a"}}}]:
            with self.assertRaises(ValidationError, msg=str(bad)):
                project(**bad)
        self.assertEqual(len(project(kind="card", pages=[{}, {}]).pages), 2)


if __name__ == "__main__":
    unittest.main()
