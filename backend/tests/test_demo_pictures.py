import asyncio
import io
import unittest
from unittest.mock import patch

import httpx
from PIL import Image

import demo_data
import demo_pictures
import immich_client


class DemoPicturesTest(unittest.TestCase):
    def test_sample_photos_still_show_when_the_photo_site_is_down(self):
        calls = []

        def down(request):
            calls.append(request.url)
            raise httpx.ConnectError("down")

        asset = next(a for a in demo_data.ALL_ASSETS if a["people"])
        with patch.object(immich_client, "_demo_offline_until", 0), patch.object(immich_client, "DEMO_MODE", True), \
                patch.object(immich_client, "_make_client", lambda timeout: httpx.AsyncClient(transport=httpx.MockTransport(down))):
            data = asyncio.run(immich_client.get_asset_thumbnail(asset["id"]))
            small = Image.open(io.BytesIO(data))
            face = Image.open(io.BytesIO(asyncio.run(immich_client.get_person_thumbnail(asset["people"][0]["id"]))))
        self.assertTrue(demo_pictures.is_drawn(data))  # so it is never saved in place of the photo
        self.assertEqual(max(small.size), 320)
        self.assertAlmostEqual(small.width / small.height, asset["_width"] / asset["_height"], delta=.02)
        self.assertEqual(face.size, (250, 250))
        self.assertEqual(len(calls), 1)  # after one failure the site is left alone for a while
