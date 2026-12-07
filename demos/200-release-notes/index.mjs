// L200 — Release Notes Writer
// Concepts: CopilotClient lifecycle, sessions, system message, streaming, multi-turn context.
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { CopilotClient, approveAll } from "@github/copilot-sdk";

const args = process.argv.slice(2);
const flag = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
};

// Input: commits from a real repo (--repo <path> [--since <ref>]) or the bundled sample.
async function loadCommits() {
    const repo = flag("--repo");
    if (repo) {
        const range = flag("--since") ? [`${flag("--since")}..HEAD`] : ["-n", "40"];
        return execFileSync("git", ["-C", repo, "--no-pager", "log", "--pretty=format:%h %s (%an)", ...range], {
            encoding: "utf8",
        });
    }
    return readFile(new URL("./sample-commits.txt", import.meta.url), "utf8");
}

async function streamTurn(session, prompt) {
    const done = new Promise((resolve) => {
        const offDelta = session.on("assistant.message_delta", (e) => process.stdout.write(e.data.deltaContent));
        const offIdle = session.on("session.idle", () => {
            offDelta();
            offIdle();
            resolve();
        });
    });
    await session.send({ prompt });
    await done;
    process.stdout.write("\n");
}

const commits = await loadCommits();
const version = flag("--version") ?? "v2.4.0";

const client = new CopilotClient();
await client.start();

try {
    const session = await client.createSession({
        model: flag("--model"), // undefined => runtime default model
        streaming: true,
        onPermissionRequest: approveAll,
        availableTools: [], // pure text generation; no file/shell tools needed
        systemMessage: {
            content: [
                "You are a release manager writing customer-facing release notes.",
                "Group changes under: ✨ Features, 🐛 Fixes, ⚡ Performance, 🔒 Security, 🧹 Maintenance.",
                "Drop chore/CI noise unless user-visible. Use concise, benefit-oriented bullets in Markdown.",
            ].join("\n"),
        },
    });

    console.log(`\n=== Release notes for ${version} ===\n`);
    await streamTurn(session, `Write release notes for ${version} from these commits:\n\n${commits}`);

    // Same session => the model remembers the notes it just wrote.
    console.log("\n=== Follow-up: social post ===\n");
    await streamTurn(session, "Now turn those notes into a 280-character announcement post with 2 hashtags.");

    await session.disconnect();
} finally {
    await client.stop();
}
