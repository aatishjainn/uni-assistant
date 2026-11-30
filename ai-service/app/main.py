import json
import logging
import re
import secrets
from typing import Literal

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field

from .config import settings
from .prompts import (GENERATE_TEMPLATES, chat_system_prompt, BASE_RULES,
                      classify_system_prompt, answer_system_prompt, agent_system_prompt, agent_user_prompt)
from .ingest import IngestError, extract_and_chunk
from .providers.base import LLMProvider

log = logging.getLogger("ai-service")
app = FastAPI(title="University Smart Assistant - AI Service")

_provider: LLMProvider | None = None


def get_provider() -> LLMProvider:
    global _provider
    if _provider is None:
        if settings.llm_provider == "gemini":
            from .providers.gemini import GeminiProvider
            _provider = GeminiProvider()
        else:
            raise RuntimeError(f"Unknown LLM_PROVIDER: {settings.llm_provider}")
    return _provider


def require_service_token(x_service_token: str = Header(default="")) -> None:
    """Only the Express backend (which knows the secret) may call this service."""
    expected = settings.ai_service_token
    if not expected or not secrets.compare_digest(x_service_token, expected):
        raise HTTPException(status_code=401, detail="Unauthorized")


class HistoryItem(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=8000)  # assistant answers can be long


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=settings.max_message_chars)
    history: list[HistoryItem] = []
    mode: Literal["simple", "detailed"] = "simple"


class GenerateRequest(BaseModel):
    type: Literal["mcq", "assignment", "lesson_plan", "project_ideas", "interview_questions"]
    topic: str = Field(min_length=1, max_length=1000)
    count: int = Field(default=10, ge=1, le=30)
    difficulty: Literal["easy", "medium", "hard"] = "medium"


class EmbedRequest(BaseModel):
    texts: list[str] = Field(min_length=1, max_length=100)
    task: Literal["document", "query"] = "document"


async def _call(coro):
    try:
        return await coro
    except Exception:
        log.exception("LLM provider error")  # full detail in logs only
        raise HTTPException(status_code=503, detail="The AI model is busy or unavailable. Please try again.")


@app.get("/ai/health")
async def health():
    return {"status": "ok", "provider": settings.llm_provider}


@app.post("/ai/chat", dependencies=[Depends(require_service_token)])
async def chat(req: ChatRequest, provider: LLMProvider = Depends(get_provider)):
    history = [h.model_dump() for h in req.history[-settings.max_history_messages:]]
    answer = await _call(provider.generate(chat_system_prompt(req.mode), history, req.message))
    return {"answer": answer, "sources": []}


@app.post("/ai/generate", dependencies=[Depends(require_service_token)])
async def generate(req: GenerateRequest, provider: LLMProvider = Depends(get_provider)):
    prompt = GENERATE_TEMPLATES[req.type].format(
        count=req.count, topic=req.topic, difficulty=req.difficulty
    )
    answer = await _call(provider.generate(BASE_RULES, [], prompt))
    return {"answer": answer, "sources": []}


@app.post("/ai/embed", dependencies=[Depends(require_service_token)])
async def embed(req: EmbedRequest, provider: LLMProvider = Depends(get_provider)):
    vectors = await _call(provider.embed(req.texts, task=req.task))
    return {"embeddings": vectors}


DAYS = {"today", "tomorrow", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "week"}


class IntentInfo(BaseModel):
    name: str = Field(pattern=r"^[a-z_]{1,60}$")
    description: str = Field(max_length=300)


class ClassifyRequest(BaseModel):
    message: str = Field(min_length=1, max_length=settings.max_message_chars)
    recent: list[HistoryItem] = []
    intents: list[IntentInfo] = Field(min_length=1, max_length=30)


class UserContext(BaseModel):
    first_name: str = Field(max_length=60)
    role: str = Field(max_length=20)


class AnswerRequest(BaseModel):
    message: str = Field(min_length=1, max_length=settings.max_message_chars)
    history: list[HistoryItem] = []
    data: dict | list
    user: UserContext
    kind: Literal["personal", "public_records", "documents", "department_records", "department_people", "teacher_student_records"] = "personal"


def clean_place(value) -> str | None:
    """A place name is only ever used for matching, but still keep it short and free of control characters."""
    if not isinstance(value, str):
        return None
    text = "".join(ch for ch in value if ch.isprintable()).strip()
    return text[:100] or None


def parse_classification(text: str, valid: set[str]) -> dict:
    """Never trust model output: anything unexpected becomes 'unclear'."""
    fallback = {"intent": "unclear", "about_other_person": False, "day": None, "place": None, "from_place": None}
    cleaned = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        obj = json.loads(cleaned)
        if not isinstance(obj, dict):
            return fallback
    except Exception:
        return fallback
    intent = obj.get("intent")
    if intent not in valid:
        intent = "unclear"
    day = obj.get("day")
    return {
        "intent": intent,
        "about_other_person": obj.get("about_other_person") is True,
        "day": day if day in DAYS else None,
        "place": clean_place(obj.get("place")),
        "from_place": clean_place(obj.get("from_place")),
    }


