import httpx

from ..config import settings
from .base import LLMProvider


class OllamaProvider(LLMProvider):
    """Local/remote Ollama HTTP provider using /api/chat and /api/embed."""

    def __init__(self, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._base_url = settings.ollama_base_url.rstrip("/")
        self._timeout = httpx.Timeout(settings.ollama_timeout_seconds, connect=10.0)
        self._transport = transport

    def _client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self._base_url,
            timeout=self._timeout,
            transport=self._transport,
        )

    def _select_model(self, json_mode: bool, model: str | None) -> str:
        if model:
            return model
        if json_mode and settings.ollama_classify_model:
            return settings.ollama_classify_model
        return settings.ollama_chat_model

    async def generate(
        self,
        system: str,
        history: list[dict],
        message: str,
        json_mode: bool = False,
        model: str | None = None,
    ) -> str:
        messages = [
            {"role": "system", "content": system},
            *({"role": h["role"], "content": h["content"]} for h in history),
            {"role": "user", "content": message},
        ]
        payload: dict = {
            "model": self._select_model(json_mode, model),
            "messages": messages,
            "stream": False,
            "keep_alive": settings.ollama_keep_alive,
            "options": {
                "num_ctx": settings.ollama_num_ctx,
                "temperature": 0.0 if json_mode else settings.ollama_temperature,
            },
        }
        if json_mode:
            payload["format"] = "json"

        async with self._client() as client:
            resp = await client.post("/api/chat", json=payload)
            resp.raise_for_status()
            data = resp.json()

        return (data.get("message") or {}).get("content") or ""

    async def embed(self, texts: list[str], task: str = "document") -> list[list[float]]:
        payload = {
            "model": settings.ollama_embed_model,
            "input": texts,
            "keep_alive": settings.ollama_keep_alive,
        }
        async with self._client() as client:
            resp = await client.post("/api/embed", json=payload)
            resp.raise_for_status()
            data = resp.json()

        embeddings = data.get("embeddings")
        if not isinstance(embeddings, list) or len(embeddings) != len(texts):
            raise RuntimeError("Ollama returned unexpected embeddings payload")
        return embeddings
