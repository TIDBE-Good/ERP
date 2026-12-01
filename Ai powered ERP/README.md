# Ai powered ERP — Master Prompt Pack

A ready-to-use build brief for an AI-native manufacturing ERP for Indian manufacturers. It merges your original product brief with the two architecture documents (Data Flow, RBAC & GST Compliance blueprint, and the Workflow & Pipeline Structure).

## What's inside

| File | Purpose |
|---|---|
| `MASTER_PROMPT.md` | The full specification: overview, stack, v1 features by module, v2 roadmap, roles and permissions, data model, state machines, events, posting rules, key flows, UX, edge cases, success criteria and the assumptions made. |
| `AGENTS.md` | A short list of rules the coding agent must never break (immutable ledger, server-side RBAC, AI drafts only, no hardcoded GST rules, and so on). Put it in the repo root; Claude Code, Cursor and Codex read it automatically. |
| `PROGRESS.md` | A phase-by-phase checklist with gates. The agent ticks items off and records decisions here across sessions. |

## How to use it

1. Create (or open) your project repo and copy all three files into its root.
2. Start your coding agent in that repo and say:
   > Read `MASTER_PROMPT.md`, `AGENTS.md` and `PROGRESS.md`. Do the first response described in §10.3, then start Phase 0.
3. In later sessions:
   > Continue from `PROGRESS.md`. Finish the current phase, run the tests, and update the checklist.
4. Before go-live, re-check every value in the `compliance_rules` table against the official GST, IRP and e-Way Bill portals. Section 11 of the master prompt lists the assumptions to review.

