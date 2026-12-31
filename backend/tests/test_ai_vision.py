import asyncio
import base64
import io
import json
import os
import unittest
from unittest.mock import AsyncMock, patch
from PIL import Image

from ai_vision import (VisualPlanRequest, VisualAssessment, prepare_image, plan_visual_photos,
                       MAX_VISUAL_SELECTION)
from ai_provider import vision_provider
from vision_jobs import VisionJobs

SETTINGS={"STUDIO_OLLAMA_MODEL":"text","STUDIO_OLLAMA_VISION_MODEL":"vision","STUDIO_OLLAMA_URL":"http://ollama:11434"}
NOTE={"scene":"A family at the beach","technical_quality":4,"brief_fit":5,"composition":"Centered group with space above"}

def image_bytes():
    img=Image.new("RGB",(1200,800),"blue")
    exif=Image.Exif()
    exif[0x010E]="Private info"
    out=io.BytesIO()
    img.save(out,format="JPEG",exif=exif)
    return out.getvalue()

def assets(n):
    return [{"id":f"p{i}","type":"IMAGE","localDateTime":f"2026-01-{i+1:02d}","isFavorite":False} for i in range(n)]

def request(count=2):
    return VisualPlanRequest(album_id="album",prompt="Family adventures",count=count)

def response(content):
    r=AsyncMock()
    r.raise_for_status=lambda:None
    r.json=lambda:{"message":{"content":json.dumps(content)}}
    return r

class VisionTests(unittest.IsolatedAsyncioTestCase):
    def test_vision_opt_in_and_limit(self):
        with patch.dict(os.environ,{**SETTINGS,"STUDIO_OLLAMA_VISION_MODEL":""}):
            self.assertIsNone(vision_provider())
        with patch.dict(os.environ,SETTINGS):
            found=vision_provider()
            self.assertEqual((found.url,found.model,found.vision_model),("http://ollama:11434","text","vision"))
        with self.assertRaises(ValueError):
            request(MAX_VISUAL_SELECTION+1)

    def test_image_is_downscaled_and_metadata_removed(self):
        encoded,size=prepare_image(image_bytes())
        self.assertEqual(size,(640,427))
        with Image.open(io.BytesIO(base64.b64decode(encoded))) as img:
            self.assertEqual(img.size,size)
            self.assertEqual(len(img.getexif()),0)
            self.assertEqual(img.format,"JPEG")

    def test_validate_visual_quality(self):
        for invalid in [0,6,True,"5"]:
            with self.assertRaises(ValueError):
                VisualAssessment(**{**NOTE,"technical_quality":invalid})

    async def test_visually_reviewed_photos_only_and_progress(self):
        client=AsyncMock()
        client.post.side_effect=[response(NOTE),response(NOTE),response({"indices":[1]})]
        fetch=AsyncMock(side_effect=[image_bytes(),b"corrupt",image_bytes()])
        updates=[]
        with patch.dict(os.environ,SETTINGS),patch("ai_provider.httpx.AsyncClient") as constructor:
            constructor.return_value.__aenter__=AsyncMock(return_value=client)
            constructor.return_value.__aexit__=AsyncMock(return_value=False)
            result=await plan_visual_photos(request(),assets(3),fetch,lambda **v:updates.append(v))
        self.assertEqual(result["asset_ids"],["p2"])
        self.assertEqual(result["visual_reviewed"],2)
        self.assertEqual(result["visual_failed"],1)
        self.assertEqual(result["visual_notes"]["p2"]["technical_quality"],4)
        payloads=[call.kwargs["json"] for call in client.post.call_args_list]
        self.assertEqual([p["model"] for p in payloads],["vision","vision","text"])
        self.assertEqual(len(payloads[0]["messages"][1]["images"]),1)
        self.assertNotIn("images",payloads[-1]["messages"][1])
        self.assertEqual(updates[-1]["stage"],"planning")

    async def test_metadata_first_and_invalid_final_reference(self):
        client=AsyncMock()
        client.post.side_effect=[response({"indices":[1,7]}),response(NOTE),response(NOTE),response({"indices":[2]})]
        fetch=AsyncMock(return_value=image_bytes())
        with patch.dict(os.environ,SETTINGS),patch("ai_provider.httpx.AsyncClient") as constructor:
            constructor.return_value.__aenter__=AsyncMock(return_value=client)
            constructor.return_value.__aexit__=AsyncMock(return_value=False)
            with self.assertRaises(ValueError):
                await plan_visual_photos(request(),assets(10),fetch)
        self.assertEqual([call.args[0] for call in fetch.call_args_list],["p1","p7"])
        self.assertNotIn("images",client.post.call_args_list[0].kwargs["json"]["messages"][1])

    async def test_jobs_complete_and_hide_task(self):
        queue=VisionJobs()
        loader=AsyncMock(return_value=assets(2))
        with patch("vision_jobs.plan_visual_photos",AsyncMock(return_value={"asset_ids":["p1"]})):
            key=queue.start(request(),loader,AsyncMock())
            await queue.jobs[key]["task"]
            result=queue.get(key)
        self.assertEqual(result["status"],"complete")
        self.assertNotIn("task",result)
        self.assertEqual(result["result"]["asset_ids"],["p1"])

    async def test_single_job_and_cancel(self):
        queue=VisionJobs()
        async def wait_forever(*args):
            await asyncio.Event().wait()
        key=queue.start(request(),wait_forever,AsyncMock())
        await asyncio.sleep(0)
        with self.assertRaises(RuntimeError):
            queue.start(request(),wait_forever,AsyncMock())
        self.assertTrue(queue.cancel(key))
        try:
            await queue.jobs[key]["task"]
        except asyncio.CancelledError:
            pass
        self.assertEqual(queue.get(key)["status"],"cancelled")
        self.assertIsNone(queue.get("missing"))
