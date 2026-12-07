# L300 — Support Ticket Triage Agent

An agent that triages a queue of support tickets by calling **your** back-office systems (customers, orders, knowledge base, paging) through custom tools, then returns a **schema-validated** triage decision and a draft reply for each ticket.

## What you'll learn

| SDK concept | Where |
|---|---|
| Custom tools with typed params | `defineTool(name, { parameters: z.object(...), handler })` |
| Tool allow-listing (hide built-ins) | `availableTools: tools.map(t => t.name)` |
| Permission policy | `onPermissionRequest` — approve `custom-tool`, reject everything else |
| Prompt rewriting / PII redaction | `hooks.onUserPromptSubmitted` → `modifiedPrompt` |
| Tool audit trail | `hooks.onPreToolUse` |
| Structured output | `sendAndWait({ responseSchema: Triage })` + `Triage.safeParse` |
| Multi-step in one session | turn 1 = structured triage, turn 2 = free-text customer reply |
| One session per work item | fresh `createSession` per ticket (no cross-ticket leakage) |

## Run

```bash
npm install
npm run demo:300
# or choose a model
npm run demo:300 -- --model claude-sonnet-4.5
```

## What happens

1. Each ticket in `data.mjs` opens a fresh session.
2. The card number in ticket **T-3** is redacted by the hook *before* the model sees it.
3. The agent calls `lookup_customer`, `get_order_status`, `search_kb` and, for P1/privacy cases, `escalate_to_human`.
4. Turn 1 returns JSON matching the `Triage` Zod schema; turn 2 (same session) drafts the customer reply.
5. Results land in `demos/300-support-triage/output/`:
   - `triage.json` — validated triage decisions + draft replies
   - `audit-log.json` — every tool call and every escalation

Expected: **T-1** → P1 billing, escalated to `billing-oncall`; **T-2** → P2/P3 shipping with KB-310; **T-3** → privacy, escalated to `privacy-legal`, no card number anywhere.

## Extend it

- Swap the mocks in `data.mjs` for real API calls (Zendesk, Salesforce, ServiceNow).
- Replace `escalate_to_human` with a PagerDuty / Teams webhook.
