# PROGRESS.md — Ai powered ERP build checklist

Tick items only when they **work end to end and are tested**. Add notes, gaps and decisions under each phase. See `MASTER_PROMPT.md` §10.1 for the gates.

## Phase 0 — Audit & architecture
- [ ] Existing repo audited (stack, modules, schema, tests, what runs) → `docs/audit.md`
- [ ] Architecture summary + gap list written
- [ ] ADRs for stack choices and any deviations (`docs/adr/`)
- [ ] Monorepo + pnpm workspaces + docker-compose (Postgres, Redis, RabbitMQ, MinIO, Mailpit)
- [ ] CI: lint, typecheck, unit tests, secret scan
- **Gate:** `docker compose up && pnpm dev` works; CI green

## Phase 1 — Platform core
- [ ] Auth: login, refresh rotation, reset, lockout, TOTP MFA, kiosk PIN login
- [ ] Tenancy: tenant, company, GSTIN, plant, warehouse, bin, counter
- [ ] RBAC: permissions, 5 roles, permission bundles, scopes, field masking, RLS policies
- [ ] Approval engine: rules, thresholds, maker-checker, approval inbox
- [ ] Number series (locked, gap-free, FY-based, per counter)
- [ ] State-machine helper + document timeline component
- [ ] Outbox → relay → RabbitMQ → idempotent consumers → retry → DLQ → replay screen
- [ ] Hash-chained audit ledger + nightly verification
- [ ] Design system (`packages/ui`), app shell, sidebar, command bar, notifications, simple/advanced toggle
- [ ] Idempotency-Key middleware
- **Gate:** permission tests for 5 roles pass; outbox exactly-once test passes; audit chain verifies

## Phase 2 — Masters & import
- [ ] UoM + conversions, HSN, dated GST rates, compliance_rules table (seeded with sources)
- [ ] Items, vendors, customers, contacts (opt-in), price lists, rate contracts
- [ ] Machines, work centres, single-level BOM with versions
- [ ] Master change approval flow
- [ ] CSV/XLSX import: mapping (AI suggestion), preview, validation, duplicates, error report; exports
- [ ] Opening balances (stock, ledgers, open AR/AP)
- **Gate:** 1,000 items + 200 parties imported with an error report

## Phase 3 — First MVP slice: Procure-to-Pay + stock + accounting
- [ ] PR (manual + low-stock one-click) → approval
- [ ] PO with rate defaults + rate anomaly flag → approval → PDF → WhatsApp + email (mock) → confirm link
- [ ] Simple-mode GRN wizard + advanced GRN; lots, expiry, bins
- [ ] Incoming QC → accept / reject / deviation → purchase return + debit note
- [ ] Purchase invoice (manual) + three-way match + exception queue
- [ ] Stock ledger, balances, reservations, valuation (weighted avg), low-stock list
- [ ] Chart of accounts seed, posting rules, voucher engine (balanced-or-reject), period lock
- [ ] AP: payment proposal → approval → payment voucher → advice
- [ ] Reports: stock, valuation, ageing, purchase register, trial balance, GL
- **Gate:** E2E test passes; TB balances; stock value = inventory GL

## Phase 4 — Billing counter + GST basics
- [ ] `packages/gst-rules`: GSTIN checksum, place of supply, tax split, rounding (exhaustive tests)
- [ ] Shift open/close with denomination count and variance approval
- [ ] POS cart: scan, fuzzy search, SO conversion, read-only prices, discount limits + Manager PIN
- [ ] Finalize (immutable), split/partial payments, A4 PDF + thermal receipt, WhatsApp/email
- [ ] Counter returns → credit note; void within the window with approval
- [ ] GSTR-1 JSON (B2B, B2CL, B2CS, CDNR, CDNUR, HSN, docs) + validation report
- [ ] GSTR-3B draft + Admin sign-off (MFA re-prompt)
- [ ] Compliance calendar + alerts
- **Gate:** Playwright walk-in sale < 30 s; GSTR-1 golden-file test passes

## Phase 5 — Production
- [ ] Routing master; manual WO with availability check
- [ ] Release → reservation; material issue (FIFO/FEFO lots) → WIP
- [ ] Shop-floor kiosk: My jobs, START/PAUSE/MATERIAL NEEDED/REPORT PRODUCTION/REPORT REJECTION/COMPLETE
- [ ] Voice + handwriting + scan input on the shop floor
- [ ] Downtime reasons, scrap, rework
- [ ] FG QC → FG receipt → put-away
- [ ] Costing: standard vs actual, variance posting on close
- **Gate:** E2E WO with correct WIP/FG/variance journals

