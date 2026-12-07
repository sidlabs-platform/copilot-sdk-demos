# GitHub Copilot SDK — Use-Case Demos (L200 · L300 · L500)

Three runnable Node.js demos of the [GitHub Copilot SDK](https://www.npmjs.com/package/@github/copilot-sdk) (`@github/copilot-sdk`), each building on the previous level.

| Level | Demo | Use case | Key SDK features |
|---|---|---|---|
| **200** | [Release Notes Writer](demos/200-release-notes/) | Turn git commits into customer-facing release notes + a social post | Client/session lifecycle, system message, streaming, multi-turn |
| **300** | [Support Ticket Triage Agent](demos/300-support-triage/) | Triage a ticket queue against back-office systems and draft replies | Custom tools (`defineTool` + Zod), tool allow-list, permission policy, hooks (PII redaction, audit), structured output |
| **500** | [Multi-Agent Code Review Pipeline](demos/500-code-review-pipeline/) | Parallel specialist reviewers → verifying lead reviewer → sandboxed auto-fix → CI gate | Multi-session orchestration, agent-to-agent contracts, 3-layer guardrails, human-in-the-loop, telemetry, retries |

## Prerequisites

- **Node.js** `>= 20.19` (or `>= 22.12`)
- A **GitHub Copilot** subscription (Individual, Business or Enterprise; org policy must allow Copilot CLI)
- Signed in once with the Copilot CLI so the SDK can reuse your credentials:
  ```bash
  npm install -g @github/copilot
  copilot                          # then run /login
  ```
  Alternatively export a token: `export GITHUB_TOKEN=<token with Copilot access>`.

The SDK ships the Copilot runtime as a platform-specific optional dependency, so nothing else needs to be downloaded. Set `COPILOT_CLI_PATH` to use an existing CLI install instead.

## Quick start

```bash
git clone https://github.com/sidlabs-platform/copilot-sdk-demos.git
cd copilot-sdk-demos
npm install

npm run demo:200   # ~30 s
npm run demo:300   # ~1–2 min
npm run demo:500   # ~2–3 min  (add `-- --fix --yes` for the auto-fix phase)
```

Pass options after `--`, e.g. `npm run demo:200 -- --repo ../my-service --model gpt-5`. Every demo accepts `--model`; omit it to use the runtime default. Each demo's README lists its options and expected output.

## Repository layout

```
demos/
├── 200-release-notes/        index.mjs, sample-commits.txt
├── 300-support-triage/       index.mjs, data.mjs (mock CRM/orders/KB)
└── 500-code-review-pipeline/ index.mjs, sample-app/ (intentionally vulnerable)
```

Generated files go to each demo's `output/` folder (git-ignored).

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Not authenticated` / 401 | Run `copilot` and `/login`, or set `GITHUB_TOKEN` |
| `400 ... schema ... not supported` | Some providers reject JSON-Schema keywords (e.g. integer `min/max`); keep Zod schemas simple |
| Model not available | Run without `--model`, or pick one enabled for your account/org |
| L500 fixer skipped | Non-interactive shell — add `--yes` |

> ⚠️ `demos/500-code-review-pipeline/sample-app` contains deliberately insecure code for demonstration. Never deploy it.
