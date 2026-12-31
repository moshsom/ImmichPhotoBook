import json
import os
import unittest
from unittest.mock import patch, AsyncMock
from ai_planner import candidate_assets, metadata_rows, validate_plan, plan_photos, PhotoPlanRequest, provider_settings

def assets(n):
    return [{"id":f"p{i}","type":"IMAGE","localDateTime":f"2026-01-{i%28+1:02d}",
             "isFavorite":i%7==0,"exifInfo":{"description":"Family trip","latitude":35},
             "people":[{"name":"Family","id":"private-person"}],"originalFileName":"private.jpg"} for i in range(n)]

class AIPlannerTest(unittest.IsolatedAsyncioTestCase):
    def test_candidate_bounds_and_exclusion(self):
        data=assets(400)
        result=candidate_assets(data+data+[{"id":"video","type":"VIDEO"}],["p0"])
        self.assertEqual(len(result),180)
        ids=[a["id"] for a in result]
        self.assertEqual(len(set(ids)),180)
        self.assertNotIn("p0",ids)
        self.assertNotIn("video",ids)
        self.assertEqual(result,candidate_assets(data,["p0"]))

    def test_model_gets_only_metadata_and_opaque_indices(self):
        row=metadata_rows(assets(1))[0]
        self.assertEqual(set(row),{"index","date","favorite","caption","people"})
        self.assertNotIn("private",json.dumps(row))

    def test_validate_model_output(self):
        data=assets(3)
        self.assertEqual(validate_plan('{"indices":[2,0]}',data,2)["asset_ids"],["p2","p0"])
        for raw in ['{"indices":[1,1]}','{"indices":[9]}','{"indices":[true]}','{"indices":[]}',
                    '{"indices":["0"]}','{"indices":[0,1,2]}','not json']:
            with self.assertRaises(ValueError):validate_plan(raw,data,2)

    def test_opt_in(self):
        with patch.dict(os.environ,{"STUDIO_OLLAMA_MODEL":""}):
            self.assertIsNone(provider_settings())
        with patch.dict(os.environ,{"STUDIO_OLLAMA_MODEL":"test","STUDIO_OLLAMA_URL":"file:///etc/passwd"}):
            self.assertIsNone(provider_settings())

    async def test_model_integration_mock(self):
        response=AsyncMock()
        response.raise_for_status=lambda:None
        response.json=lambda:{"message":{"content":'{"indices":[0,1]}'}}
        client=AsyncMock()
        client.post.return_value=response
        with patch.dict(os.environ,{"STUDIO_OLLAMA_MODEL":"test","STUDIO_OLLAMA_URL":"http://ollama:11434"}):
            with patch("ai_planner.httpx.AsyncClient") as constructor:
                constructor.return_value.__aenter__=AsyncMock(return_value=client)
                constructor.return_value.__aexit__=AsyncMock(return_value=False)
                result=await plan_photos(PhotoPlanRequest(album_id="abc",prompt="Family photos",count=2,exclude=["p0"]),assets(5))
        self.assertEqual(result["asset_ids"],["p1","p2"])
        payload=client.post.call_args.kwargs["json"]
        self.assertEqual(payload["model"],"test")
        self.assertNotIn("p0",payload["messages"][1]["content"])
        self.assertEqual(client.post.call_args.args[0],"http://ollama:11434/api/chat")
