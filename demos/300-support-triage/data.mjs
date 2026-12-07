// Mock back-office systems the agent can reach only through custom tools.
export const customers = {
    "cust-1001": { name: "Acme Corp", plan: "Enterprise", slaHours: 4, arr: 250000, region: "EU" },
    "cust-2002": { name: "Bright Labs", plan: "Team", slaHours: 24, arr: 12000, region: "US" },
    "cust-3003": { name: "Nova Retail", plan: "Free", slaHours: null, arr: 0, region: "APAC" },
};

export const orders = {
    "ORD-77812": { customerId: "cust-1001", status: "payment_failed", amount: 4800, updated: "2026-12-06T09:12:00Z" },
    "ORD-55120": { customerId: "cust-2002", status: "shipped", carrier: "DHL", eta: "2026-12-09" },
};

export const knowledgeBase = [
    { id: "KB-101", title: "Resetting SSO / SAML configuration", tags: ["sso", "saml", "login", "auth"] },
    { id: "KB-204", title: "Payment failed: retrying card authorisation", tags: ["payment", "billing", "card", "invoice"] },
    { id: "KB-310", title: "Tracking a shipped order", tags: ["shipping", "order", "tracking", "delivery"] },
    { id: "KB-415", title: "Exporting data under GDPR (DSAR)", tags: ["gdpr", "privacy", "export", "data"] },
];

export const tickets = [
    {
        id: "T-1",
        customerId: "cust-1001",
        subject: "URGENT: checkout broken, card charged?",
        body: "Our order ORD-77812 shows payment failed but finance says the card was charged. 200 users blocked from buying licences. Need this fixed today.",
    },
    {
        id: "T-2",
        customerId: "cust-2002",
        subject: "Where is my package",
        body: "Hi, order ORD-55120 was supposed to arrive yesterday. Can you share tracking? Thanks!",
    },
    {
        id: "T-3",
        customerId: "cust-3003",
        subject: "Delete all my data",
        body: "Under GDPR I want a copy of all data you hold about me and then delete my account. My card is 4111 1111 1111 1111 if you need to verify.",
    },
];
