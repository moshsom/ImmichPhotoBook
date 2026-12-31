"""The real client libraries talk to a stand-in server, so the requests checked here are the ones sent."""
import json
import os
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import AsyncMock, patch

from fastapi import HTTPException

import ai_provider
from ai_designer import DesignPlan, LookRequest, plan_look
from ai_planner import PhotoPlanRequest, plan_photos
from ai_provider import AIError, photo_provider, provider, strict_schema, vision_provider
from ai_vision import VisualAssessment, VisualPlanRequest, plan_visual_photos
from studio_project import Look
from test_ai_vision import NOTE, assets, image_bytes

# The server makes its folders in /data when it loads; a test machine may not allow that.
with patch("pathlib.Path.mkdir"):
    import main

KEY = "sk-secret-0123456789"
LOOK = Look(name="Sea").model_dump()


def anthropic_answer(value, stop="end_turn"):
    return 200, {"id": "msg_1", "type": "message", "role": "assistant", "model": "m", "stop_reason": stop, "stop_sequence": None,
                 "content": [{"type": "thinking", "thinking": "", "signature": "s"}, {"type": "text", "text": json.dumps(value)}],
                 "usage": {"input_tokens": 1, "output_tokens": 1}}


def openai_answer(value, status="completed"):
    return 200, {"id": "resp_1", "object": "response", "created_at": 1, "model": "m", "status": status, "tools": [], "tool_choice": "auto",
                 "parallel_tool_calls": True, "output": [{"id": "x", "type": "message", "role": "assistant", "status": status,
                 "content": [{"type": "output_text", "text": json.dumps(value), "annotations": []}]}]}


class StandIn(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.answers, self.calls = [], []
        test = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                test.calls.append((self.path, dict(self.headers), body))
                status, answer = test.answers.pop(0) if len(test.answers) > 1 else test.answers[0]
                data = json.dumps(answer).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *_):
                pass

        self.server = HTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        self.addCleanup(self.server.server_close)
        self.addCleanup(self.server.shutdown)

    def env(self, **values):
        clean = {k: v for k, v in os.environ.items() if not k.startswith(("STUDIO_", "ANTHROPIC_", "OPENAI_"))}
        return patch.dict(os.environ, clean | {"ANTHROPIC_BASE_URL": self.url, "OPENAI_BASE_URL": self.url + "/v1"} | values, clear=True)


class ChoiceTests(StandIn):
    def test_which_provider(self):
        with self.env():
            self.assertIsNone(provider())
        with self.env(ANTHROPIC_API_KEY=KEY, OPENAI_API_KEY=KEY, STUDIO_OLLAMA_MODEL="local"):
            self.assertEqual(provider().name, "anthropic")
        with self.env(ANTHROPIC_API_KEY=KEY, OPENAI_API_KEY=KEY, STUDIO_AI_PROVIDER="OpenAI", STUDIO_OPENAI_MODEL="mine"):
            self.assertEqual(provider()[:2], ("openai", "mine"))
        with self.env(ANTHROPIC_API_KEY=" ", STUDIO_OLLAMA_MODEL="local"):
            self.assertEqual(provider().name, "ollama")
        # A choice that is not set up never falls through to another company.
        for wanted in ("openai", "typo"):
            with self.env(ANTHROPIC_API_KEY=KEY, STUDIO_AI_PROVIDER=wanted):
                self.assertIsNone(provider())

    async def test_photos_stay_home_until_allowed(self):
        for name in ("ANTHROPIC_API_KEY", "OPENAI_API_KEY"):
            for value in ("", "false", "0"):
                with self.env(**{name: KEY, "STUDIO_AI_SEND_PHOTOS": value}):
                    self.assertIsNone(photo_provider())
                    self.assertIsNone(vision_provider())
                    with self.assertRaises(AIError):
                        await plan_photos(PhotoPlanRequest(album_id="a", prompt="x", count=1), assets(2))
                    fetch = AsyncMock()
                    with self.assertRaises(AIError):
                        await plan_visual_photos(VisualPlanRequest(album_id="a", prompt="x", count=1), assets(2), fetch)
                    fetch.assert_not_called()
            with self.env(**{name: KEY, "STUDIO_AI_SEND_PHOTOS": "true"}):
                self.assertIsNotNone(vision_provider())
        self.assertEqual(self.calls, [])

    async def test_status_has_no_key(self):
        with self.env(ANTHROPIC_API_KEY=KEY):
            self.assertEqual(await main.ai_status(), {"provider": "anthropic", "configured": True, "photos_configured": False, "vision_configured": False})
            self.assertNotIn(KEY, repr(provider()) + str(provider()))

    def test_schema_is_accepted_by_strict_services(self):
        allowed = ai_provider.SCHEMA_KEYS | {"items", "properties", "required", "additionalProperties", "$defs"}

        def check(node):
            self.assertLessEqual(set(node), allowed)
            if node.get("type") == "object":
                self.assertIs(node["additionalProperties"], False)
                self.assertEqual(node["required"], list(node["properties"]))
            for child in [*node.get("properties", {}).values(), *node.get("$defs", {}).values(), *node.get("anyOf", []), *([node["items"]] if "items" in node else [])]:
                check(child)
        for model in (Look, DesignPlan, VisualAssessment):
            check(strict_schema(model.model_json_schema()))
        self.assertIn("maximum 5", strict_schema(VisualAssessment.model_json_schema())["properties"]["brief_fit"]["description"])


