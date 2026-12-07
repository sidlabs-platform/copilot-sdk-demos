# L200 — Release Notes Writer

Turn a raw list of git commits into polished, customer-facing release notes, streamed token-by-token, then ask a follow-up in the same session.

## What you'll learn

| SDK concept | Where |
|---|---|
| `CopilotClient` start/stop lifecycle | `client.start()` / `client.stop()` |
| Creating a session | `client.createSession({...})` |
| Appending to the system prompt | `systemMessage.content` |
| Streaming output | `streaming: true` + `assistant.message_delta` |
| Detecting turn completion | `session.idle` event |
| Multi-turn memory | second `send()` on the same session |
| Restricting tools | `availableTools: []` (text-only) |

## Run

```bash
# from the repo root
npm install
npm run demo:200
```

Options:

```bash
# Use commits from any local git repo (last 40 commits)
npm run demo:200 -- --repo ../my-service

# Only commits since a tag, custom version label, specific model
npm run demo:200 -- --repo ../my-service --since v2.3.0 --version v2.4.0 --model gpt-5
```

## Expected output

Streaming Markdown release notes grouped into Features / Fixes / Performance / Security / Maintenance, followed by a short announcement post that references the notes the model just wrote.