@app.post("/ai/classify", dependencies=[Depends(require_service_token)])
async def classify(req: ClassifyRequest, provider: LLMProvider = Depends(get_provider)):
    recent = [h.model_dump() for h in req.recent[-4:]]
    text = await _call(provider.generate(classify_system_prompt(req.intents), recent, req.message, json_mode=True))
    return parse_classification(text, {i.name for i in req.intents})


@app.post("/ai/answer", dependencies=[Depends(require_service_token)])
async def answer(req: AnswerRequest, provider: LLMProvider = Depends(get_provider)):
    history = [h.model_dump() for h in req.history[-6:]]
    payload = json.dumps(req.data, default=str)[:20000]
    prompt = f"<data>\n{payload}\n</data>\n\nQuestion: {req.message}"
    text = await _call(provider.generate(answer_system_prompt(req.user.first_name, req.user.role, req.kind), history, prompt))
    return {"answer": text, "sources": []}


MAX_UPLOAD_BYTES = 15 * 1024 * 1024


@app.post("/ai/ingest", dependencies=[Depends(require_service_token)])
async def ingest(file: UploadFile = File(...), kind: Literal["pdf", "docx"] = Form(...),
                 provider: LLMProvider = Depends(get_provider)):
    """Extract text, split into chunks and (if possible) embed them. Storage is done by the Express backend."""
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File too large")
    try:
        chunks = extract_and_chunk(data, kind)
    except IngestError as e:
        raise HTTPException(status_code=422, detail=str(e))

    embeddings, embedding_error = None, None
    try:
        embeddings = []
        texts = [c["text"] for c in chunks]
        for i in range(0, len(texts), 40):
            embeddings.extend(await provider.embed(texts[i:i + 40], task="document"))
        if len(embeddings) != len(chunks):
            raise RuntimeError("embedding count mismatch")
    except Exception:
        log.exception("Embedding failed during ingest")   # text search still works without embeddings
        embeddings, embedding_error = None, "Embeddings unavailable (model quota or network). Keyword search only."

    return {
        "chunks": [{"index": c["index"], "text": c["text"], "page": c["page"],
                    "embedding": embeddings[i] if embeddings else None} for i, c in enumerate(chunks)],
        "embedding_error": embedding_error,
    }


# ---------------------------------------------------------------- agent planning step
class AgentToolDoc(BaseModel):
    name: str = Field(pattern=r"^[a-z_]{1,60}$")
    description: str = Field(max_length=400)
    args: str = Field(default="{}", max_length=400)


class Observation(BaseModel):
    tool: str = Field(max_length=60)
    args: dict = {}
    ok: bool = True
    result: dict | list | None = None
    error: str | None = Field(default=None, max_length=600)


class AgentStepRequest(BaseModel):
    question: str = Field(min_length=1, max_length=settings.max_message_chars)
    history: list[HistoryItem] = []
    tools: list[AgentToolDoc] = Field(max_length=30)
    observations: list[Observation] = Field(default=[], max_length=20)
    step: int = Field(ge=1, le=10)
    max_steps: int = Field(ge=1, le=10)
    force_final: bool = False
    hint: str | None = Field(default=None, max_length=600)
    user: UserContext


MAX_CALLS_PER_STEP = 3
TOOL_NAME = re.compile(r"^[a-z_]{1,60}$")


def parse_plan(text: str, force_final: bool) -> dict | None:
    """Turn the model's reply into a plan. Anything malformed returns None; the backend decides what happens next."""
    cleaned = text.strip().removeprefix("```json").removeprefix("```").removesuffix("```").strip()
    try:
        obj = json.loads(cleaned)
    except Exception:
        return None
    if not isinstance(obj, dict):
        return None
    thought = obj.get("thought")
    thought = thought.strip()[:300] if isinstance(thought, str) else ""
    final = obj.get("final")
    if isinstance(final, str) and final.strip():
        return {"thought": thought, "calls": [], "final": final.strip()[:12000]}
    if force_final:
        return None                       # told to answer, but did not
    calls = []
    for c in obj.get("calls") or []:
        if not isinstance(c, dict) or not isinstance(c.get("tool"), str) or not TOOL_NAME.match(c["tool"]):
            continue
        args = c.get("args") if isinstance(c.get("args"), dict) else {}
        calls.append({"tool": c["tool"], "args": args})
    if not calls:
        return None
    return {"thought": thought, "calls": calls[:MAX_CALLS_PER_STEP], "final": None}


@app.post("/ai/agent/step", dependencies=[Depends(require_service_token)])
async def agent_step(req: AgentStepRequest, provider: LLMProvider = Depends(get_provider)):
    system = agent_system_prompt(req.user.first_name, req.user.role, req.tools, req.step, req.max_steps, req.force_final)
    prompt = agent_user_prompt(req.question, req.history, req.observations, req.hint)
    text = await _call(provider.generate(system, [], prompt, json_mode=True, model=settings.gemini_agent_model or None))
    plan = parse_plan(text, req.force_final)
    if plan is None:
        raise HTTPException(status_code=502, detail="The planner returned an invalid plan")
    return plan