## Phase 6 — Sales & dispatch
- [ ] Leads, activities, pipeline board, follow-up reminders
- [ ] Quotation (discount approval) → PDF → send
- [ ] Sales order + credit check + approval → allocation
- [ ] Pick → pack → dispatch note → invoice from SO → POD
- [ ] Sales return → QC → credit note; receivables ageing + WhatsApp reminders
- [ ] Salesperson field masking verified by API tests
- **Gate:** E2E lead → cash

## Phase 7 — AI assistant
- [ ] Assistant panel (context-aware, history, suggested prompts)
- [ ] Read tools (RBAC-scoped) + catalog-report tool
- [ ] Draft tools + action preview cards + confirm via normal API
- [ ] Voice: push-to-talk, STT adapter (Hindi/English/Hinglish), read-back, optional TTS
- [ ] Handwriting canvas + recognition with field-type hints
- [ ] IDP: upload → extract → validate → match → confidence → side-by-side review → draft invoice; correction labels
- [ ] Rule-based anomalies → `anomaly.detected` → inbox/dashboard
- [ ] Dashboard AI insights citing their data
- [ ] AI adversarial tests (scope escape, prompt injection in PDFs, commit attempts)
- **Gate:** AI cannot commit or read out-of-scope data

## Phase 8 — Intermediate tier
- [ ] Multi-level BOM + revisions; MRP with explanations; capacity view
- [ ] Job work: order, challan, returns 5A–5C, reconciliation, overdue watch, ITC-04 pack
- [ ] IRP e-invoice + EWB adapters (sandbox), invoice saga, exception queue
- [ ] GSTR-2B JSON import + match engine + vendor reminders; ITC states
- [ ] PO revisions, RFQ + vendor comparison, vendor scorecard
- [ ] Stock count, serial tracking, traceability view
- [ ] Offline POS queue + offline shop-floor capture
- [ ] Forecast sidecar (Python) + planner approval
- [ ] NL reports on the read-only reporting schema; Hindi UI strings
- [ ] Bank statement import + reconciliation; profitability reports
- **Gate:** a seeded month-end GST run done fully from system data

## Phase 9 — Hardening & deployment
- [ ] OWASP ASVS L2 checklist; cross-tenant test suite; upload hardening
- [ ] Load test against the p95 targets
- [ ] Observability: logs, traces, metrics, alerts (DLQ, IRP failures, delivery %)
- [ ] Backups (nightly + WAL PITR) + restore drill runbook
- [ ] Production Docker build, env reference, deployment guide, `docs/integrations.md`
- **Gate:** restore drill succeeds; targets met; checklist signed off

## Decisions & notes
<!-- date — decision — reason -->
- 28-Nov-2026: Built the front end first (`apps/web`) with a browser-side domain engine and `packages/gst-rules`. Reason: the repo had no code, and a runnable UI via `npm run dev` was required. See `docs/adr/0001-frontend-first-local-engine.md`.
- 28-Nov-2026: npm workspaces instead of pnpm (pnpm not installed); React Router instead of TanStack Router for this slice. Both are recorded in ADR 0001.
- 28-Nov-2026: **Nothing above is ticked.** The UI and engine cover parts of Phases 1–7 (RBAC model, maker-checker, approval inbox, number series, state machines, hash-chained audit, outbox log, command bar, simple/advanced mode, PR→PO→GRN→QC, stock ledger and weighted-average valuation, vouchers, TB, receivables, POS with shifts and split payments, GSTR-1 JSON and validation, GSTR-3B draft, compliance rules table, WO + shop-floor kiosk, leads, SO with credit check, rule-based assistant with draft-only preview cards). None of it is server-enforced, persisted in Postgres or E2E-tested yet, so the gates are not met.
- Gaps in the UI slice: purchase invoice and three-way match, debit/credit notes, payments to vendors, CSV import, BOM editor, routing, job work, MRP, IRP/EWB adapters, i18n strings, offline queue.
- Tests: `npm test` runs 15 GST-rules tests and 17 engine tests (TB balances, stock = inventory GL, audit chain tamper detection, maker-checker, role permissions, discount PIN, period lock, IGST/CGST split).
- 28-Nov-2026: Replaced the demo user switcher with sign-in. A fresh start has no users: the first screen creates the Super Admin, who creates employee logins (role limits: only a Super Admin creates Super Admins; at least one active Super Admin always remains). Passwords are salted and hashed; 5 failed attempts lock the account for 15 min. Browser-only, so it is not a security control until the API exists (Phase 1 auth item stays unticked). Stored data from before this change is discarded on upgrade (schema v2).
