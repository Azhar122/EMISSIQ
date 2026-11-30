# EMISSIQ — AI Methane Intelligence Platform

Full-stack prototype demonstrating one methane-management workflow end to end:
INGEST → DETECT → ATTRIBUTE → QUANTIFY → INVESTIGATE → PRIORITIZE → ACT → VERIFY.

All data is **simulated demonstration data**, clearly labelled throughout the UI.

## Stack

- `services/api/` — FastAPI + SQLAlchemy backend: sensor simulator, deterministic
  detection/attribution/quantification/priority/verification engines, AI
  investigator + copilot (Groq → Ollama → offline scripted fallback), REST API,
  WebSocket live feed.
- `apps/web/` — Next.js 14 (App Router) + TypeScript + Tailwind + Recharts
  frontend, English/Arabic (RTL) via next-intl.

## Quick start (Windows)

Double-click `start-local.bat` (or run `.\start-local.ps1`). First run creates the venv, installs dependencies and seeds a local SQLite database; seed data is refreshed automatically when older than 5 days (`-Reseed` forces it). Opens http://localhost:3000/en/dashboard, API docs at http://localhost:8000/docs. Close the two EMISSIQ windows to stop.

## Run it

**Backend** (Python 3.11+):
```bash
cd services/api
python -m venv .venv && .venv/Scripts/activate   # or source .venv/bin/activate
pip install -r requirements.txt
# DATABASE_URL in the repo-root .env defaults to local SQLite so this runs with
# no external services. Point it at Postgres (docker compose up, or Supabase)
# for the pgvector-backed retrieval path.
python -m emissiq.db.seed
uvicorn emissiq.main:app --reload --port 8000
```

**Frontend**:
```bash
cd apps/web
npm install
npm run dev
```

Open http://localhost:3000/en/dashboard (or `/ar/dashboard`).

## Console screens

Dashboard · Live Monitoring (3D twin with plume, drone, OGI camera, inspect-anything,
what-if release simulator, replay) · **Release Timeline** (intermittent-emitter
tracking) · **AI Investigator** (per-equipment analysis) · Methane Events · Priority
Center · Analytics (incl. per-source Pareto, hour-of-day, detection mix) · **ESG
Report** (repairs, methane avoided, where to check next) · Work Orders (table +
board) · Facilities · Data Sources. Plus a bell with a persistent alert feed and a
global "Ask EmissIQ" assistant.

The twin is driven by the backend: events, release history, WebSocket sensor/wind
ticks and demo stages are authoritative; a Gaussian plume model fills in sensor
values and plume geometry whenever the backend is not streaming. The release
simulator is a local what-if tool and never writes backend records.

## API additions

| Endpoint | Purpose |
|---|---|
| `GET /api/releases?days=&tag=` | release episodes + per-source pattern summary |
| `GET /api/releases/analytics?days=` | daily-by-source, Pareto, pattern mix, hour of day, detection mix |
| `GET /api/esg/report?period=ytd\|q4\|q3` | repairs, avoided methane, monthly series, where-to-check list |
| `GET /api/alerts` | persistent alert feed derived from stored records |
| `GET /api/economics` | gas value per kg and GWP, from backend settings |
| `POST /api/investigate/equipment/{tag}` | equipment-level investigation (Groq/Ollama, else rule engine) |

Release history is backfilled on startup if the `release_episodes` table is empty.
Events found by drone OGI (no fixed-sensor series, e.g. T-02) are verified by a
recorded OGI re-scan instead of a sensor replay.

Backend tests: `cd services/api && pytest`.

## Demo

Press **Run Demo Event** in the top bar. It resets to baseline and replays the
Compressor C-03 seal-release scenario at Fahud: pressure anomaly → methane at
S3 → methane at S4 → event confirmed → source attributed → quantified →
prioritised → AI-investigated → action recommended. From the event page you can
then create a work order, mark the repair complete (which triggers an
automatic post-repair sensor replay and verification), and generate a report.

Set `GROQ_API_KEY` in `.env` for live AI investigation/copilot reasoning; with
no key the system runs an equivalent offline scripted investigator so the demo
never depends on network access.
