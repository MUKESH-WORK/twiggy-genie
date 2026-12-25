# Twiggy Genie — Python FastAPI Backend (`apps/api`)

Production backend built with **Python 3.12**, **FastAPI**, **Uvicorn**, **Pydantic v2**, **SQLAlchemy 2.x**, **Psycopg 3**, **bcrypt**, and the **official Python MCP SDK (`mcp==2.4.1`)**.

## Local Setup (using `uv`)

```bash
cd apps/api
uv venv .venv --python 3.12
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
```

## Run Server

```bash
.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 4000 --reload
```

Serves:
- REST API: `http://127.0.0.1:4000/api/*`
- Remote MCP (Streamable HTTP): `http://127.0.0.1:4000/mcp`
- Health: `http://127.0.0.1:4000/health` & `/health/live`

## Run Tests

```bash
.venv/Scripts/python.exe -m pytest app/tests -v
```

## Docker Build

```bash
docker build -t twiggy-genie-api apps/api
```
