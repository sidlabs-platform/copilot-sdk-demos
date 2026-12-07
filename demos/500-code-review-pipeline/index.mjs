// L500 — Multi-Agent Secure Code Review Pipeline
// Concepts: parallel specialist sessions (fan-out), a lead-reviewer session that verifies and
// merges findings (fan-in), structured output contracts, defence-in-depth guardrails
// (tool allow-list + path-jail hook + permission policy), per-agent telemetry, retries/timeouts,
// human-in-the-loop approval for autonomous fixes, and a CI exit-code gate.
import { cp, mkdir, realpath, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { CopilotClient } from "@github/copilot-sdk";

// ---------------------------------------------------------------- CLI options
const argv = process.argv.slice(2);
const opt = (n, d) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : d);
const here = path.dirname(fileURLToPath(import.meta.url));
const target = await realpath(path.resolve(opt("--target", path.join(here, "sample-app"))));
const outDir = path.join(here, "output");
const model = opt("--model");
const FIX = argv.includes("--fix");
const AUTO_YES = argv.includes("--yes");
const CI = argv.includes("--ci");
const TIMEOUT_MS = Number(opt("--timeout", 300)) * 1000;

// --------------------------------------------------------------- Contracts
const Severity = z.enum(["critical", "high", "medium", "low"]);
const Finding = z.object({
    title: z.string(),
    severity: Severity,
    file: z.string().describe("Path relative to the repository root"),
    line: z.number().nullable().describe("1-based line number, or null"),
    evidence: z.string().describe("The offending code snippet"),
    recommendation: z.string(),
});
const SpecialistReport = z.object({ findings: z.array(Finding) });
const FinalReport = z.object({
    verdict: z.enum(["approve", "approve_with_comments", "block"]),
    summary: z.string(),
    findings: z.array(
        Finding.extend({
            id: z.string().describe("Stable id like SEC-1, PERF-1, MAINT-1"),
            category: z.enum(["security", "performance", "maintainability"]),
            reportedBy: z.array(z.string()),
        }),
    ),
    rejectedAsFalsePositive: z.array(z.object({ title: z.string(), reason: z.string() })),
});

// --------------------------------------------------------------- Specialists
const SPECIALISTS = [
    {
        name: "security",
        brief: "Application security reviewer (OWASP Top 10, CWE). Look for injection, RCE, path traversal, XSS, hard-coded secrets/credentials, insecure crypto, vulnerable dependency versions.",
    },
    {
        name: "performance",
        brief: "Performance engineer. Look for N+1 queries, synchronous I/O on hot paths, catastrophic-backtracking regexes (ReDoS), O(n^2) loops, missing caching/pooling.",
    },
    {
        name: "maintainability",
        brief: "Senior maintainer. Look for unclear naming, dead/unused code, missing error handling, magic values, config that should be externalised, missing input validation.",
    },
];

// --------------------------------------------------------------- Guardrails
const READ_ONLY_TOOLS = ["view", "grep", "glob"];

// Layer 2: path jail — deny any tool call that touches a path outside `root`.
function pathJailHook(root, agent, telemetry) {
    return {
        onPreToolUse: async ({ toolName, toolArgs = {} }) => {
            telemetry.toolCalls++;
            const raw = [toolArgs.path, toolArgs.paths, toolArgs.file].flat().filter((p) => typeof p === "string");
            const escaped = raw.find((p) => {
                const abs = path.resolve(root, p);
                return abs !== root && !abs.startsWith(root + path.sep);
            });
            if (escaped) {
                telemetry.blocked++;
                console.log(`   🛡️  [${agent}] blocked ${toolName} → ${escaped}`);
                return { permissionDecision: "deny", permissionDecisionReason: `Access outside ${root} is forbidden.` };
            }
            return { permissionDecision: "allow" };
        },
    };
}

// Layer 3: permission policy — reviewers may only read; the fixer may write only inside its sandbox.
function permissionPolicy({ allowWritesUnder } = {}) {
    return (req) => {
        if (req.kind === "read") return { kind: "approve-once" };
        if (req.kind === "write" && allowWritesUnder) {
            const file = path.resolve(allowWritesUnder, req.resolvedPath ?? req.fileName);
            if (file.startsWith(allowWritesUnder + path.sep)) return { kind: "approve-once" };
        }
        return { kind: "reject", feedback: `'${req.kind}' is not permitted for this agent.` };
    };
}

