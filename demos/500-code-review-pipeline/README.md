# L500 — Multi-Agent Secure Code Review Pipeline

A production-style agent pipeline that reviews a codebase with **three specialist agents in parallel**, has a **lead reviewer verify and merge** their findings, optionally lets a **fixer agent patch a sandboxed copy** behind a human approval gate, and emits a Markdown/JSON report with per-agent telemetry plus a CI exit code.

```
                ┌──────────── Phase 1: fan-out (Promise.allSettled) ────────────┐
 target repo ─► │ security agent │ performance agent │ maintainability agent    │  read-only tools
                └──────────────────────────────┬────────────────────────────────┘
                                               ▼  SpecialistReport (Zod)
                      Phase 2: lead reviewer — re-opens files, drops false
                      positives, dedupes, recalibrates severity, verdict
                                               ▼  FinalReport (Zod)
                      Phase 3 (--fix): human gate ─► fixer agent edits
                      output/patched/ only ─► git diff --stat
                                               ▼
                      output/report.md + report.json   (exit 2 on block with --ci)
```

## What you'll learn

| Concern | Technique |
|---|---|
| Orchestration | Independent sessions per role; parallel fan-out, fan-in to a judge |
| Contracts between agents | Zod schemas via `responseSchema`, validated with `.parse` |
| Resilience | Per-agent timeout, retry wrapper, `Promise.allSettled` for partial results |
| Defence in depth | **L1** `availableTools` allow-list → **L2** `onPreToolUse` path jail → **L3** `onPermissionRequest` (read-only; writes only inside sandbox) |
| Human in the loop | Interactive approval before any write (`--yes` for unattended runs) |
| Blast-radius control | Fixer works on a copy in `output/patched/`; source is never modified |
| Observability | `assistant.usage` tokens/model, tool-call and blocked-call counts, wall time |
| CI integration | `--ci` exits with code 2 when the verdict is `block` |

## Run

```bash
npm install

# Review the bundled, intentionally vulnerable sample app
npm run demo:500

# Review + autonomous fixes into a sandbox copy (asks for approval)
npm run demo:500 -- --fix

# Unattended: auto-approve, fail the build on a blocking verdict
npm run demo:500 -- --fix --yes --ci

# Review your own project
npm run demo:500 -- --target ../my-service --model claude-sonnet-4.5 --timeout 600
```

| Flag | Default | Meaning |
|---|---|---|
| `--target <dir>` | `./sample-app` | Repository to review |
| `--model <id>` | runtime default | Model for every agent |
| `--fix` | off | Run Phase 3 (fixer) for critical/high findings |
| `--yes` | off | Auto-approve the fixer (needed in non-TTY/CI) |
| `--ci` | off | `process.exit(2)` when verdict is `block` |
| `--timeout <sec>` | `300` | Per-agent timeout |

## Outputs (`demos/500-code-review-pipeline/output/`)

- `report.md` — verdict, findings table, rejected false positives, agent telemetry
- `report.json` — machine-readable `FinalReport`
- `patched/` — fixed copy of the target (only with `--fix`); compare with `git diff --no-index sample-app output/patched`

## Expected result on `sample-app`

Verdict **BLOCK** with ~12–16 findings, including RCE via `eval`, SQL injection, path traversal, hard-coded secrets/DB credentials, ReDoS regex, N+1 queries, sync I/O on the hot path, and cryptic naming. With `--fix`, the critical/high issues are patched in `output/patched/` while `sample-app/` remains untouched.

## Production notes

- Pin a `model` per role (e.g. a cheaper model for specialists, a stronger one for the lead).
- Feed `report.json` into PR comments or code-scanning (SARIF) in a GitHub Actions job.
- Use `--ci` in a workflow step to gate merges on the verdict.
