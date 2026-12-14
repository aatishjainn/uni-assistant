# University Smart Assistant (Uni-Assistant)

> **A privacy-first, role-aware institutional AI assistant and campus wayfinding system — powered locally or on a shared server via Ollama.**  
> Built with React 18, Node.js/Express, Python/FastAPI, PostgreSQL (`pgvector`), and Ollama.

[![React](https://img.shields.io/badge/Frontend-React%2018%20%7C%20Vite%20%7C%20TailwindCSS-blue.svg)](https://react.dev/)
[![Node.js](https://img.shields.io/badge/Backend-Node.js%20%7C%20Express-green.svg)](https://nodejs.org/)
[![FastAPI](https://img.shields.io/badge/AI%20Service-Python%20%7C%20FastAPI-009688.svg)](https://fastapi.tiangolo.com/)
[![PostgreSQL](https://img.shields.io/badge/Database-PostgreSQL%2016%20%7C%20pgvector-336791.svg)](https://github.com/pgvector/pgvector)
[![Ollama](https://img.shields.io/badge/LLM-Ollama%20(Local%20%2F%20Shared%20Server)-black.svg)](https://ollama.com/)

---

## Overview

**Uni-Assistant** is a full-stack university portal and conversational assistant for students, teachers, heads of department (HODs), administrators, applicants, and visitors. It combines relational academic records, campus indoor/outdoor navigation, and hybrid document RAG with a self-hosted Ollama LLM—requiring **no external LLM API keys**.

### Technical Documentation
- [**`ARCHITECTURE.md`**](ARCHITECTURE.md) — Subsystem walkthrough, hybrid RAG, and ReAct loop details.
- [**`SYSTEM_DESIGN.md`**](SYSTEM_DESIGN.md) — SRS, HLD, and LLD.
- [**`DATABASE.md`**](DATABASE.md) — Relational schema, data dictionary, and ER diagram.
- [**`SECURITY_REPORT.md`**](SECURITY_REPORT.md) — Zero-trust isolation and RBAC verification report.
- [**`postman_collection.json`**](postman_collection.json) — Ready-to-import API collection.

---

## Key Features

### 1. Dual-Mode AI Assistant (Local / Self-Hosted via Ollama)
- **Agent Mode (Default, Multi-Step ReAct Loop):** Plans tool calls, inspects observations, and verifies that numeric figures in its draft come from tool outputs (with one automatic self-repair pass). Displays step-by-step execution traces and verified document citations.
- **Standard Mode (Single-Turn Router + RAG):** Classifies user intent into database tools or hybrid document search and synthesizes grounded answers.
- **Study Material Generator:** Generates MCQs, assignments, lesson plans, project ideas, and interview questions.

### 2. Zero-Trust Privacy & Role-Based Access Control
- **Strict Role Scopes:** Enforced tool registries and portals for `student`, `teacher`, `hod`, `admin`, `applicant`, and `visitor`.
- **Server-Derived Identity:** User ID and role are resolved from verified JWTs and fresh PostgreSQL queries—never trusted from client input.
- **Deterministic Cross-User Guards:** Students, applicants, and visitors asking about other people are blocked before reaching the LLM; teachers are scoped to their assigned subjects/grading tasks; HODs are scoped strictly to their own department.

### 3. Hybrid Document Ingestion & RAG
- **Batch PDF & DOCX Upload:** Validates file headers via magic bytes, extracts text with page boundaries (`pypdf`, `python-docx`), and splits into overlapping 1,000-character chunks.
- **Hybrid Search with Reciprocal Rank Fusion (RRF):** Combines PostgreSQL full-text search (`tsvector`) with 768-dimensional `pgvector` cosine similarity (`nomic-embed-text`), gracefully falling back to keyword search if embeddings are unavailable.

### 4. Campus Wayfinding & Floor Plans
- **Dijkstra Shortest-Path Routing:** In-memory campus graph with multi-floor directions, step-free wheelchair accessibility routing (avoiding stairs), Leaflet map view, interactive SVG floor plans, and QR placard origin scanning.

### 5. Role Portals
- **Student / Applicant:** Personal attendance, timetable, exam schedule/syllabus, marks, online admissions, and status tracking.
- **Teacher:** Assigned exam grading (UI + CSV upload), weekly attendance sheets, and teaching timetables.
- **HOD:** Department overview, clash-checked timetable scheduler, exam & grading assignment, student/faculty lookup, and CSV/printable reports.
- **Admin:** User & role management, department/course/subject CRUD, knowledge-base document approval & re-indexing, admissions review, notices, FAQs, and analytics.

---

## System Architecture

```mermaid
flowchart TB
    subgraph Client ["Frontend (React 18 + Vite + Tailwind CSS)"]
        UI_Chat["Chat Interface\n(Agent Mode & Standard Mode)"]
        UI_Map["Campus Wayfinding\n(Leaflet + SVG Floor Plans)"]
        UI_Portals["Role Portals\n(Admin, HOD, Teacher, Applicant)"]
    end

    subgraph Backend ["Backend API (Node.js + Express)"]
        Gateway["Express Gateway\n(Helmet, CORS, Rate Limits)"]
        Auth["Auth & RBAC Middleware\n(JWT + DB Scoping)"]
        Orchestrator["Orchestrator & Guards"]
        Agent["ReAct Agent Runner\n(Zod Validation & Number Check)"]
        Campus["Campus Graph (Dijkstra)"]
        RAG["Hybrid RAG (RRF)"]
    end

    subgraph AI ["AI Microservice (Python + FastAPI)"]
        APIGateway["FastAPI Gateway\n(X-Service-Token)"]
        Ingest["PDF / DOCX Ingest & Chunking"]
        Provider["OllamaProvider\n(/api/chat & /api/embed)"]
    end

    subgraph LLM ["Ollama Runtime (Laptop or Shared Server)"]
        ChatModel["Chat / Agent Model\n(e.g. qwen2.5:3b / mistral / qwen2.5:7b)"]
        EmbedModel["Embedding Model\n(nomic-embed-text, 768-dim)"]
    end

    subgraph Storage ["Database & Storage"]
        DB[("PostgreSQL 16\nAcademic & Audit Tables")]
        Vector[("pgvector\n768-dim Vectors + tsvector")]
        Disk[("Local Storage\nUploaded PDFs / DOCXs")]
    end

    Client --> Gateway --> Auth
    Auth --> Orchestrator & Campus
    Orchestrator --> Agent & RAG & DB
    Agent --> RAG & DB
    Campus --> DB
    RAG --> Vector
    Gateway --> Disk
    Orchestrator & Agent & RAG & Gateway --> APIGateway
    APIGateway --> Ingest & Provider
    Provider -->|HTTP| ChatModel & EmbedModel
```

---

## Repository Layout

```text
uni-assistant/
├── ai-service/              # Python FastAPI microservice (Ollama integration)
│   ├── app/
│   │   ├── main.py          # /ai/* endpoints, schemas, and output parsers
│   │   ├── config.py        # Pydantic settings (Ollama URL, models, ctx, timeouts)
│   │   ├── ingest.py        # PDF/DOCX extraction and sentence-window chunking
│   │   ├── prompts.py       # System prompts for chat, classify, answer, and agent
│   │   └── providers/
│   │       ├── base.py      # LLMProvider abstract interface
│   │       └── ollama.py    # Async Ollama HTTP client (/api/chat, /api/embed)
│   └── tests/               # Pytest suite (mocked Ollama HTTP transport)
├── backend/                 # Node.js + Express API server
│   ├── src/
│   │   ├── app.js           # Express app, Helmet, CORS, rate limiters
│   │   ├── config.js        # Env config including configurable AI timeouts
│   │   ├── services/        # Orchestrator, agent loop, RAG retrieval, campus graph
│   │   └── tools/           # Role-scoped tool catalog
│   ├── scripts/             # migrate.js, seed.js, campusSeed.js, agentDemo.js
│   └── tests/               # Node test suite
├── db/migrations/           # PostgreSQL + pgvector SQL migrations (001–013)
├── frontend/                # React 18 + Vite + Tailwind CSS SPA
├── sample-docs/             # Sample university PDFs/DOCXs for RAG testing
└── tutorial-app/            # Standalone interactive tour app (no DB/Ollama needed)
```

---

## Quick Start

### Prerequisites
- [Ollama](https://ollama.com/) installed locally (or running on a reachable server)
- [Docker & Docker Compose](https://www.docker.com/) (for PostgreSQL + `pgvector`)
- [Node.js](https://nodejs.org/) v18+
- [Python](https://www.python.org/) 3.11+

### 1. Pull Ollama Models

Pull the chat model and the 768-dimensional embedding model:

```bash
ollama pull qwen2.5:3b
ollama pull nomic-embed-text
```

> **Model sizing tip:** `qwen2.5:3b` (~1.9 GB) fits inside a 4 GB GPU for fast local inference and reliable JSON tool calling. On a shared server with more VRAM, you can switch `OLLAMA_CHAT_MODEL` to `qwen2.5:7b` or `mistral` in `.env` with no code changes.

### 2. Configure Environment

```bash
cp .env.example .env
```

Review `.env` and set your database/auth secrets and Ollama settings:

```ini
DB_USER=uni_admin
DB_PASSWORD=your_secure_password
DB_NAME=uni_assistant
JWT_SECRET=replace_with_a_long_random_jwt_secret_key
AI_SERVICE_TOKEN=replace_with_a_long_random_service_token

# Ollama (local laptop or shared server)
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_CHAT_MODEL=qwen2.5:3b
OLLAMA_EMBED_MODEL=nomic-embed-text
OLLAMA_NUM_CTX=8192
OLLAMA_KEEP_ALIVE=15m
OLLAMA_TIMEOUT_SECONDS=120
EMBED_DIMENSIONS=768

# Express timeouts (tune for your hardware)
AI_TIMEOUT_MS=120000
AI_CLASSIFY_TIMEOUT_MS=60000
AI_AGENT_STEP_TIMEOUT_MS=90000
AGENT_TIMEOUT_MS=180000
```

### 3. Start PostgreSQL (`pgvector`)

```bash
docker compose up -d db
docker compose ps
```

### 4. Start the Python AI Microservice

```bash
cd ai-service
python -m venv .venv
# Linux/macOS: source .venv/bin/activate
# Windows:     .venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Verify health at [http://localhost:8000/ai/health](http://localhost:8000/ai/health).

### 5. Migrate, Seed, and Start the Backend

```bash
cd backend
npm install
npm run migrate
npm run seed
npm start
```

Backend runs at [http://localhost:4000](http://localhost:4000).

### 6. Start the Frontend

```bash
cd frontend
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

---

## Moving to a Shared Ollama Server

When moving Ollama off your laptop to a shared server:
1. Update `OLLAMA_BASE_URL` in `.env` (for example, `http://10.0.1.50:11434` or `http://ollama:11434`).
2. Optionally switch `OLLAMA_CHAT_MODEL` (e.g., `qwen2.5:7b` or `mistral`) and tighten Express timeout env vars (`AI_TIMEOUT_MS`, `AI_AGENT_STEP_TIMEOUT_MS`).
3. If you change `OLLAMA_EMBED_MODEL`, **re-index** existing knowledge-base documents from the Admin portal so stored `document_chunks` vectors match the new embedding space. *(Keep a 768-dim model like `nomic-embed-text` to avoid altering `vector(768)` in PostgreSQL.)*

---

## Demo Accounts

All seeded accounts use the password: `Password@123`

| Role | Email | Notes |
|---|---|---|
| `admin` | `admin@uni.test` | Full admin portal, RAG documents, admissions review |
| `hod` | `hod@uni.test` | Head of Cybersecurity / CS department |
| `hod` | `hod2@uni.test` | Head of Cloud / second department |
| `teacher` | `teacher@uni.test` | Faculty portal (marks, attendance, timetable) |
| `applicant` | `applicant@uni.test` | Online admissions portal |
| `student` | `student1@uni.test` | Student portal & chat assistant |
| `student` | `student2@uni.test` | Second student (for isolation testing) |

---

## Testing

- **AI Service (offline, mocked Ollama HTTP transport):**
  ```bash
  cd ai-service
  pytest -v
  ```
- **Backend (requires migrated & seeded PostgreSQL for integration suites; `hod_unit.test.js` runs standalone):**
  ```bash
  cd backend
  npm test
  ```
- **Frontend Production Build:**
  ```bash
  cd frontend
  npm run build
  ```
- **Live Agent CLI Demo:**
  ```bash
  cd backend
  node scripts/agentDemo.js student1@uni.test
  ```
