// L300 — Support Ticket Triage Agent
// Concepts: custom tools (defineTool + Zod), tool allow-listing, permission policy,
// lifecycle hooks (audit + PII redaction), structured output validated with Zod.
import { mkdir, writeFile } from "node:fs/promises";
import { z } from "zod";
import { CopilotClient, defineTool } from "@github/copilot-sdk";
import { customers, orders, knowledgeBase, tickets } from "./data.mjs";

const model = process.argv.includes("--model") ? process.argv[process.argv.indexOf("--model") + 1] : undefined;
const outDir = new URL("./output/", import.meta.url);
const escalations = [];
const audit = [];

// ---- 1. Custom tools: the ONLY way the agent can reach our systems ----------
const tools = [
    defineTool("lookup_customer", {
        description: "Get a customer's plan, SLA hours, ARR and region by customer id.",
        parameters: z.object({ customerId: z.string() }),
        handler: async ({ customerId }) => customers[customerId] ?? { error: `Unknown customer ${customerId}` },
    }),
    defineTool("get_order_status", {
        description: "Get the current status of an order by order id (e.g. ORD-12345).",
        parameters: z.object({ orderId: z.string() }),
        handler: async ({ orderId }) => orders[orderId] ?? { error: `Order ${orderId} not found` },
    }),
    defineTool("search_kb", {
        description: "Search the support knowledge base. Returns matching article ids and titles.",
        parameters: z.object({ query: z.string().describe("A few keywords") }),
        handler: async ({ query }) => {
            const words = query.toLowerCase().split(/\W+/);
            return knowledgeBase.filter((a) => a.tags.some((t) => words.includes(t))).slice(0, 3);
        },
    }),
    defineTool("escalate_to_human", {
        description: "Page the on-call human team. Use ONLY for P1 incidents or legal/privacy requests.",
        parameters: z.object({
            ticketId: z.string(),
            team: z.enum(["billing-oncall", "privacy-legal", "engineering-oncall"]),
            reason: z.string(),
        }),
        handler: async (input) => {
            escalations.push({ ...input, at: new Date().toISOString() });
            return { paged: true, team: input.team };
        },
    }),
];

// ---- 2. Structured output contract -----------------------------------------
const Triage = z.object({
    ticketId: z.string(),
    priority: z.enum(["P1", "P2", "P3", "P4"]),
    category: z.enum(["billing", "shipping", "privacy", "technical", "other"]),
    sentiment: z.enum(["angry", "frustrated", "neutral", "positive"]),
    slaDueInHours: z.number().nullable(),
    kbArticles: z.array(z.string()).describe("Article ids (e.g. KB-204) returned by search_kb that are relevant"),
    escalated: z.boolean(),
});

// ---- 3. Guardrails ------------------------------------------------------------
const CARD = /\b(?:\d[ -]?){13,16}\b/g;
const redact = (text) => text.replace(CARD, "[REDACTED-PAN]");

const permissionPolicy = (request) => {
    // Only our own tools may run. Shell, file writes, URL fetches etc. are refused.
    if (request.kind === "custom-tool") return { kind: "approve-once" };
    return { kind: "reject", feedback: `Tool kind '${request.kind}' is not permitted for support agents.` };
};

const hooks = {
    onUserPromptSubmitted: async ({ prompt }) => ({ modifiedPrompt: redact(prompt) }), // PII never reaches the model
    onPreToolUse: async ({ toolName, toolArgs }) => {
        audit.push({ at: new Date().toISOString(), toolName, toolArgs });
        console.log(`   🔧 ${toolName}(${JSON.stringify(toolArgs)})`);
        return { permissionDecision: "allow" };
    },
};

// ---- 4. Run --------------------------------------------------------------------
const client = new CopilotClient();
await client.start();

const results = [];
try {
    for (const ticket of tickets) {
        console.log(`\n🎫 ${ticket.id}: ${ticket.subject}`);
        const session = await client.createSession({
            model,
            tools,
            hooks,
            onPermissionRequest: permissionPolicy,
            availableTools: tools.map((t) => t.name), // hide all built-in tools
            systemMessage: {
                content: [
                    "You are a Tier-1 support triage agent.",
                    "ALWAYS: look up the customer, check any referenced order, and search the KB before deciding.",
                    "Priority: P1 = revenue-blocking for Enterprise; P2 = degraded for paid plans; P3 = how-to; P4 = free-plan/low impact.",
                    "slaDueInHours = the customer's SLA hours (null if none).",
                    "Escalate via escalate_to_human for P1 incidents and for any GDPR/privacy/legal request.",
                    "Never repeat payment card numbers or internal ARR in the customer reply.",
                    "kbArticles = the relevant ids returned by search_kb.",
                ].join("\n"),
            },
        });

        const reply = await session.sendAndWait(
            {
                prompt: `Triage this ticket.\nticketId: ${ticket.id}\ncustomerId: ${ticket.customerId}\nsubject: ${ticket.subject}\nbody: ${ticket.body}`,
                responseSchema: Triage,
            },
            180_000,
        );
        const parsed = Triage.safeParse(JSON.parse(reply?.data.content ?? "{}"));
        if (!parsed.success) {
            console.error(`   ❌ Invalid triage output: ${parsed.error.message}`);
            await session.disconnect();
            continue;
        }

        // Turn 2 (same session, keeps tool results in context): free-text customer reply.
        const draft = await session.sendAndWait(
            {
                prompt: "Now write the reply the customer will receive: 2-5 empathetic sentences, reference the KB article titles if helpful, state next steps. Plain text only, no internal data (ARR, SLA hours, team names).",
            },
            120_000,
        );
        await session.disconnect();

        const t = { ...parsed.data, draftReply: draft?.data.content?.trim() ?? "" };
        results.push(t);
        console.log(`   ➜ ${t.priority} | ${t.category} | ${t.sentiment} | SLA ${t.slaDueInHours ?? "-"}h | KB ${t.kbArticles.join(",") || "-"} | escalated=${t.escalated}`);
    }
} finally {
    await client.stop();
}

await mkdir(outDir, { recursive: true });
await writeFile(new URL("triage.json", outDir), JSON.stringify(results, null, 2));
await writeFile(new URL("audit-log.json", outDir), JSON.stringify({ audit, escalations }, null, 2));

console.log("\n📊 Queue (sorted by priority)");
for (const r of results) console.log(`\n✉️  ${r.ticketId}: ${r.draftReply}`);
console.log();
console.table(results.sort((a, b) => a.priority.localeCompare(b.priority)).map(({ draftReply, ...row }) => row));
console.log(`\nEscalations paged: ${escalations.length}. Full results in demos/300-support-triage/output/`);
