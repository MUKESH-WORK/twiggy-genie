# M6 Evaluation Suite (`evals/`)

Runs real end-to-end evaluations against **FastAPI + Streamable HTTP `/mcp` + PostgreSQL + Gemini**, verifying **actual PostgreSQL state** (not just LLM text).

## Run

```powershell
Set-Location D:\Twiggy
apps\api\.venv\Scripts\python.exe evals\run_eval.py --official-limit 26
```

Exports:
- `evals/results/latest.json` (full per-case trace, DB counts, violations, latency, cost)
- `evals/results/latest.md` (summary tables ready for `README.md`)