// --------------------------------------------------------------- Helpers
function track(session, telemetry) {
    session.on("assistant.usage", (e) => {
        telemetry.inputTokens += e.data.inputTokens ?? 0;
        telemetry.outputTokens += e.data.outputTokens ?? 0;
        telemetry.model = e.data.model;
    });
}

async function withRetry(label, fn, attempts = 3) {
    for (let i = 1; ; i++) {
        try {
            return await fn();
        } catch (err) {
            if (i >= attempts) throw err;
            console.log(`   ↻ ${label} failed (${err.message}); retrying ${i}/${attempts - 1}`);
        }
    }
}

async function runAgent(client, { name, root, systemPrompt, prompt, schema, tools, policy, validate }) {
    const telemetry = { agent: name, toolCalls: 0, blocked: 0, inputTokens: 0, outputTokens: 0, model: "", ms: 0 };
    const started = Date.now();
    const result = await withRetry(name, async () => {
        const session = await client.createSession({
            model,
            workingDirectory: root,
            availableTools: tools, // Layer 1: allow-list
            hooks: pathJailHook(root, name, telemetry),
            onPermissionRequest: policy,
            systemMessage: { content: systemPrompt },
        });
        track(session, telemetry);
        try {
            const msg = await session.sendAndWait({ prompt, responseSchema: schema }, TIMEOUT_MS);
            if (!schema) return msg?.data.content ?? "";
            const parsed = schema.parse(JSON.parse(msg?.data.content ?? "{}"));
            validate?.(parsed); // semantic checks beyond the schema; throwing triggers a retry
            return parsed;
        } finally {
            await session.disconnect();
        }
    });
    telemetry.ms = Date.now() - started;
    return { result, telemetry };
}

const confirm = async (question) => {
    if (AUTO_YES) return true;
    if (!process.stdin.isTTY) return false;
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(`${question} [y/N] `);
    rl.close();
    return /^y(es)?$/i.test(answer.trim());
};

// --------------------------------------------------------------- Pipeline
console.log(`\n🔍 Reviewing ${target}\n`);
const client = new CopilotClient();
await client.start();
const telemetryRows = [];
let final;

try {
    // Phase 1 — fan-out: specialists review in parallel, isolated sessions.
    console.log("Phase 1 ▸ specialists (parallel)");
    const settled = await Promise.allSettled(
        SPECIALISTS.map((s) =>
            runAgent(client, {
                name: s.name,
                root: target,
                tools: READ_ONLY_TOOLS,
                policy: permissionPolicy(),
                schema: SpecialistReport,
                systemPrompt: `You are a ${s.brief}\nOnly report issues in your specialty. Every finding must cite a real file and code snippet you have viewed. Do not speculate.`,
                prompt: "Review every source file in this repository (use glob, then view). Return your findings.",
            }),
        ),
    );

    const specialistFindings = {};
    settled.forEach((r, i) => {
        const name = SPECIALISTS[i].name;
        if (r.status === "fulfilled") {
            specialistFindings[name] = r.value.result.findings;
            telemetryRows.push(r.value.telemetry);
            console.log(`   ✔ ${name}: ${r.value.result.findings.length} findings`);
        } else {
            console.log(`   ✖ ${name} failed: ${r.reason?.message} (continuing with partial results)`);
        }
    });
    if (Object.keys(specialistFindings).length === 0) throw new Error("All specialists failed.");

    // Phase 2 — fan-in: lead reviewer verifies against source, de-duplicates, decides.
    console.log("\nPhase 2 ▸ lead reviewer (verify, dedupe, verdict)");
    const lead = await runAgent(client, {
        name: "lead-reviewer",
        root: target,
        tools: READ_ONLY_TOOLS,
        policy: permissionPolicy(),
        schema: FinalReport,
        systemPrompt: [
            "You are the lead reviewer merging reports from specialist agents.",
            "Open the cited files to VERIFY each finding. Drop false positives (list them with a reason).",
            "Merge duplicates (keep every reporter in reportedBy). Recalibrate severity consistently.",
            "Verdict: block if any critical or high security finding remains; approve_with_comments if only medium/low; else approve.",
        ].join("\n"),
        prompt: `Specialist findings (JSON):\n${JSON.stringify(specialistFindings, null, 2)}\n\nReturn the complete report: a non-empty summary and every verified finding.`,
        validate: (r) => {
            if (!r.summary.trim()) throw new Error("lead report has an empty summary");
            if (r.findings.length === 0 && r.rejectedAsFalsePositive.length === 0)
                throw new Error("lead report dropped every finding without explanation");
        },
    });
    final = lead.result;
    telemetryRows.push(lead.telemetry);

    // Phase 3 — optional autonomous fix, gated by a human, sandboxed to a copy.
    const toFix = final.findings.filter((f) => ["critical", "high"].includes(f.severity));
    if (FIX && toFix.length) {
        console.log(`\nPhase 3 ▸ fixer (${toFix.length} critical/high findings)`);
        toFix.forEach((f) => console.log(`   • [${f.severity}] ${f.id} ${f.title} (${f.file})`));
        if (await confirm("Allow the fixer agent to patch a sandboxed copy?")) {
            const sandbox = path.join(outDir, "patched");
            await rm(sandbox, { recursive: true, force: true });
            await mkdir(outDir, { recursive: true });
            await cp(target, sandbox, { recursive: true, filter: (src) => !src.includes("node_modules") });
            const sandboxReal = await realpath(sandbox);
            const fixer = await runAgent(client, {
                name: "fixer",
                root: sandboxReal,
                tools: [...READ_ONLY_TOOLS, "edit", "create"],
                policy: permissionPolicy({ allowWritesUnder: sandboxReal }),
                systemPrompt: "You are a careful engineer. Apply minimal, idiomatic fixes. Do not refactor unrelated code. Read secrets from process.env.",
                prompt: `Fix these findings in place, then summarise each change in one line:\n${JSON.stringify(toFix, null, 2)}`,
            });
            telemetryRows.push(fixer.telemetry);
            console.log(`\n${fixer.result}\n`);
            try {
                execFileSync("git", ["--no-pager", "diff", "--no-index", "--stat", target, sandboxReal], { stdio: "inherit" });
            } catch {
                /* git diff --no-index exits 1 when files differ */
            }
            console.log(`   Patched copy: ${path.relative(process.cwd(), sandboxReal)}`);
        } else {
            console.log("   Skipped (not approved). Use --yes to auto-approve in non-interactive runs.");
        }
    }
} finally {
    await client.stop();
}

