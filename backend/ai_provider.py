"""One door to the AI model: Anthropic, OpenAI or a private Ollama server.

Every feature asks for JSON in a fixed shape and validates the answer itself. API keys stay on the
server: they are never logged, returned or put in an error. With a cloud provider only the words of a
request leave the server; photo details and previews need STUDIO_AI_SEND_PHOTOS=true.
"""
import json
import os
from typing import NamedTuple
from urllib.parse import urlsplit

import anthropic
import httpx
import openai

ANTHROPIC_MODEL = "claude-opus-5-6"
OPENAI_MODEL = "gpt-6.3-astra"
TIMEOUT = 120
MAX_TOKENS = 16000
# What both cloud services accept; limits such as "maximum" are explained in words and checked afterwards.
SCHEMA_KEYS = {"type", "enum", "const", "anyOf", "$ref", "description"}
LIMIT_KEYS = ("minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "pattern")


class Provider(NamedTuple):
    name: str
    model: str
    vision_model: str
    secret: str = ""
    url: str = ""

    def __repr__(self):
        return f"Provider({self.name}, {self.model})"


class AIError(RuntimeError):
    """A failed request. `reason` is a fixed word the interface can translate; no provider text is kept."""
    def __init__(self, reason):
        super().__init__(f"AI request failed: {reason}")
        self.reason = reason


def _env(name, default=""):
    return os.environ.get(name, "").strip() or default


def _anthropic():
    key, model = _env("ANTHROPIC_API_KEY"), _env("STUDIO_ANTHROPIC_MODEL", ANTHROPIC_MODEL)
    return Provider("anthropic", model, model, key) if key else None


def _openai():
    key, model = _env("OPENAI_API_KEY"), _env("STUDIO_OPENAI_MODEL", OPENAI_MODEL)
    return Provider("openai", model, model, key) if key else None


def _ollama():
    model = _env("STUDIO_OLLAMA_MODEL")
    url = _env("STUDIO_OLLAMA_URL", "http://ollama:11434").rstrip("/")
    try:
        parts = urlsplit(url)
    except ValueError:
        return None
    if not model or parts.scheme not in ("http", "https") or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment:
        return None
    return Provider("ollama", model, _env("STUDIO_OLLAMA_VISION_MODEL"), url=url)


PROVIDERS = {"anthropic": _anthropic, "openai": _openai, "ollama": _ollama}


def provider():
    """The provider for words, or None. STUDIO_AI_PROVIDER decides; otherwise the first one that is set up."""
    wanted = _env("STUDIO_AI_PROVIDER").lower()
    if wanted:
        return PROVIDERS[wanted]() if wanted in PROVIDERS else None
    return next((found for make in PROVIDERS.values() if (found := make())), None)


def photo_provider():
    """The provider that may also receive photo details (dates, captions, names), or None."""
    found = provider()
    allowed = found and (found.name == "ollama" or _env("STUDIO_AI_SEND_PHOTOS").lower() in ("true", "1", "yes", "on"))
    return found if allowed else None


def vision_provider():
    """The provider that may also receive small copies of photos, or None."""
    found = photo_provider()
    return found if found and found.vision_model else None


def strict_schema(node):
    """A JSON schema both cloud services accept: every field required, nothing extra, limits put in words."""
    result = {key: value for key, value in node.items() if key in SCHEMA_KEYS}
    if "$ref" in result:
        return {"$ref": result["$ref"]}
    limits = ", ".join(f"{key} {node[key]}" for key in LIMIT_KEYS if key in node)
    if limits:
        result["description"] = " ".join(filter(None, (result.get("description"), f"({limits})")))
    if "anyOf" in node:
        result["anyOf"] = [strict_schema(item) for item in node["anyOf"]]
    if "items" in node:
        result["items"] = strict_schema(node["items"])
    if "$defs" in node:
        result["$defs"] = {name: strict_schema(item) for name, item in node["$defs"].items()}
    if node.get("type") == "object":
        fields = node.get("properties", {})
        result |= {"properties": {name: strict_schema(item) for name, item in fields.items()},
                   "required": list(fields), "additionalProperties": False}
    return result


def _reason(error):
    """Sort a provider's error into a fixed word. Provider messages can quote part of a key, so none is kept."""
    status, code = getattr(error, "status_code", None), str(getattr(error, "code", "") or "")
    if status == 402 or code == "insufficient_quota" or status == 400 and "credit balance" in str(error).lower():
        return "credit"
    if status in (401, 403):
        return "key"
    if status == 404:
        return "model"
    if status == 429 or status == 529:
        return "busy"
    return "offline" if status is None or status >= 500 else "failed"


async def _ask_anthropic(found, model, system, text, schema, image):
    content = [{"type": "text", "text": text}]
    if image:
        content.insert(0, {"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": image}})
    # A request declined by the first model is passed on to another; the small models do not offer that.
    fallback = {} if "haiku" in model else {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
    async with anthropic.AsyncAnthropic(api_key=found.secret, timeout=TIMEOUT, max_retries=1) as client:
        answer = await client.beta.messages.create(
            model=model, max_tokens=MAX_TOKENS, system=system, messages=[{"role": "user", "content": content}],
            output_config={"format": {"type": "json_schema", "schema": strict_schema(schema)}}, **fallback)
    if answer.stop_reason != "end_turn":
        raise AIError("refused" if answer.stop_reason == "refusal" else "failed")
    return next((block.text for block in reversed(answer.content) if block.type == "text"), "")


async def _ask_openai(found, model, system, text, schema, image):
    content = [{"type": "input_text", "text": text}]
    if image:
        content.append({"type": "input_image", "image_url": "data:image/jpeg;base64," + image, "detail": "auto"})
    async with openai.AsyncOpenAI(api_key=found.secret, timeout=TIMEOUT, max_retries=1) as client:
        answer = await client.responses.create(
            model=model, instructions=system, input=[{"role": "user", "content": content}], store=False,
            max_output_tokens=MAX_TOKENS,
            text={"format": {"type": "json_schema", "name": "answer", "strict": True, "schema": strict_schema(schema)}})
    if any(part.type == "refusal" for item in answer.output if item.type == "message" for part in item.content):
        raise AIError("refused")
    if answer.status != "completed":
        raise AIError("failed")
    return answer.output_text


async def _ask_ollama(found, model, system, text, schema, image, temperature):
    message = {"role": "user", "content": text} | ({"images": [image]} if image else {})
    options = {} if temperature is None else {"options": {"temperature": temperature}}
    async with httpx.AsyncClient(timeout=TIMEOUT, follow_redirects=False) as client:
        response = await client.post(found.url + "/api/chat", json={"model": model, "stream": False, "format": schema,
            "messages": [{"role": "system", "content": system}, message], **options})
        response.raise_for_status()
        return response.json()["message"]["content"]


async def ask(found, system, data, schema, image=None, temperature=None):
    """Send instructions and data, get JSON text back. `temperature` only applies to Ollama."""
    if not found:
        raise AIError("setup")
    if not found.secret.isascii():
        raise AIError("key")
    text, model = json.dumps(data, ensure_ascii=False), found.vision_model if image else found.model
    try:
        if found.name == "anthropic":
            return await _ask_anthropic(found, model, system, text, schema, image)
        if found.name == "openai":
            return await _ask_openai(found, model, system, text, schema, image)
        return await _ask_ollama(found, model, system, text, schema, image, temperature)
    except (anthropic.APIError, openai.APIError) as error:
        raise AIError(_reason(error)) from None
    except httpx.HTTPStatusError as error:
        raise AIError("model" if error.response.status_code == 404 else "offline") from None
    except httpx.HTTPError:
        raise AIError("offline") from None
