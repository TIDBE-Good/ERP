# ADR 0001: Front end first, with a local domain engine

- **Date:** 28-Nov-2026
- **Status:** Accepted (temporary; superseded once `apps/api` exists)

## Context
The repository held only the specification pack. The immediate requirement was a working, runnable ERP UI
started with `npm run dev`. The spec's stack needs Docker (Postgres, Redis, RabbitMQ, MinIO) and a NestJS API.
Neither existed.

## Decision
1. **npm workspaces instead of pnpm.** The machine has npm 11 and no pnpm, and the user runs `npm run dev`. The layout
   (`apps/*`, `packages/*`) matches the spec, so switching to pnpm later is a lockfile change.
2. **React Router instead of TanStack Router** for the first slice, to keep it simple. Routes are declared in one file (`App.tsx`), so a later swap is mechanical.
3. **Zustand + localStorage** instead of TanStack Query against an API. Every write goes through
   `apps/web/src/domain/engine.ts`, which mirrors the future API: permission check, state-machine guard, audit entry,
   outbox event and balanced voucher, all applied atomically to a cloned state (all or nothing).
4. **`packages/gst-rules`** is already the shared source of truth for GST maths and will be imported by the API unchanged.

## Consequences
- Security is **not** enforced server-side yet. The browser engine's checks are a working model of the policy, not a control.
  AGENTS.md rule 2 is satisfied only once the API ships.
- Demo data is clearly separated (`domain/seed.ts`) and labelled in the UI.
- Next step: move `engine.ts` logic into NestJS modules, back it with Postgres + RLS, and replace `useStore().run` with API calls.