// --------------------------------------------------------------- Report
const icon = { critical: "🟥", high: "🟧", medium: "🟨", low: "🟩" };
const md = [
    `# Code review report`,
    ``,
    `**Target:** \`${target}\`  `,
    `**Verdict:** \`${final.verdict}\``,
    ``,
    final.summary,
    ``,
    `| ID | Sev | Category | Location | Finding | Reported by |`,
    `|---|---|---|---|---|---|`,
    ...final.findings.map(
        (f) => `| ${f.id} | ${icon[f.severity]} ${f.severity} | ${f.category} | \`${f.file}${f.line ? `:${f.line}` : ""}\` | ${f.title} — ${f.recommendation} | ${f.reportedBy.join(", ")} |`,
    ),
    ``,
    `## Rejected as false positives`,
    ...(final.rejectedAsFalsePositive.length ? final.rejectedAsFalsePositive.map((r) => `- **${r.title}** — ${r.reason}`) : ["_None_"]),
    ``,
    `## Agent telemetry`,
    `| Agent | Model | Tool calls | Blocked | Input tok | Output tok | Time (s) |`,
    `|---|---|---|---|---|---|---|`,
    ...telemetryRows.map((t) => `| ${t.agent} | ${t.model} | ${t.toolCalls} | ${t.blocked} | ${t.inputTokens} | ${t.outputTokens} | ${(t.ms / 1000).toFixed(1)} |`),
].join("\n");

await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, "report.md"), md);
await writeFile(path.join(outDir, "report.json"), JSON.stringify(final, null, 2));

console.log(`\nVerdict: ${final.verdict.toUpperCase()}  (${final.findings.length} findings)`);
console.table(final.findings.map(({ id, severity, category, file, title }) => ({ id, severity, category, file, title })));
console.table(telemetryRows.map(({ agent, toolCalls, blocked, inputTokens, outputTokens, ms }) => ({ agent, toolCalls, blocked, inputTokens, outputTokens, seconds: +(ms / 1000).toFixed(1) })));
console.log(`Report: ${path.relative(process.cwd(), path.join(outDir, "report.md"))}`);

if (CI && final.verdict === "block") process.exit(2);
