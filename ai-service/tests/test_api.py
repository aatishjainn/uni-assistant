import os
os.environ["AI_SERVICE_TOKEN"] = "test-token"

from fastapi.testclient import TestClient
from app.main import app, get_provider
from app.providers.base import LLMProvider


class Fake(LLMProvider):
    reply = None  # tests can set a fixed reply

    async def generate(self, system, history, message, json_mode=False, model=None):
        return Fake.reply if Fake.reply is not None else f"echo:{message}"

    async def embed(self, texts):
        return [[0.0] * 768 for _ in texts]


app.dependency_overrides[get_provider] = lambda: Fake()
c = TestClient(app)
H = {"X-Service-Token": "test-token"}


def test_health_open():
    r = c.get("/ai/health")
    assert r.status_code == 200 and r.json()["provider"] == "ollama"


def test_requires_token():
    assert c.post("/ai/chat", json={"message": "hi"}).status_code == 401
    assert c.post("/ai/chat", json={"message": "hi"}, headers={"X-Service-Token": "x"}).status_code == 401


def test_chat_ok():
    r = c.post("/ai/chat", json={"message": "What is AI?", "mode": "detailed"}, headers=H)
    assert r.status_code == 200 and r.json()["answer"] == "echo:What is AI?"


def test_generate_mcq():
    r = c.post("/ai/generate", json={"type": "mcq", "topic": "DBMS", "count": 10}, headers=H)
    assert r.status_code == 200


def test_validation():
    assert c.post("/ai/chat", json={"message": ""}, headers=H).status_code == 422
    assert c.post("/ai/generate", json={"type": "hack", "topic": "x"}, headers=H).status_code == 422


INTENTS = [{"name": "student_attendance", "description": "own attendance"},
           {"name": "general_education", "description": "general"}]


def classify(reply, message="my attendance"):
    Fake.reply = reply
    try:
        return c.post("/ai/classify", json={"message": message, "intents": INTENTS}, headers=H)
    finally:
        Fake.reply = None


def test_classify_ok():
    r = classify('{"intent": "student_attendance", "about_other_person": false, "day": null}')
    assert r.status_code == 200 and r.json()["intent"] == "student_attendance"


def test_classify_other_person_flag():
    r = classify('{"intent": "student_attendance", "about_other_person": true, "day": "today"}')
    assert r.json()["about_other_person"] is True and r.json()["day"] == "today"


def test_classify_garbage_becomes_unclear():
    assert classify("I am not JSON").json()["intent"] == "unclear"
    assert classify("[1,2,3]").json()["intent"] == "unclear"


def test_classify_unknown_intent_becomes_unclear():
    assert classify('{"intent": "delete_everything"}').json()["intent"] == "unclear"
    assert classify('{"intent": "student_attendance", "day": "../etc"}').json()["day"] is None


def test_classify_needs_token():
    assert c.post("/ai/classify", json={"message": "x", "intents": INTENTS}).status_code == 401


def test_answer_ok():
    r = c.post("/ai/answer", headers=H, json={"message": "my attendance?", "data": {"overall_percentage": 90},
                                               "user": {"first_name": "Riya", "role": "student"}})
    assert r.status_code == 200 and "answer" in r.json()


def test_long_history_item_accepted():
    r = c.post("/ai/chat", headers=H, json={"message": "and an example?",
               "history": [{"role": "assistant", "content": "x" * 6000}]})
    assert r.status_code == 200


# ---- Ollama provider tests (no network: httpx MockTransport stubs Ollama HTTP API) ----
import asyncio
import json
import httpx
import pytest
from app.providers.ollama import OllamaProvider
from app.config import settings


def test_ollama_generate_chat_and_json_mode():
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append((request.url.path, json.loads(request.content)))
        return httpx.Response(200, json={"message": {"role": "assistant", "content": '{"intent": "general"}'}})

    p = OllamaProvider(transport=httpx.MockTransport(handler))
    old = (settings.ollama_chat_model, settings.ollama_classify_model, settings.ollama_num_ctx)
    settings.ollama_chat_model, settings.ollama_classify_model, settings.ollama_num_ctx = "mistral", "", 8192
    try:
        out = asyncio.run(p.generate("sys", [{"role": "user", "content": "prev"}], "hi", json_mode=True))
    finally:
        settings.ollama_chat_model, settings.ollama_classify_model, settings.ollama_num_ctx = old

    assert out == '{"intent": "general"}'
    path, body = seen[0]
    assert path == "/api/chat"
    assert body["model"] == "mistral"
    assert body["stream"] is False
    assert body["format"] == "json"
    assert body["options"]["num_ctx"] == 8192
    assert body["options"]["temperature"] == 0.0
    assert [m["role"] for m in body["messages"]] == ["system", "user", "user"]


def test_ollama_generate_model_override_and_classify_model():
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(json.loads(request.content))
        return httpx.Response(200, json={"message": {"role": "assistant", "content": "ok"}})

    p = OllamaProvider(transport=httpx.MockTransport(handler))
    old = (settings.ollama_chat_model, settings.ollama_classify_model)
    settings.ollama_chat_model, settings.ollama_classify_model = "mistral", "qwen2.5:3b"
    try:
        asyncio.run(p.generate("sys", [], "hi", json_mode=True))
        asyncio.run(p.generate("sys", [], "hi", json_mode=True, model="custom-agent"))
        asyncio.run(p.generate("sys", [], "hi", json_mode=False))
    finally:
        settings.ollama_chat_model, settings.ollama_classify_model = old

    assert [req["model"] for req in seen] == ["qwen2.5:3b", "custom-agent", "mistral"]
    assert "format" not in seen[2]


def test_ollama_embed_and_error_handling():
    def ok_handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content)
        assert request.url.path == "/api/embed"
        assert body["model"] == settings.ollama_embed_model
        return httpx.Response(200, json={"embeddings": [[0.1] * 768 for _ in body["input"]]})

    p = OllamaProvider(transport=httpx.MockTransport(ok_handler))
    vecs = asyncio.run(p.embed(["a", "b"]))
    assert len(vecs) == 2 and len(vecs[0]) == 768

    def bad_handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"error": "model not found"})

    p_err = OllamaProvider(transport=httpx.MockTransport(bad_handler))
    with pytest.raises(httpx.HTTPStatusError):
        asyncio.run(p_err.embed(["a"]))


def test_classify_place_params_are_cleaned():
    r = classify('{"intent": "student_attendance", "place": "  Computer Lab 1 ", "from_place": "library"}')
    assert r.json()["place"] == "Computer Lab 1" and r.json()["from_place"] == "library"
    r = classify('{"intent": "student_attendance", "place": 42, "from_place": "' + "x" * 500 + '"}')
    assert r.json()["place"] is None and len(r.json()["from_place"]) == 100
    r = classify('{"intent": "student_attendance", "place": "lab\\u0000\\n1"}')
    assert "\x00" not in r.json()["place"] and "\n" not in r.json()["place"]


def test_directions_prompt_forbids_invented_steps():
    from app.prompts import answer_system_prompt
    assert "never add steps" in answer_system_prompt("A", "student", "public_records")