class RequestTests(StandIn):
    async def test_anthropic_look(self):
        self.answers = [anthropic_answer(LOOK)]
        with self.env(ANTHROPIC_API_KEY=KEY):
            look = await plan_look(LookRequest(prompt="By the sea", photo_colors=["#112233"]))
        self.assertEqual(look["name"], "Sea")
        path, headers, body = self.calls[0]
        self.assertTrue(path.startswith("/v1/messages"))
        self.assertIn(KEY, " ".join(headers.values()))
        self.assertEqual(json.loads(body["messages"][0]["content"][0]["text"]), {"brief": "By the sea", "colors_in_photos": ["#112233"]})
        self.assertEqual(body["output_config"]["format"]["type"], "json_schema")
        self.assertNotIn("temperature", body)

    async def test_openai_look(self):
        self.answers = [openai_answer(LOOK)]
        with self.env(OPENAI_API_KEY=KEY):
            self.assertEqual((await plan_look(LookRequest(prompt="By the sea")))["name"], "Sea")
        path, headers, body = self.calls[0]
        self.assertEqual(path, "/v1/responses")
        self.assertEqual({k.lower(): v for k, v in headers.items()}["authorization"], "Bearer " + KEY)
        self.assertIs(body["store"], False)
        self.assertIs(body["text"]["format"]["strict"], True)
        self.assertNotIn("temperature", body)

    async def test_allowed_photo_review(self):
        for key, answer in (("ANTHROPIC_API_KEY", anthropic_answer), ("OPENAI_API_KEY", openai_answer)):
            self.calls.clear()
            self.answers = [answer(NOTE), answer(NOTE), answer({"indices": [1]})]
            with self.env(**{key: KEY, "STUDIO_AI_SEND_PHOTOS": "true"}):
                result = await plan_visual_photos(VisualPlanRequest(album_id="a", prompt="x", count=1), assets(2), AsyncMock(return_value=image_bytes()))
            self.assertEqual(result["asset_ids"], ["p1"])
            kinds = [[part["type"] for part in body.get("messages", body.get("input"))[0]["content"]] for _, _, body in self.calls]
            self.assertEqual(["image" in " ".join(kind) for kind in kinds], [True, True, False])

    async def test_failures_say_why_and_hide_the_key(self):
        def failure(status, message, code=None):
            return status, {"type": "error", "error": {"type": "error", "message": f"{message} {KEY}", "code": code}}
        cases = [
            ("ANTHROPIC_API_KEY", failure(401, "invalid x-api-key"), "key"),
            ("ANTHROPIC_API_KEY", failure(400, "Your credit balance is too low"), "credit"),
            ("ANTHROPIC_API_KEY", failure(404, "model"), "model"),
            ("ANTHROPIC_API_KEY", failure(400, "bad"), "failed"),
            ("ANTHROPIC_API_KEY", anthropic_answer(LOOK, "refusal"), "refused"),
            ("ANTHROPIC_API_KEY", anthropic_answer(LOOK, "max_tokens"), "failed"),
            ("OPENAI_API_KEY", failure(401, "Incorrect API key provided"), "key"),
            ("OPENAI_API_KEY", failure(429, "quota", "insufficient_quota"), "credit"),
            ("OPENAI_API_KEY", failure(429, "slow down"), "busy"),
            ("OPENAI_API_KEY", openai_answer(LOOK, "incomplete"), "failed"),
        ]
        for key, answer, reason in cases:
            self.answers = [answer]
            with self.subTest(key=key, reason=reason), self.env(**{key: KEY}), self.assertLogs(main.logger, "WARNING") as logs:
                with self.assertRaises(HTTPException) as caught:
                    await main.ai_look(LookRequest(prompt="x"))
                self.assertEqual(caught.exception.detail, {"reason": reason})
                self.assertNotIn(KEY, "".join(logs.output))

    async def test_no_connection_and_mistyped_key(self):
        with self.env(ANTHROPIC_API_KEY=KEY, ANTHROPIC_BASE_URL="http://127.0.0.1:9"), self.assertRaises(AIError) as caught:
            await plan_look(LookRequest(prompt="x"))
        self.assertEqual(caught.exception.reason, "offline")
        with self.env(ANTHROPIC_API_KEY="sk-“quoted”"), self.assertRaises(AIError) as caught:
            await plan_look(LookRequest(prompt="x"))
        self.assertEqual(caught.exception.reason, "key")


if __name__ == "__main__":
    unittest.main()
