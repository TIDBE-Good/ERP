# Ai powered ERP — Master Prompt

> **How to use this file.** Hand this whole document to a coding agent (Claude Code, Cursor, Codex, etc.) as the build brief. It stands on its own: it merges the original product brief with two architecture documents ("AI-Native Manufacturing ERP: Data Flow, RBAC & GST Compliance" and "AI-Powered Manufacturing ERP — Workflow & Pipeline Structure"). Keep `AGENTS.md` (the rules you must not break) in the repo root, and use `PROGRESS.md` as the build checklist.

**Your role:** act as a senior ERP architect, manufacturing domain expert, AI engineer, UX designer, database architect and full-stack developer. Build a **real, working, production-oriented application**: database, auth, permissions, workflows, calculations, APIs, integrations and AI. Do not build a clickable mock-up. Every button you ship must do something real, or must not be shown.

---

## 1. Overview

Ai powered ERP is an AI-native manufacturing ERP for **Indian small and mid-sized manufacturers** (roughly 20–500 employees, 1–5 plants, ₹5–500 crore turnover). It covers the full cycle: raw-material procurement, inventory, multi-level BOM production, outsourced job work, B2B sales, counter billing, double-entry accounting and GST compliance (e-invoice/IRN, e-Way Bill, GSTR-1/3B, GSTR-2B reconciliation, ITC-04).

Two ideas set it apart from Tally, SAP Business One or ERPNext:

1. **Anyone can use it.** That includes a store-keeper or machine operator with very little computer experience. They can speak (in Hindi, English or another Indian language), write by hand on a tablet, scan a barcode, or tap large buttons. The system asks in plain words ("Received materials from supplier?"), not ERP jargon ("Create GRN").
2. **AI prepares the work and people approve it.** One assistant, reachable from every screen, understands requests like *"Create a purchase order for 500 kg of steel from ABC Metals"*. It asks for anything missing, fills the form, validates it, shows a preview and waits for confirmation. AI never posts, finalizes, pays or approves on its own, and it never gets around permissions.

Behind the simple front end sits a strict core: document state machines, maker-checker approvals, an immutable double-entry ledger, a hash-chained audit trail, and an event-driven pipeline that produces GST and notifications **as a byproduct of daily work**, not as month-end data entry.

---

## 2. Target Platform & Stack

### Platform
- **Web app** (desktop-optimized, fully responsive) for admin, manager, sales and accounts users.
- **Installable PWA surfaces** inside the same codebase:
  - **Billing Counter / POS**: touch-first, barcode-scanner friendly, offline-tolerant cart (see §9).
  - **Shop Floor**: tablet kiosk mode with big buttons, voice, handwriting and scanning.
- Light mode is the default and dark mode is optional. Language: English UI with i18n scaffolding. Ship Hindi UI strings in Phase 2; voice understands Indian languages from the start, through the speech-to-text adapter.

### Architecture: modular monolith, event-driven, ready to split later
Start as **one deployable backend with hard module boundaries**. A module never touches another module's tables directly; modules talk through service interfaces or events. Busy modules (Billing, Inventory, Integrations) can be split into services later without a rewrite.

### Suggested stack (use it unless an existing repo already has a working stack — see §2.4)

| Layer | Choice | Notes |
|---|---|---|
| Frontend | React 18 + TypeScript + Vite, TanStack Router + TanStack Query, Tailwind CSS + Radix UI primitives (shadcn-style components you own), React Hook Form + Zod, Recharts | One app with route-level surfaces: `/app`, `/pos`, `/floor` |
| PWA / offline | Workbox service worker, IndexedDB (Dexie) for the POS offline queue and shop-floor drafts | |
| Backend | Node 20 + **NestJS** (TypeScript), one module per domain | Same language end to end; Zod schemas shared via `packages/contracts` |
| ORM / migrations | Drizzle ORM or Prisma, with SQL migrations checked into the repo | Must support raw SQL for row-level security policies and reporting |
| Database | **PostgreSQL 16**, row-level security (RLS) on every tenant table | `NUMERIC` for money and quantities, never floats |
| Cache / locks / jobs | **Redis** + BullMQ | Locks for number series, stock reservation and shift open/close |
| Event backbone | **Transactional outbox in Postgres** → relay worker → **RabbitMQ** (MVP) behind an `EventBus` interface | Kafka/Redpanda drop-in later; topics partitioned by `tenant_id + plant_id` |
| Workflow / sagas | State table + BullMQ workers (MVP) behind a `SagaRunner` interface | Temporal later |
| Object storage | S3-compatible (MinIO locally) | PDFs, scans, signed documents, imports |
| Search | Postgres full-text + `pg_trgm` | OpenSearch later |
| PDF | HTML templates → headless Chromium (Playwright) | Thermal receipt (58/80 mm) template + ESC/POS text output |
| AI gateway | Server-side `ai/` module wrapping an LLM with tool calling (Claude API by default; provider-agnostic interface) | Keys are server-side only |
| Speech-to-text | `SpeechProvider` adapter: browser Web Speech API (quick fallback) + server STT supporting Indian languages (e.g. Whisper, Sarvam AI or Bhashini, selectable in config) | |
| OCR / document AI | `DocumentAIProvider` adapter: vision-LLM extraction (default) with an optional PaddleOCR / Azure Document Intelligence / AWS Textract adapter | |
| ML (Phase 2+) | Python 3.12 sidecar (`ai/ml`, FastAPI): LightGBM / statsmodels for forecasting, scikit-learn Isolation Forest for anomalies | Reads a read-replica or reporting schema, never writes to the ledger |
| Auth | Email/phone + password (argon2id), short-lived JWT access token + rotating refresh token in an httpOnly cookie, TOTP MFA (mandatory for Super Admin / Admin) | Optional phone OTP adapter |
| Observability | Pino structured JSON logs with `correlation_id`, OpenTelemetry traces, Prometheus metrics, Sentry for errors | |
| Testing | Vitest (unit), Supertest (API), Testcontainers (Postgres + Redis + RabbitMQ), Playwright (E2E per role) | |
| Deployment | Docker + docker-compose (local/MVP); Helm charts later; host in an Indian region (data residency) | |

### Repository layout (monorepo, pnpm workspaces)

```
ai-powered-erp/
├── apps/
│   ├── web/                    # React app: /app (back office), /pos, /floor
│   └── api/                    # NestJS modular monolith
│       └── src/modules/
│           ├── identity/       # auth, users, roles, scopes, policy engine
│           ├── tenancy/        # tenants, companies, plants, warehouses, bins, counters
│           ├── masters/        # items, UoM, HSN, vendors, customers, price lists, machines, BOM, routing
│           ├── procurement/    # PR, RFQ, quotation, PO, GRN, purchase invoice, returns, debit notes
│           ├── inventory/      # stock ledger, lots, serials, reservations, transfers, counts
│           ├── production/     # MRP, work orders, operations, shop floor, QC hooks, costing
│           ├── jobwork/        # job-work orders, challans, ITC-04 register
│           ├── sales/          # leads, quotes, sales orders, dispatch, returns, credit notes
│           ├── billing/        # counters, shifts, POS invoices, payments
│           ├── quality/        # inspection templates, inspections, NCR/CAPA
│           ├── accounting/     # CoA, journals, posting rules, AR/AP, bank, reports
│           ├── gst/            # tax engine, e-invoice/EWB adapters, returns, 2B match, ITC-04
│           ├── notifications/  # in-app, WhatsApp, email, SMS, templates, message log
│           ├── documents/      # PDF render, signing, versioning, archive
│           ├── approvals/      # maker-checker engine, threshold rules, approval inbox
│           ├── ai/             # assistant, tools, drafts, IDP, anomaly rules, insights
│           ├── reports/        # report catalog, query engine, exports
│           ├── imports/        # CSV/Excel import pipeline
│           └── audit/          # hash-chained audit ledger
│       └── src/platform/       # outbox, event bus, saga runner, number series, RLS context, idempotency
├── ai/ml/                      # Python sidecar (forecast, anomaly models) — Phase 2
├── packages/
│   ├── contracts/              # Zod schemas, DTOs, event schemas (versioned)
│   ├── ui/                     # design system components
│   └── gst-rules/              # pure functions: GSTIN checksum, place of supply, tax split, rounding
├── infra/                      # docker-compose, Dockerfiles, Helm (later)
├── docs/                       # ADRs, API docs, runbooks
├── AGENTS.md
└── PROGRESS.md
```

### 2.4 If an existing repository is present
1. **Audit first.** List the stack, modules, schema, auth, tests and what actually works (run it).
2. **Keep what works.** Do not swap a working stack for the one above without a written reason (an ADR in `docs/adr/`). Map the module list onto whatever exists.
3. Record gaps against this spec in `PROGRESS.md`, then build forward.

---

## 3. Core Features (v1)

v1 is the **Basic + Intermediate tiers** of the blueprint: a business can run purchasing, production, job work, sales, counter billing, accounts and monthly GST from this system without spreadsheets. Tags show build order: **[P1]** is the first working MVP slice and **[P2]** completes v1. The detailed build order and gates are in §10.

### 3.1 Platform foundation
1. **[P1] Multi-tenant hierarchy.** Tenant → Company (one GSTIN per registration; a company may hold several GSTINs, one per state) → Plant/Branch → Warehouse → Storage bin, plus Billing counters attached to a plant.
2. **[P1] Authentication.** Login, logout, refresh-token rotation, password reset, account lockout after repeated failures, TOTP MFA, session list with "log out other devices".
3. **[P1] Five-role RBAC with scopes, thresholds and field masking**, enforced server-side on every request (§5).
4. **[P1] Maker-checker approval engine.** Configurable threshold rules per document type, plant and amount; the approval inbox; separation of duties (a creator cannot approve their own document when the rule says so).
5. **[P1] Document number series.** Per company, financial year, document type and (for invoices) counter. Gap-free and locked. Invoice numbers are at most 16 characters and unique per financial year (CGST Rule 46).
6. **[P1] Transactional outbox, event relay, idempotent consumers, retry with backoff, dead-letter queue and a replay screen** for Super Admin (§6.3).
7. **[P1] Hash-chained, append-only audit ledger.** Every state change records who, what, when, before/after diff, IP and correlation ID. Each entry stores the previous entry's hash, and a verification job checks the chain nightly.
8. **[P1] Global command bar** (Ctrl/Cmd+K). Search records, run actions, jump to screens.
9. **[P1] Notification centre.** In-app badges, plus per-user and per-channel preferences.
10. **[P1] Simple mode / advanced mode toggle** for each user. Shop-floor and counter users default to simple mode (§8.2).

### 3.2 Company & master data
1. **[P1]** Company profile, GSTIN(s) with state code, PAN, address, bank accounts, logo, financial-year settings.
2. **[P1]** Units of measure with conversions (kg↔g, box↔pcs per item).
3. **[P1]** Item master with types: raw material, semi-finished, finished good, consumable, service. Fields: category, HSN/SAC, GST rate, UoM, purchase/sale UoM, reorder level, safety stock, min/max, lead time, batch-tracked flag, serial-tracked flag, shelf life/expiry flag, barcode, standard cost, default warehouse/bin.
4. **[P1]** HSN/SAC master and **GST rate master with effective dates**. A rate change creates a new dated row and never overwrites the old one.
5. **[P1]** Vendor master (GSTIN validated, state, payment terms, lead time, MSME status, contacts with WhatsApp opt-in flag) and customer master (GSTIN or unregistered, billing/shipping addresses, credit limit, credit days, price list, assigned salesperson, opt-in flags).
6. **[P1]** Price lists (sales, by customer group), vendor rate contracts (validity, rate, MOQ), and customer-specific prices.
7. **[P1]** Single-level BOM with versions. **[P2]** Multi-level BOM, BOM revision approval, scrap %, alternate items.
8. **[P2]** Routing master: operations, work centres, machines, setup and run time per unit, labour rate, overhead rate.
9. **[P1]** Machine master and work-centre master.
10. **[P1]** Opening balances: stock by item/warehouse/lot at cost, ledger balances, open receivables and payables by document.
11. **[P1]** Master changes to BOM, price list, vendor and customer credit limit follow `Draft → Pending approval → Active → Retired` (§6.2).
12. **[P1]** **CSV/Excel import** for every master: upload → column mapping (AI suggests mappings) → preview with row-level errors → duplicate detection (GSTIN, normalized name, item code, barcode) → confirm → error report download. Export any list to CSV/XLSX.

### 3.3 Procurement (Procure-to-Pay)
1. **[P1]** Purchase requisition, created manually, by the AI assistant, or from a reorder suggestion. Approval follows the plant threshold, and PRs below the limit auto-approve.
2. **[P2]** RFQ to several vendors, quotation capture and a **vendor comparison** view (price, lead time, past quality reject %, on-time %, last rates).
3. **[P1]** Purchase order from one or more PRs or directly. The vendor rate defaults from an active rate contract or the last price. Delivery schedule per line, terms, budget lock. **AI flags** a rate above the 90-day average by more than a configurable %.
4. **[P1]** PO approval (maker-checker), then **dual verification** (WhatsApp + email with signed PDF and a confirm link). The vendor's Confirm/Dispute reply is recorded.
5. **[P2]** PO revisions (amendment numbers, diff view, re-approval), cancellation of unreceived quantity.
6. **[P1]** **GRN** against a PO, with partial receipts. Captures lot/batch, manufacturing and expiry dates, and bin. Simple-mode wizard: "Received materials from supplier?"
7. **[P1]** Incoming QC: accept, reject, or accept with deviation. Rejected quantity goes to a rejection location and triggers a purchase return.
8. **[P1]** Supplier invoice entry, manual or **AI document capture** (§3.13), with a **three-way match** (PO ↔ GRN ↔ invoice) using quantity and value tolerances. Mismatches go to an exception queue.
9. **[P1]** Purchase return and debit note, with accounting and GST effect.
10. **[P1]** Payables: due list, payment proposal, Admin approval, payment voucher, payment advice to the vendor.
11. **[P2]** Vendor performance scorecard: on-time delivery %, quality acceptance %, price variance, ITC mismatch rate.

### 3.4 Inventory & warehouse
1. **[P1]** **Stock ledger**: an append-only movement table. Every receipt, issue, transfer, adjustment and reservation is one row, and balances are derived and cached. Negative stock is blocked by default (a configurable exception per item type, logged as an anomaly).
2. **[P1]** Warehouses and bins; inward, outward, material issue to a work order, material return, inter-warehouse/inter-plant **stock transfer** (with a delivery challan when it crosses GSTINs).
3. **[P1]** Batch/lot tracking; **[P2]** serial-number tracking; expiry tracking with **FEFO**, or **FIFO** for non-expiring items, suggested at picking and issue.
4. **[P1]** Reservations against sales orders and work orders; "available = on hand − reserved − QC hold".
5. **[P1]** Reorder level, safety stock and min/max, with a **low-stock list** that can generate draft PRs in one click.
6. **[P2]** Physical stock count: freeze snapshot, count via scan or tablet, variance review, approved adjustment.
7. **[P1]** Valuation: **weighted average** by default per item and warehouse, FIFO as a company setting. Stock ageing buckets.
8. **[P1]** Barcode/QR: generate and print item and lot labels; scan anywhere a quantity is entered (camera on mobile, HID scanner on desktop).
9. **[P2]** **Traceability view**: from a finished-good lot, go backward to work orders, issued raw-material lots, GRNs, POs and vendors, and forward to sales invoices and customers.
10. **[P1]** Movement timeline per item, lot and bin.

### 3.5 Manufacturing & production
1. **[P1]** Work orders (manual): item, quantity, BOM version, routing, plant, due date. Material availability check on release.
2. **[P2]** **MRP run**: demand (confirmed SOs + approved forecast) → multi-level BOM explosion → net against on-hand, reserved, WIP and open POs → apply lead times, MOQ and safety stock → proposed PRs and WOs with a plain-language "why" per line ("Need 340 kg MS Sheet: SO-118 needs 500 FG × 0.8 kg; on hand 120 kg; open PO 0").
3. **[P2]** Capacity view per work centre (load vs available hours by day/week) before release.
4. **[P1]** WO states `Planned → Released → In progress → Completed → Closed`. Release reserves material.
5. **[P1]** Material issue (FIFO/FEFO lot suggestion) moves stock to WIP; material return from WIP.
6. **[P1]** **Shop-floor terminal** (`/floor`): the operator logs in with a PIN or badge scan and sees *My jobs*. Big buttons: **START JOB · PAUSE (reason) · MATERIAL NEEDED · REPORT PRODUCTION · REPORT REJECTION · COMPLETE JOB**. Input by touch keypad, voice ("forty-eight good, two rejected"), handwriting or scan.
7. **[P1]** Operation tracking: good quantity, rejected quantity with reason, scrap, rework, downtime with a reason code, operator and machine time.
8. **[P2]** In-process QC checkpoints between operations; a failure puts the lot on hold and opens rework or scrap.
9. **[P1]** Finished-goods receipt to a bin after FG QC.
10. **[P1]** **Costing**: standard cost from the BOM and routing; actual = issued material at valuation + labour time × rate + overhead. Variance (material, labour, yield) is posted on WO close. **[P2]** Yield analysis and cost roll-up across levels.
11. **[P2]** Production dashboard: WO status board, OEE-lite (availability × performance × quality), downtime Pareto, scrap %.

### 3.6 Job work (outsourced processing, ITC-04)
1. **[P2]** Job-work order: operations to outsource, job worker (vendor flagged as job worker), material and quantity, expected return date, processing rate.
2. **[P2]** **Delivery challan** (not a tax invoice). Stock moves to a virtual "At job worker: {vendor}" location. The movement is logged to ITC-04 Table 4. Dual verification to the job worker.
3. **[P2]** Partial and full returns: processed quantity, unprocessed returned, scrap/waste, supplied directly from the job worker's premises. Logged to Tables 5A–5C.
4. **[P2]** Reconciliation: dispatched = returned + processed-supplied + waste + still at the job worker, per challan line. Discrepancies are flagged.
5. **[P2]** **Overdue watch**: the default statutory return window is 1 year for inputs and 3 years for capital goods (configurable). Reminders go out at T-30/T-7 days, and the challan is marked Overdue when the window passes.
6. **[P2]** Job-work costing (processing charges + freight) added to WO cost.
7. **[P2]** **ITC-04 register and filing pack** for the period. Frequency comes from config: half-yearly above ₹5 crore AATO, yearly up to ₹5 crore.

### 3.7 Sales & CRM (Order-to-Cash)
1. **[P1]** Leads (source, stage, value, next follow-up) and a pipeline board. Follow-up reminders.
2. **[P1]** Customers with history (quotes, orders, invoices, payments, communications) on one timeline.
3. **[P1]** Sales quotation: price from the price list or customer price, with a discount up to the user's limit. Above the limit the quote goes to Manager approval. PDF + WhatsApp/email "quote sent".
4. **[P1]** Sales order from a quote or directly; **credit check** (outstanding + this order vs credit limit, overdue days). Over-limit orders go to Manager approval.
5. **[P1]** Stock availability shown inline. **Allocation** reserves FG lots. **[P2]** A shortage triggers a proposed WO via MRP.
6. **[P1]** Pick list → pack → dispatch note (transporter, vehicle number, LR number) → invoice. **[P2]** Batch picking across orders, proof of delivery (photo/signature).
7. **[P1]** Sales return → QC → credit note (with GST effect); customer outstanding and receivables ageing.
8. **[P1]** Salesperson view: own leads, own customers, own orders, own targets/achievement. No cost or margin fields (field masking).
9. **[P2]** AI sales insights: customers who haven't ordered in their usual cycle, quotes awaiting follow-up, and price-erosion warnings.

### 3.8 Billing counter / POS
1. **[P1]** **Open shift** with opening cash. One operator per counter at a time (Redis lock).
2. **[P1]** Cart: scan a barcode, fast item search (name, code, Hindi or English, fuzzy), or **convert a sales order**. Unit prices are read-only for the counter role.
3. **[P1]** Customer: walk-in (B2C), or pick a registered customer with their GSTIN (B2B). Place of supply is derived automatically.
4. **[P1]** Automatic tax: CGST+SGST for intra-state, IGST for inter-state, per HSN rate. Line and invoice rounding with a round-off ledger.
5. **[P1]** Discounts within the role limit; anything above needs a Manager PIN override, which is logged.
6. **[P1]** **Finalize**: the invoice number is allocated from the counter's series and the document becomes immutable.
7. **[P1]** Payments: cash, UPI (with static QR display and manual reference capture; gateway adapter in [P2]), card (reference), bank transfer, credit. **Split and partial payments**.
8. **[P1]** Invoice PDF (A4) + thermal receipt (58/80 mm) + WhatsApp/email to the customer.
9. **[P2]** IRN/QR and e-Way Bill when applicable (§3.9). A finalized invoice waits in `IRN pending` and **blocks dispatch, not the counter**.
10. **[P1]** Returns at the counter create a credit note. A finalized bill can never be deleted. Cancellation is allowed only inside the IRN cancellation window, with Manager approval.
11. **[P1]** **Close shift**: denomination-wise cash count vs system total. Any variance needs Manager sign-off. Shift-wise sales report.
12. **[P2]** Offline mode: if the network drops, the cart and **provisional** invoices queue locally with a reserved offline number block. They sync, finalize and get their IRN when the connection returns. B2B invoices that need an IRN show "will be registered when online".

### 3.9 GST & Indian tax compliance
All thresholds, rates, windows and frequencies live in a **dated `compliance_rules` table** that Super Admin edits, with a source URL and an effective-from date on each rule. None of them may be hardcoded. Seed values (to be verified against official sources before go-live):

| Rule | Seed value | Source to verify |
|---|---|---|
| E-invoicing applicability | AATO > ₹5 crore in any FY from 2017-18 onward | GSTN e-invoice FAQs |
| IRP 30-day reporting limit | Applies at AATO ≥ ₹10 crore; IRP rejects documents older than 30 days | GSTN advisory (effective 1 Apr 2025) |
| e-Way Bill trigger | Consignment value > ₹50,000 (state-specific variations configurable) | CGST Rule 138, ewaybillgst.gov.in |
| EWB for e-invoice-eligible GSTINs | Generate through the IRP flow, not the standalone portal | EWB API release notes |
| IRN cancellation window | 24 hours | IRP docs |
| ITC-04 frequency | Half-yearly if AATO > ₹5 crore; yearly otherwise | GST portal ITC-04 FAQs |
| Job-work return window | Inputs 1 year, capital goods 3 years | CGST Act s.143 |
| Invoice number | ≤ 16 characters, unique per FY | CGST Rule 46 |
| GST rate slabs | Seed from the current notified rate schedule (the 2025 rationalization moved most goods to 5% / 18%, with 40% for specified goods); each item's rate is dated | CBIC rate notifications |

Features:
1. **[P1]** GSTIN validation (format, state code, checksum digit); place-of-supply engine (intra/inter-state, SEZ, export, unregistered); tax computation per line in `packages/gst-rules` with exhaustive unit tests.
2. **[P1]** **GSTR-1 data preparation** from finalized invoices, credit and debit notes: B2B, B2CL, B2CS, CDNR, CDNUR, EXP, HSN summary, document summary. JSON export in the portal's offline-tool format. Validation report before export.
3. **[P1]** **GSTR-3B summary draft** (outward tax by section, eligible ITC, reversals) for Admin review and sign-off.
4. **[P2]** **E-invoice (IRP)** adapter via a GSP/ASP: payload builder, pre-validation (schema, GSTIN, HSN length, tax arithmetic), submit, store IRN + Ack No. + signed QR, regenerate the PDF with the QR. Duplicate-IRN response → fetch the existing IRN. Cancel within the window, otherwise issue a credit note.
5. **[P2]** **e-Way Bill** (EWB-01) via the IRP when e-invoicing applies, otherwise via the EWB API. Part-B vehicle update, extend validity, cancel.
6. **[P2]** **GSTR-2B import** (JSON upload in [P2], API via GSP later) → match engine on supplier GSTIN + invoice number (normalized/fuzzy) + date + taxable value + tax → *matched / partial / missing in 2B / missing in books*. Per-vendor mismatch list with one-click WhatsApp reminder.
7. **[P2]** ITC tracking: provisional (on purchase invoice) → confirmed (2B match) → reversed/deferred, with a ledger effect for each step.
8. **[P2]** ITC-04 register (§3.6).
9. **[P1]** Compliance calendar and alerts (due dates come from config; reminders go to Admin).
10. **[P1]** Every compliance action (export, sign-off, IRN, EWB) is written to the audit trail.

### 3.10 Accounting & finance
1. **[P1]** Chart of accounts (Indian SME template seeded: groups following Schedule III-style hierarchy), cost centres, financial years.
2. **[P1]** **Double-entry engine** with **posting rules** keyed by event type (table in §6.5). Journals are generated by consumers of business events and are **balanced-or-rejected** (sum Dr = sum Cr per voucher, checked in the DB with a deferred constraint trigger).
3. **[P1]** States: `Draft → Posted → Reversed`. Posted entries are never updated or deleted; a correction is a reversal entry plus a new entry.
4. **[P1]** Vouchers: journal, payment, receipt, contra, sales, purchase, debit note, credit note.
5. **[P1]** AR/AP sub-ledgers with bill-wise allocation (against invoices, on account, advance); ageing.
6. **[P1]** Bank and cash accounts; **[P2]** bank statement import (CSV) and reconciliation.
7. **[P1]** Expenses with GST input where eligible.
8. **[P1]** Reports: trial balance, general ledger, day book, P&L, balance sheet, cash flow (indirect), outstanding receivables/payables, ageing. All drill down to the voucher and then to the source document.
9. **[P2]** Profitability: product, customer and sales-order margin (Admin/Manager only).
10. **[P1]** Period lock: Admin locks a month; postings into a locked period are rejected.

### 3.11 Quality control
1. **[P1]** Inspection templates per item/stage (incoming, in-process, FG) with parameters (numeric with min/max tolerance, pass/fail, text, photo).
2. **[P1]** Inspection records: auto pass/fail from tolerances, partial acceptance, deviation acceptance (needs Manager), rejection → return/rework/scrap.
3. **[P2]** Non-conformance (NCR) with corrective and preventive action (CAPA) tracking.
4. **[P2]** Quality reports: supplier quality, first-pass yield by product, line and operator.

### 3.12 Dispatch, documents, notifications
1. **[P1]** Dispatch: pick list, packing, dispatch note, delivery challan (non-sale movements), transporter and vehicle, POD upload, dispatch history.
2. **[P1]** **Documents**: every PO, invoice, challan, quote, QC report and WO traveller renders to PDF from versioned templates (company branding). Stored with a content hash. Searchable archive with filters. **[P2]** Digital signature via a DSC/e-sign adapter. Until then the PDF carries the SHA-256 hash + a verification URL + QR.
3. **[P1]** **Dual verification (W7)**: on `po.approved`, `jobwork.dispatched` and `invoice.finalized`, send WhatsApp + email in parallel with the PDF and summary, store provider message IDs, track sent/delivered/read/failed, record Confirm/Dispute replies, retry with backoff, then raise a dashboard flag for manual follow-up.
4. **[P1]** Message log per document: recipient, channel, template, timestamp, status history, provider ID, error and retries.
5. **[P1]** Template manager for email (HTML + variables) and WhatsApp (registered template name + variable mapping).
6. **[P2]** SMS fallback adapter; web push for in-app notifications.

### 3.13 AI assistant & AI features (v1 scope)
1. **[P1] Assistant panel** on every screen (floating button + `Ctrl/Cmd+J`): text chat, **push-to-talk voice**, **handwriting canvas**, file/photo upload. It knows the current module and record ("this PO").
2. **[P1] Read tools** (RBAC-scoped, read-only): search records, get a record, stock lookup, list overdue POs/invoices/job work, run a report from the catalog, explain a document's timeline.
3. **[P1] Draft tools**: create PR, PO, quote, SO, WO, stock transfer, invoice draft, payment proposal. The assistant collects missing fields conversationally and **renders an action preview card** (editable fields, validation result, totals, approval path). Nothing commits until the user presses **Confirm**, and it commits through the **same API and permission checks** as the UI.
4. **[P1] Voice**: push-to-talk → STT (language auto-detect; Hindi, English and Hinglish at minimum; other Indian languages through the provider) → transcript shown and editable → intent + slots → read-back of critical values ("500 kilograms of MS steel sheet from ABC Metals at ₹68 per kg, total ₹40,120 including GST. Shall I create the draft?"). Optional TTS playback.
5. **[P1] Handwriting**: canvas (finger/stylus/mouse) → vision-model recognition with **field-type hints** (digits-only for quantity, item search for names) → editable result → confirm. Used in the assistant and on any numeric field in simple mode / shop floor.
6. **[P1] Document intelligence (IDP)** for supplier invoices, challans and receipts: upload or photo → detect type → extract supplier, GSTIN, invoice number/date, line items (description, HSN, qty, UoM, rate), taxable value, CGST/SGST/IGST, totals → validate (GSTIN checksum, HSN exists, qty × rate = amount, tax arithmetic, totals) → match vendor and items against masters (fuzzy + alias learning) → per-field confidence; anything below threshold (default 0.90) is highlighted → **side-by-side review** (image left, fields right) → user confirms → a *draft* purchase invoice. Corrections are stored as labels. Never auto-post.
7. **[P1] Rule-based insights and anomalies** (no ML needed yet): low stock, overdue POs/receivables/job work, vendor rate > 90-day average + X%, duplicate supplier invoice (same GSTIN + number, or same amount + date), discount above the usual band per operator, negative-stock attempts, voids per shift, cash variance, excess scrap vs BOM scrap %, odd-hour logins. Each one emits `anomaly.detected` with severity, evidence and suggested action.
8. **[P1] Dashboard insights**: an AI-written summary of *actual* KPIs ("Sales this week ₹18.4 L, down 12% vs last week, mainly because Sharma Traders hasn't ordered"). Each insight cites the queries/figures it used; nothing is invented.
9. **[P2] Demand forecast** (Python sidecar): weekly forecast per FG × plant, 12-week horizon, seasonality + Indian festival calendar features. Back-test MAPE is shown next to the forecast. Planners approve the forecast before MRP uses it.
10. **[P2] Natural-language reports**: "Top 10 products by profit this month" → the assistant picks a catalog report and parameters (preferred) or generates SQL **only against a read-only reporting schema with RLS**, shows the result table/chart and a short explanation, and offers "Save as report".

**AI output contract (every AI answer or suggestion):** reasoning summary (2–4 lines), data used (record links / report + filters), confidence label only where a real score exists (OCR field confidence, forecast interval, anomaly score), and the recommended next action. If the data doesn't support an answer, say so.

### 3.14 Dashboard & reports
1. **[P1]** Role dashboards (§8.3) with live KPIs from real queries. No fake charts; empty states explain how to get data.
2. **[P1]** **Approval inbox**: everything waiting for me, with one-tap approve/reject + comment, and a mobile-friendly layout.
3. **[P1]** Report centre with a catalog of parameterized reports (sales, purchase, stock, valuation, ageing, production, WO status, scrap, quality, vendor performance, GST, ITC, receivables, payables, cash flow, P&L, audit log, user activity). Filters, date ranges, sort, pagination, drill-down, CSV/XLSX/PDF export, and an "Explain this report" AI button.

---

## 4. Nice-to-Have Features (v2+, the Advanced AI-native tier)

1. **AI MRP with capacity balancing**: finite-capacity scheduling and suggested sequencing per work centre to minimize lateness and changeovers.
2. **Yield and scrap prediction** per WO at release (regression on machine, lot, operator, shift history) with a pre-emptive alert.
3. **Bottleneck detection and production prioritization** recommendations.
4. **ITC risk scoring** per vendor and invoice (mismatch history, vendor filing behaviour) with automated notice-response drafts.
5. **ML anomaly detection** (Isolation Forest / statistical) on top of the v1 rules, including anomaly-based session alerts and step-up MFA.
6. **Agentic auto-PO within limits**: the AI can *submit* (not approve) PRs/POs for items under a value cap with a proven track record. Approval rules still apply.
7. **Full offline POS sync** with conflict resolution, and offline shop-floor capture.
8. **Multilingual UI** (Hindi, Marathi, Gujarati, Tamil, Telugu, Kannada, Bengali) and multilingual IDP.
9. **Lakehouse analytics**: CDC (Debezium) → bronze/silver/gold → Superset/Metabase dashboards, plus a feature store for ML.
10. **Payment gateway** integration (UPI collect/intent, payment links on reminders) and bank API reconciliation.
11. **Field-level masking policies** configurable per tenant; customer/vendor self-service portal (view POs/invoices, confirm, upload documents).
12. **IoT machine counters / PLC integration** for automatic production counts and downtime.
13. **Native mobile apps** (React Native) if PWA limits are hit.
14. **Service extraction**: split Billing, Inventory and Integrations into services; Kafka + schema registry; Temporal for sagas.

---

## 5. User Roles & Auth

### 5.1 Roles

| Role | Data scope | Can | Cannot (hard restrictions) |
|---|---|---|---|
| **Super Admin** | All tenants, companies, plants | Tenant and company governance, GSTIN setup, IRP/EWB/WhatsApp/email/AI keys, chart-of-accounts governance, compliance rule table, AI configuration and thresholds, audit export, DLQ replay | Alter or delete posted ledger entries or audit records; approve operational documents they created |
| **Admin** | Assigned company/plants | User provisioning (roles ≤ Admin), all master data, approve BOM/price/vendor masters, GST review and filing sign-off, period lock, payment run approval, configuration, all reports | Modify platform API keys; purge audit logs; edit posted entries |
| **Manager** | Assigned plants/warehouses | Approve PR/PO above limit, release WOs, QC sign-off, job-work approval, credit and discount overrides, shift variance sign-off, invoice void inside the IRN window, operational reports | Edit chart of accounts or statutory GST credentials; approve own documents where maker-checker applies |
| **Salesperson** | Own leads and assigned customers | Leads, quotes, sales orders, follow-ups, FG stock availability, dispatch status, own performance/commission | See raw-material cost, purchase rates, margins or vendor data; cancel invoices; override discounts beyond own limit |
| **Billing Counter** | Assigned counter and current shift | Open/close shift, walk-in and SO-to-invoice billing, payments, receipts, IRN/EWB trigger, resend WhatsApp/email, counter reports | Edit base prices; delete or edit finalized bills; see vendor POs/purchase info; discounts beyond limit without a Manager PIN |

Operational sub-roles such as **Store keeper**, **QC inspector**, **Shop-floor operator** and **Accounts** are implemented as **permission bundles** on top of Manager/Admin scopes. Each of them can be granted to a user without creating a sixth top-level role. Shop-floor operators get a restricted kiosk permission set: their own jobs and production reporting only.

### 5.2 The three-part policy check (every API request)
1. **Role permission**: `can(user, action, resourceType)` from a permission table (`resource:action`, e.g. `po:approve`).
2. **Scope filter**: tenant, company, plant, warehouse, counter and "own records" for salespeople. Applied as query filters **and** as Postgres **RLS** using `SET LOCAL app.tenant_id / app.user_id / app.plant_ids` per transaction (defence in depth).
3. **Threshold gate**: approval rules by document type, plant and amount (plus any open anomaly flag) decide whether the action completes or goes to the approval inbox.

Plus **field-level restrictions**: response serializers drop masked fields (cost, purchase rate, margin, vendor) by role, and write DTOs reject protected fields (base price for the counter role). Hiding a button in the UI is a convenience only; the server always decides.

**Maker-checker:** the approval engine rejects `approve` when `approver_id = created_by` (or `submitted_by`) for rules flagged `separation_of_duties = true`. It also blocks approval by anyone outside the scope.

**AI uses the same rules:** assistant tools execute *as the signed-in user*, with the same three checks. The assistant never receives data the user couldn't open in the UI.

### 5.3 Auth details
- Passwords hashed with argon2id; minimum length 10 characters, checked against a breached-password list.
- Access JWT valid for 15 minutes; refresh token rotated on every use (reuse is detected and kills the whole token family), 30-day sliding expiry, httpOnly + Secure + SameSite=Strict cookie.
- TOTP MFA mandatory for Super Admin and Admin, optional for others. Shop-floor kiosk login uses employee code + 4–6 digit PIN, limited to the kiosk permission set and to the device's registered plant.
- Rate limits on login (per IP and per account) and on the AI and OCR endpoints (per user and per tenant).
- Every login, failed login, MFA change and role change is written to the audit log.

---

## 6. Data Model

Conventions for **every business table**: `id UUID PK`, `tenant_id`, `company_id`, `plant_id` (nullable where not plant-bound), `warehouse_id` where applicable, `status`, `version INT` (optimistic locking), `created_by`, `created_at`, `updated_by`, `updated_at`, `approved_by`, `approved_at`, plus a human `doc_no` from the number series. Money is `NUMERIC(18,2)`, quantities `NUMERIC(18,4)`, rates `NUMERIC(18,6)`, and tax % `NUMERIC(5,2)`. All timestamps are `timestamptz`, displayed in IST. Soft-delete (`retired_at`) applies to masters only; transactional documents are never deleted.

### 6.1 Core entities (lightweight; columns beyond these are fine)

**Tenancy & identity**
- `Tenant { id, name, plan, data_region }`
- `Company { id, tenant_id, legal_name, trade_name, pan, fy_start_month, base_currency='INR', aato_band }`
- `Gstin { id, company_id, gstin, state_code, registration_type, address, is_einvoice_enabled, einvoice_from }`
- `Plant { id, company_id, gstin_id, name, address }` · `Warehouse { id, plant_id, name, type: main|wip|qc_hold|rejection|at_jobworker|transit }` · `Bin { id, warehouse_id, code }`
- `Counter { id, plant_id, name, invoice_series_id }`
- `User { id, tenant_id, name, phone, email, password_hash, mfa_secret, locale, ui_mode: simple|advanced, status }`
- `Role { id, code }` · `Permission { id, code }` · `RolePermission` · `UserRole { user_id, role_id, company_id, plant_ids[], warehouse_ids[], counter_ids[] }`
- `ApprovalRule { id, company_id, plant_id?, doc_type, min_amount, max_amount, approver_role, separation_of_duties, levels }`
- `NumberSeries { id, company_id, doc_type, fy, counter_id?, prefix, next_value, padding }`

**Masters**
- `Uom { id, code, name }` · `UomConversion { item_id?, from_uom, to_uom, factor }`
- `Hsn { code, description, type: goods|service }` · `GstRate { id, hsn_code, rate, cess_rate, effective_from, effective_to }`
- `Item { id, code, name, aliases[], type, category_id, hsn_code, uom_id, purchase_uom_id, sales_uom_id, batch_tracked, serial_tracked, has_expiry, shelf_life_days, reorder_level, safety_stock, min_qty, max_qty, lead_time_days, standard_cost, barcode, default_bin_id, status }`
- `Vendor { id, code, name, gstin?, state_code, pan, msme_type?, payment_terms_days, lead_time_days, is_job_worker, status }` · `Customer { id, code, name, gstin?, state_code, credit_limit, credit_days, price_list_id, salesperson_id, status }`
- `Contact { id, party_type, party_id, name, phone, email, whatsapp_opt_in_at, email_opt_in }` · `Address { ... }`
- `PriceList { id, name, type: sales|purchase }` · `PriceListItem { price_list_id, item_id, rate, min_qty, valid_from, valid_to }`
- `RateContract { id, vendor_id, item_id, rate, moq, valid_from, valid_to, status }`
- `Machine { id, plant_id, work_center_id, code, name, hourly_cost }` · `WorkCenter { id, plant_id, name, hours_per_day }`
- `Bom { id, item_id, version, status, base_qty }` · `BomLine { bom_id, component_item_id, qty, uom_id, scrap_pct, is_phantom }`
- `Routing { id, item_id, version }` · `RoutingOperation { routing_id, seq, name, work_center_id, setup_min, run_min_per_unit, qc_template_id? }`
- `MasterChangeRequest { id, entity_type, entity_id, diff_json, status }`

**Procurement**
- `PurchaseRequisition { id, doc_no, plant_id, source: manual|reorder|mrp|ai, status, required_by }` · `PRLine { pr_id, item_id, qty, uom_id, est_rate, reason }`
- `Rfq`, `RfqVendor`, `VendorQuotation { rfq_id, vendor_id, lines[] }`
- `PurchaseOrder { id, doc_no, vendor_id, plant_id, status, amendment_no, currency, terms, total_taxable, total_tax, total }` · `POLine { po_id, pr_line_id?, item_id, qty, rate, discount_pct, hsn_code, gst_rate, delivery_date, received_qty, accepted_qty }`
- `Grn { id, doc_no, po_id, vendor_id, warehouse_id, status, vehicle_no, received_at }` · `GrnLine { grn_id, po_line_id, item_id, received_qty, accepted_qty, rejected_qty, lot_no, mfg_date, expiry_date, bin_id }`
- `PurchaseInvoice { id, doc_no, vendor_id, vendor_invoice_no, vendor_invoice_date, source: manual|ocr, ocr_document_id?, status: draft|matched|exception|posted|reversed, place_of_supply, taxable, cgst, sgst, igst, cess, total, itc_status: provisional|confirmed|deferred|reversed }` · `PurchaseInvoiceLine { ..., po_line_id?, grn_line_id?, match_status }`
- `PurchaseReturn`, `DebitNote`

**Inventory**
- `Lot { id, item_id, lot_no, mfg_date, expiry_date, source_doc }` · `Serial { id, item_id, serial_no, lot_id?, status }`
- `StockMovement { id, item_id, lot_id?, serial_id?, warehouse_id, bin_id?, qty_in, qty_out, uom_id, unit_cost, value, movement_type, source_doc_type, source_doc_id, source_line_id, posted_at, event_id }`. **Append-only, with a UNIQUE (`event_id`, `source_line_id`) idempotency key.**
- `StockBalance { item_id, lot_id?, warehouse_id, bin_id?, on_hand, reserved, qc_hold, value, avg_cost }`. A projection, rebuildable from movements.
- `Reservation { id, item_id, lot_id?, warehouse_id, qty, demand_type: so|wo, demand_id, status }`
- `StockTransfer`, `StockCount { snapshot_at, status }`, `StockCountLine`, `StockAdjustment`

**Production**
- `MrpRun { id, plant_id, horizon_end, demand_source, status, created_by }` · `MrpSuggestion { run_id, type: pr|wo, item_id, qty, needed_by, explanation_json, status: proposed|accepted|rejected }`
- `WorkOrder { id, doc_no, item_id, qty, bom_id, routing_id, plant_id, status, planned_start, due_date, produced_qty, rejected_qty, scrap_qty, std_cost, actual_cost }`
- `WOMaterial { wo_id, item_id, required_qty, issued_qty, returned_qty }` · `WOOperation { wo_id, seq, work_center_id, machine_id?, status, good_qty, reject_qty, started_at, ended_at }`
- `ProductionLog { id, wo_operation_id, operator_id, event: start|pause|resume|report|reject|complete, qty, reason_code, input_method: touch|voice|handwriting|scan, at }`
- `Downtime { id, machine_id, wo_operation_id?, reason_code, start_at, end_at }`
- `CostVariance { wo_id, material_var, labour_var, overhead_var, yield_var }`

**Job work**
- `JobWorkOrder { id, doc_no, vendor_id, wo_id?, status, expected_return }` · `JobWorkChallan { id, doc_no, jwo_id, challan_date, status, itc04_period }` · `ChallanLine { challan_id, item_id, lot_id?, qty_sent, qty_returned, qty_processed_supplied, qty_waste, return_due_date }`
- `JobWorkReceipt { id, challan_id, received_at, lines[] }` · `Itc04Entry { company_id, period, table: '4'|'5A'|'5B'|'5C', challan_id, line_ref, qty, taxable_value, ... }`

**Sales & billing**
- `Lead { id, name, phone, source, stage, est_value, owner_id, next_follow_up }` · `Activity { party_type, party_id, type: call|visit|whatsapp|email|note, at, notes }`
- `Quotation { id, doc_no, customer_id, status, valid_till, salesperson_id }` · `QuotationLine { item_id, qty, rate, discount_pct, gst_rate }`
- `SalesOrder { id, doc_no, customer_id, quotation_id?, status, credit_check_result_json }` · `SOLine { item_id, qty, rate, discount_pct, allocated_qty, dispatched_qty, invoiced_qty }`
- `PickList`, `Dispatch { id, doc_no, transporter, vehicle_no, lr_no, pod_url, status }`
- `Shift { id, counter_id, operator_id, opened_at, opening_cash, closed_at, closing_count_json, system_cash, variance, approved_by }`
- `SalesInvoice { id, doc_no, fy, counter_id?, shift_id?, customer_id?, buyer_gstin?, place_of_supply, supply_type: b2b|b2c|export|sez, status, taxable, cgst, sgst, igst, cess, round_off, total, paid, irn, ack_no, ack_date, signed_qr, ewb_no, ewb_valid_till, finalized_at, content_hash }` · `SalesInvoiceLine { item_id, lot_id?, qty, rate, discount, taxable, gst_rate, cgst, sgst, igst }`
- `Payment { id, party_type, party_id, direction: in|out, mode: cash|upi|card|bank|credit_adjust, amount, reference, shift_id?, status }` · `PaymentAllocation { payment_id, doc_type, doc_id, amount }`
- `CreditNote`, `SalesReturn`

**Quality**
- `InspectionTemplate { id, name, stage: incoming|in_process|fg, params[] }` · `Inspection { id, template_id, source_doc_type, source_doc_id, lot_id?, sample_qty, result: pass|fail|partial|deviation, accepted_qty, rejected_qty, inspector_id, approved_by? }` · `InspectionResult { inspection_id, param_code, value, within_tolerance }` · `Ncr { ... }`

**Accounting**
- `Account { id, company_id, code, name, group, type: asset|liability|equity|income|expense, is_control, party_type? }` · `CostCenter`
- `Voucher { id, doc_no, company_id, type, date, status: draft|posted|reversed, source_doc_type, source_doc_id, source_event_id UNIQUE, reversed_by_id? }` · `VoucherLine { voucher_id, account_id, party_type?, party_id?, debit, credit, cost_center_id?, narration }`
- `PostingRule { id, company_id, event_type, version, lines_template_json, effective_from }`
- `BankAccount`, `BankStatementLine`, `PeriodLock { company_id, period, locked_by }`

**GST & compliance**
- `ComplianceRule { id, key, value_json, effective_from, effective_to, source_url, verified_by, verified_at }`
- `EInvoiceRecord { invoice_id, request_json, response_json, irn, status, error_code, attempts }` · `EwbRecord { ... }`
- `Gstr2bImport { id, gstin_id, period, file_url, imported_at }` · `Gstr2bLine { import_id, supplier_gstin, inv_no, inv_date, taxable, igst, cgst, sgst, cess, match_status, purchase_invoice_id? }`
- `ReturnPrep { id, gstin_id, return_type: GSTR1|GSTR3B|ITC04, period, status: draft|reviewed|signed_off|exported, payload_json, signed_off_by }`

**Platform**
- `OutboxEvent { id (event_id), tenant_id, aggregate_type, aggregate_id, event_type, version, payload, correlation_id, created_at, published_at?, attempts }`
- `ProcessedEvent { consumer, event_id, processed_at }` with PK (`consumer`, `event_id`)
- `DeadLetter { id, consumer, event_id, error, payload, failed_at, replayed_at? }`
- `SagaInstance { id, type, correlation_id, state, step, data_json, next_retry_at }`
- `AuditEntry { seq BIGSERIAL, tenant_id, actor_id, actor_role, action, entity_type, entity_id, before_json, after_json, ip, correlation_id, at, prev_hash, hash }`. Insert-only; a DB trigger blocks UPDATE/DELETE.
- `ApprovalRequest { id, doc_type, doc_id, rule_id, level, status, requested_by, decided_by, decided_at, comment }`
- `Notification { id, user_id, type, title, body, link, read_at }` · `MessageLog { id, doc_type, doc_id, recipient, channel: whatsapp|email|sms, template, provider_msg_id, status, status_history_json, error, attempts }`
- `Document { id, doc_type, doc_id, version, template_version, storage_key, sha256, signed: bool, created_at }`
- `ImportJob { id, entity, file_key, mapping_json, status, stats_json, error_report_key }`
- `AiConversation { id, user_id, context_module, context_record }` · `AiMessage { conversation_id, role, content, tool_calls_json, data_refs_json }` · `AiDraft { id, conversation_id, target_type, payload_json, status: proposed|confirmed|discarded, committed_doc_id? }`
- `OcrDocument { id, file_key, doc_type_detected, extraction_json, field_confidence_json, status: extracted|in_review|confirmed|rejected, reviewer_id }` · `OcrCorrection { ocr_document_id, field, predicted, corrected }`
- `Anomaly { id, rule_code, severity, entity_type, entity_id, evidence_json, status: open|acknowledged|dismissed|resolved }`

### 6.2 Document state machines (only these transitions are allowed)

Implement one generic state-machine helper (`defineMachine({ states, transitions: { from, to, action, guard, permission } })`). Every transition writes an audit entry and an outbox event in the same DB transaction. Invalid transitions return `409 INVALID_TRANSITION` with the allowed next actions.

| Document | States | Maker | Checker / gate |
|---|---|---|---|
| Purchase Requisition | Draft → Submitted → Approved → Converted to PO · (Rejected) | Store staff, AI/MRP (as draft) | Manager above the plant limit; auto-approve below |
| Purchase Order | Draft → Pending approval → Approved → Sent → Vendor confirmed → Partially received → Closed · (Cancelled) | Purchase / store | Manager; Admin above the higher limit |
| GRN | Draft → Posted → QC pending → Accepted / Partially accepted / Rejected | Store | QC inspector / Manager |
| Work Order | Planned → Released → In progress → Completed → Closed | Planner, MRP | Manager releases |
| Job-work challan | Draft → Dispatched → Partially returned → Closed · (Overdue flag) | Production | Manager |
| Sales Order | Draft → Pending approval → Confirmed → Allocated → Dispatched → Invoiced → Closed | Salesperson | Manager for credit/discount override |
| Tax Invoice | Draft → Finalized → IRN generated → Dispatched → Partially paid → Paid · (Cancelled only inside the IRN window, else credit note) | Billing counter / Accounts | None to finalize; Manager to void |
| Master change | Draft → Pending approval → Active → Retired | Manager | Admin |
| Voucher | Draft → Posted → Reversed | System / Accounts | Admin for manual journals above a limit |

Every document detail page shows a **visual timeline** of its state history, approvals, events, messages and linked documents.

### 6.3 Events & the outbox

**Envelope** (`packages/contracts/events`):
```json
{
  "event_id": "uuid",
  "event_type": "invoice.finalized",
  "version": 1,
  "tenant_id": "…", "company_id": "…", "plant_id": "…", "counter_id": "…",
  "aggregate": { "type": "invoice", "id": "uuid", "doc_no": "BLR1/25-26/000123" },
  "actor": { "user_id": "…", "role": "BILLING_COUNTER", "via": "ui|ai|system" },
  "occurred_at": "2026-11-27T10:15:00+05:30",
  "correlation_id": "so-uuid",
  "causation_id": "parent-event-uuid",
  "payload": {}
}
```

**Rules**
- The domain change and its `OutboxEvent` row are inserted in **one Postgres transaction**.
- A relay worker polls with `FOR UPDATE SKIP LOCKED`, publishes, then marks the row `published_at`.
- Every consumer inserts into `ProcessedEvent(consumer, event_id)` **in the same transaction** as its side effect. A duplicate means skip.
- Retry backoff: 1 s → 10 s → 1 min → 10 min → 1 h, then the event moves to `DeadLetter`, an ops alert fires, and a Super Admin replay screen lets someone re-queue it.
- Event schemas are versioned. Consumers accept `version ≤ supported`, and breaking changes bump the version.
- Topic routing key: `{domain}.events`, partition/ordering key `tenant_id:plant_id`.
- Slow or external work (IRP, WhatsApp, email, PDF, OCR, ML) **never** runs inside the user's request.

**Event catalog (minimum)**

| Topic | Events | Consumers |
|---|---|---|
| procurement.events | `pr.created`, `pr.approved`, `po.approved`, `po.vendor_confirmed`, `grn.posted`, `qc.completed`, `purchase_invoice.posted` | Inventory, Accounting, Notifications, GST (2B queue), AI (rate anomaly) |
| production.events | `mrp.completed`, `wo.released`, `material.issued`, `operation.completed`, `fg.received`, `wo.closed` | Inventory, Costing/Accounting, AI (yield), Analytics |
| jobwork.events | `jobwork.dispatched`, `jobwork.received` | GST (ITC-04), Notifications, Inventory |
| sales.events | `quote.sent`, `so.confirmed`, `dispatch.ready` | Inventory (reserve), AI (forecast), Notifications |
| billing.events | `invoice.finalized`, `payment.received`, `shift.closed` | GST (IRN/EWB saga), Accounting (AR), Notifications, AI (fraud rules) |
| compliance.events | `irn.generated`, `ewb.generated`, `itc.reconciled` | Billing (update invoice), Notifications, Audit |
| notification.events | `message.sent`, `message.delivered`, `message.read`, `message.failed` | Audit, Dashboard |
| ai.events | `anomaly.detected`, `reorder.suggested`, `ocr.extracted` | Approval inbox, Dashboard, Procurement |
| master.events | `master.change_approved` | Search index, caches |

### 6.4 Sagas (long-running flows)
- **Invoice saga**: `invoice.finalized` → (eligible?) build and pre-validate the e-invoice → IRP call (retry/backoff; duplicate-IRN → fetch) → store IRN/QR/EWB → regenerate the PDF → send WhatsApp + email → done. If the IRP still fails after retries, the invoice stays `Finalized – IRN pending`, **dispatch is blocked**, and an exception lands in the Billing/Admin queue. Compensation: cancel the IRN inside the window when the sale is reversed.
- **PO verification saga**: `po.approved` → render + sign → send both channels → wait for the Confirm/Dispute webhook (timeout reminder after 24 h, configurable) → `po.vendor_confirmed`, or a buyer task.
- **Job-work saga**: `jobwork.dispatched` → ITC-04 Table 4 entry → reminders before the due date → Overdue flag.

### 6.5 Posting rules (seed; versioned, editable by Admin with approval)

| Event | Debit | Credit |
|---|---|---|
| `grn.posted` (accepted qty) | Inventory – Raw Material | GRN Clearing (Stock Received Not Invoiced) |
| `purchase_invoice.posted` | GRN Clearing; Input CGST/SGST/IGST (provisional ITC); price variance (if any) | Vendor (AP) |
| Vendor payment | Vendor (AP) | Bank / Cash; TDS payable (if configured) |
| `material.issued` | WIP | Inventory – RM |
| `fg.received` | Inventory – FG (at standard) | WIP |
| `wo.closed` | Variance accounts (material/labour/overhead/yield) | WIP (residual) |
| Scrap reported | Scrap / Abnormal loss | WIP |
| `invoice.finalized` | Customer (AR) or Cash/Bank for cash sale; Round-off | Sales; Output CGST/SGST/IGST |
| COGS on invoice/dispatch | Cost of Goods Sold | Inventory – FG |
| `payment.received` | Bank / Cash / UPI clearing | Customer (AR) |
| Credit note | Sales Returns; Output tax | Customer (AR) |
| Debit note (purchase return) | Vendor (AP) | Inventory – RM; Input tax |
| `itc.reconciled` (deferred) | ITC Deferred / Blocked | Input tax (provisional) |
| Job-work charges | Job-work Expense / WIP; Input tax | Vendor (AP) |
| Shift cash variance | Cash Short/Over | Cash |

The posting engine validates **before** committing: accounts exist and are active, the period is unlocked, and debits equal credits to the paisa. A failure sends the event to the DLQ with a clear reason. The engine never posts a partial voucher.

---

## 7. Key User Flows

### 7.1 Voice → purchase order (the signature AI flow)
1. Purchase executive (Manager scope) taps the mic: *"Create a purchase order for 500 kg of steel from ABC Metals."*
2. STT returns the transcript, which is shown and editable. The intent parser extracts `{ action: create_po, vendor: "ABC Metals", item: "steel", qty: 500, uom: kg }`.
3. Resolution: the vendor fuzzy-matches **ABC Metals Pvt Ltd** (GSTIN shown). "Steel" is ambiguous, so the assistant asks: *"Which steel? MS Sheet 2mm (120 kg in stock) · MS Rod 12mm (40 kg) · SS 304 Sheet (0 kg)"* as tap-able chips. The user says "MS sheet".
4. Defaults fill in: rate ₹68/kg from the active rate contract, IGST 18% (vendor is in Gujarat, plant in Maharashtra), delivery date = today + vendor lead time, ship-to = default plant warehouse.
5. The assistant renders a **preview card**: lines, taxes, total ₹40,120, "Needs Manager approval (above ₹25,000)", and an AI note: "Rate is 4% below 90-day average ✓". It reads back the key values aloud.
6. The user edits the delivery date on the card and taps **Create draft PO**. This calls `POST /api/v1/purchase-orders` as the user, then `submit`. The PO goes to *Pending approval*.
7. The Manager gets an inbox notification and approves on mobile. `po.approved` → PDF signed → WhatsApp + email to the vendor → the vendor taps **Confirm** → status *Vendor confirmed*, all of it visible on the PO timeline.

### 7.2 Simple-mode goods receipt ("Received materials from supplier?")
1. The store keeper taps the big tile **"Materials arrived"** on the home screen.
2. **Step 1 – Who sent it?** Supplier cards with logos/initials, most recent first, plus a search box and mic.
3. **Step 2 – Which order?** Open POs for that supplier as cards ("PO-0042 · MS Sheet 500 kg · due today"). Or scan the PO QR on the vendor's copy.
4. **Step 3 – How much came?** One card per line with a big number pad, a 🎤 button and a ✍️ button. Expected quantity is shown in grey. Over-receipt beyond tolerance shows a friendly warning.
5. **Step 4 – Batch details** (only if the item is batch-tracked): lot number via scan/handwriting/type, expiry date picker.
6. **Step 5 – Check**: a plain-language summary ("You received 480 kg MS Sheet from ABC Metals for PO-0042. 20 kg still pending.") → **Confirm**.
7. **Step 6 – Done** ✓ screen: "Sent to quality check. Label printing…" with a **Print labels** button. Behind the scenes: GRN posted → QC pending → `grn.posted` → inventory (QC hold) + accounting.

### 7.3 Shop floor: report production
1. The operator scans their badge at the tablet and sees **My jobs** (big cards: WO-0193 · Bracket A · Op 20 Bending · 300 pcs).
2. Taps **START JOB** and the timer starts. Material is shown as "Issued ✓".
3. Mid-shift: **PAUSE** → picks a reason icon (machine breakdown / no material / tea break / changeover). Downtime is logged.
4. **REPORT PRODUCTION** → says *"two hundred forty good"* → the screen shows **240** big → ✓. **REPORT REJECTION** → handwrites "8" → picks the reason "Crack" → ✓.
5. **COMPLETE JOB** → summary (240 good, 8 rejected, 2 h 40 m, downtime 15 m) → ✓. `operation.completed` fires. The next operation's operator sees it in their queue. If rejection exceeds the threshold, the supervisor gets an alert.

### 7.4 Billing counter: walk-in sale in under 30 seconds
1. Shift is open. The operator scans three barcodes (or types "bra" and gets fuzzy results). Each line shows qty, price (read-only), GST % and amount.
2. Customer = Walk-in by default. Pressing F2 adds a B2B customer by GSTIN/phone, and the place of supply recalculates instantly (CGST+SGST ↔ IGST).
3. **Pay** (F9) → Cash ₹1,000 + UPI ₹1,248 (split) → shows the UPI QR, then the operator enters the UPI reference.
4. **Finalize** → invoice number allocated, receipt prints on the thermal printer, WhatsApp to the customer queued. The screen is back to an empty cart in under 1 s; IRN/EWB run in the background where applicable.
5. End of day: **Close shift** → denomination count → variance ₹0 → shift report PDF.

### 7.5 Supplier bill capture with AI
1. The accounts user drags a PDF or phone photo of a supplier invoice onto **"Add supplier bill"**.
2. Within a few seconds a side-by-side view appears: image on the left, extracted fields on the right. Low-confidence fields (e.g. HSN 72085**?**) are highlighted amber; a GSTIN checksum failure is red.
3. The system auto-links PO-0042 and GRN-0077 and shows the three-way match: qty ✓, rate ✗ (₹70 vs PO ₹68, +2.9%, within the 3% tolerance → warning, not a block).
4. The user corrects the one amber field and presses **Save draft** → **Post**. `purchase_invoice.posted` → AP + provisional ITC. The correction is saved as a training label.

### 7.6 Month-end GST (Admin)
1. The GST workspace shows this month's checklist: e-invoice failures (0), EWB pending (1), GSTR-1 readiness (✓ 312 invoices validated), 2B import (pending).
2. Admin uploads the GSTR-2B JSON → match results: 94% matched, 4 partial, 6 missing in 2B (₹38,400 ITC at risk) → one-click WhatsApp reminder to the 3 vendors.
3. Reviews the GSTR-1 summary → **Sign off** (MFA re-prompt) → downloads the portal JSON. Draft GSTR-3B with ITC split → sign off. Everything is audit-logged.

---

## 8. Design & UX Direction

### 8.1 Visual direction
- **Calm, premium, modern enterprise.** Think Linear/Stripe dashboard clarity, adapted for Indian factory floors. Generous whitespace, strong typographic hierarchy, one accent colour.
- **Type:** Inter (UI) + Noto Sans Devanagari / Noto Sans for Indian scripts. Body 16 px (never below 14 px), simple-mode body 18 px, shop-floor numbers 32–48 px.
- **Colour:** neutral slate greys; one brand accent (deep indigo); semantic status colours used **only** for status — green done/ok, amber needs attention, red blocked/error, blue in progress, grey draft. WCAG AA contrast minimum.
- **Status chips** with an icon + word (never colour alone). Soft shadows used sparingly, 8 px radius, and an 8-pt spacing grid.
- **Indian formatting everywhere:** ₹ with lakh/crore grouping (₹12,34,567.00), dates as DD-MMM-YYYY, IST.
- **Avoid:** crowded dashboards, tiny text, giant unfiltered tables, modal stacks, gratuitous animation, fake charts, template-looking UI.

### 8.2 Simple mode vs advanced mode
- **Simple mode** (default for store, shop floor and counter): a home screen of large **task tiles** written as plain questions or actions ("Materials arrived", "Send material to job worker", "Make a bill", "Stock check", "Ask AI"), step-by-step wizards with one decision per screen, a progress dots indicator, 🎤/✍️/📷 input buttons on every quantity field, and no tables. Lists are shown as cards.
- **Advanced mode:** dense tables with column chooser, saved filters, bulk actions, keyboard shortcuts, split-pane detail views.
- Both modes call the **same APIs**. Simple mode is a different presentation, not a different feature set.
- **Plain-language glossary** applied in simple mode: GRN → "Materials received", PO → "Order to supplier", PR → "Request to buy", WO → "Production job", Challan → "Material sent out", Credit note → "Return/refund note".

### 8.3 Navigation & layout
- **Desktop:** collapsible left sidebar grouped as *Home · Buy · Stock · Make · Sell · Bill · Money · GST · Quality · Reports · Settings*. Top bar holds the company/plant switcher, command bar (Ctrl/Cmd+K), notifications bell with badge, approval inbox count and profile. Breadcrumbs on detail pages. The **AI button** sits bottom-right on every screen; on desktop the panel docks to the right.
- **Mobile/tablet:** bottom nav (Home, Tasks, Scan, AI, More), full-screen wizards, sticky primary action button.
- **Role home screens:**
  - Super Admin: tenants, system health (DLQ depth, IRP failure rate, message delivery %), compliance rule verification due.
  - Admin: P&L snapshot, cash, receivables/payables, GST checklist, pending master approvals, AI insights.
  - Manager: approvals, production board, low stock, overdue POs/job work, QC queue, downtime.
  - Salesperson: my pipeline, follow-ups due today, my orders and dispatch status, my targets.
  - Billing Counter: big "New bill" button, today's shift stats, pending IRN, held carts.
- **Every list screen:** search, filters, sort, pagination (server-side), quick actions, export, empty state (with a "how to start" CTA), loading skeleton, error state with retry. **Every detail screen:** a human-readable summary at the top ("PO to ABC Metals for 500 kg MS Sheet, ₹40,120, waiting for Ravi's approval since 2 h"), the timeline, linked documents and the AI "Explain".
- **Safety UX:** autosave drafts every 5 s to the server, confirmation before destructive actions (stating the consequence), undo for non-posting actions (toast with Undo for 8 s), inline validation with fix-it hints, and "What's next" guidance after every action.
- **Onboarding:** a first-run checklist per role (company → GSTIN → items import → opening stock → first PO), contextual tooltips, 60-second guided tours per module, and an "Ask AI how to…" entry.
- **Accessibility:** full keyboard navigation, visible focus, ARIA labels, touch targets ≥ 44 px (≥ 56 px on shop floor), reduced-motion support.

### 8.4 AI assistant panel UX
Header shows the context chip ("On: PO-0042"). Below it come suggested prompts for the current module, the message list, and **action preview cards**: editable fields, validation badges, approval path, and **Confirm / Edit / Discard** buttons. The input row has a text box, 🎤 push-to-talk (hold or toggle), ✍️ handwriting, 📎 attach, and a language selector. Conversation history is searchable. Every AI answer has a collapsible **"How I got this"** section (data used + reasoning summary + confidence where real).

---

## 9. Edge Cases & Constraints

**Data integrity**
- Concurrent edits: optimistic locking via `version`, so the loser gets `409 STALE_VERSION` with a "reload and re-apply" UX.
- Number series under concurrency: allocate inside the finalize transaction with a row lock on `NumberSeries`, never from a cache. Gaps are not allowed in invoice series. A failed finalize rolls the number back with the transaction.
- Stock: reservations and issues lock the `StockBalance` row (`SELECT … FOR UPDATE`). Negative stock is blocked unless the item type allows it, and every attempt is logged as an anomaly.
- UoM: always convert to the item's base UoM in the stock ledger. Show the conversion in the UI ("2 boxes = 48 pcs").
- Rounding: GST per line to 2 decimals (half-up), invoice total rounded to the nearest rupee with a round-off line. `packages/gst-rules` is the single source of truth, shared by frontend previews and backend.
- Idempotency: all `POST` create/transition endpoints accept an `Idempotency-Key` header (stored for 24 h) so a double-tap or POS retry never creates duplicates.
- Partial everything: partial receipt, partial QC acceptance, partial dispatch, partial payment, partial job-work return. Line-level quantities track open/received/accepted/invoiced.
- Backdating: allowed only into unlocked periods. Posting date ≠ document date is supported but audited.

**Compliance**
- Invoice in IRN pending when the IRP is down: billing continues, dispatch is blocked for e-invoice-eligible invoices, and the queue auto-retries. Within 3 days of the 30-day limit (where it applies), escalate alerts to Admin.
- Customer GSTIN changes or becomes inactive: validate format/checksum at entry. A GSTIN-status API check is an adapter ([P2]); a cached status older than 30 days shows a warning.
- Inter-state B2C invoices above the B2CL threshold (seed ₹1 lakh since the August 2024 change, previously ₹2.5 lakh; keep it in `compliance_rules`) → B2CL bucket in GSTR-1; the rest → B2CS.
- Rate change mid-month: the item's GST rate is picked by **invoice date** from the dated `GstRate` table.
- Credit note after the IRN cancellation window: cancellation is blocked and a credit note is offered instead.
- Job work: goods not returned within the window raise an alert recommending treatment as a deemed supply (an Admin decision, not automatic).

**AI safety**
- The AI never commits. Every mutating tool returns a draft and the user confirms in the UI. Finalize, approve, pay, cancel, sign-off and period-lock are **not exposed as AI tools at all**.
- Prompt-injection defence: content from documents, emails and OCR is passed to the model as *data* in a separate, clearly delimited field. Tool permissions come from the session user, never from model output.
- No data leakage across tenants: tools run under the user's RLS context, and conversation memory is per user.
- Hallucination guard: numeric answers must come from tool results; the response renderer links each figure to its source query. If a tool returns nothing, the answer says "I couldn't find…".
- Voice mis-hear: critical values (qty, rate, amount, party) are always shown and read back before draft creation. Numbers outside 10× the historical norm for that item trigger a "Did you mean…?" prompt.
- Costs: per-tenant monthly AI budget with a soft warning at 80% and a hard stop at 100% (Super Admin config). The OCR page limit per upload is configurable (default 10).
- PII: phone numbers/emails sent to the LLM only when needed for the task. Logs redact them.

**Offline & devices**
- POS offline: cart + provisional invoices go to IndexedDB with a pre-reserved number block per counter (e.g. 50 numbers). On reconnect the queue syncs in order, the server finalizes, and conflicts (price changed, stock gone) go to a review list. Never silently drop a sale.
- Shop floor offline: production reports queue locally with device timestamps and sync later. Duplicate submits are deduped via the idempotency key.
- Camera barcode scanning needs HTTPS and permission. Fall back to manual entry with a clear message.
- Thermal printing: browser print with a 58/80 mm CSS template (MVP). A local print-bridge adapter is optional.

**Integrations without credentials**
- Each external integration (IRP/GSP, EWB, WhatsApp BSP/Cloud API, email (SMTP/SES/SendGrid), SMS, STT, LLM, OCR, payment gateway) is an **adapter with a `mock` implementation** used in local/dev and in tests. The mock simulates success, failure, timeout and duplicate responses.
- A **Settings → Integrations** screen shows each adapter's status (Not configured / Sandbox / Live / Failing), the credentials it needs, and a **Test connection** button. Secrets are stored encrypted server-side (env/secret manager) and never sent to the browser.
- Without credentials the feature still works end to end in mock mode, and the UI clearly labels it **"Sandbox"**. It never pretends a real IRN or WhatsApp was sent.

**Security**
- OWASP ASVS L2 baseline: input validation (Zod) on every endpoint, parameterized SQL only, output encoding, CSRF protection for cookie auth, strict CSP, secure headers (helmet), rate limiting, file upload checks (MIME sniff, size cap, AV scan hook, stored outside the web root, served via short-lived signed URLs).
- Tenant isolation tests: automated tests attempt cross-tenant and cross-plant reads/writes on every resource and must get 404/403.
- Secrets never reach the frontend bundle; a CI secret scan blocks them.
- Backups: nightly full + continuous WAL archiving (point-in-time recovery), object-storage versioning, a quarterly restore drill documented in `docs/runbooks/`.

**Performance targets**
- POS finalize p95 < 300 ms server time; item search p95 < 150 ms on 50k items.
- List screens p95 < 500 ms with 1M stock movements.
- Dashboard load < 2 s (cached aggregates refreshed by events).
- OCR result < 15 s for a 2-page invoice (async with a progress state).

---

## 10. Success Criteria

### 10.1 Build order with gates (work through `PROGRESS.md`)

| Phase | Scope | Gate (must be demonstrably true before moving on) |
|---|---|---|
| **0. Audit & architecture** | Inspect the repo; write an architecture summary, gap list and ADRs; set up the monorepo, docker-compose (Postgres, Redis, RabbitMQ, MinIO, Mailpit), CI (lint, typecheck, test) | `docker compose up` + `pnpm dev` runs; CI green |
| **1. Platform core** | Auth + MFA, tenancy, RBAC policy engine + RLS, number series, state-machine helper, outbox/relay/consumers/DLQ, audit ledger, design system + app shell + command bar + notifications + approval inbox | Permission tests pass for all 5 roles; outbox exactly-once test passes; audit chain verifies |
| **2. Masters & import** | All §3.2 [P1] masters, CSV/XLSX import with mapping/preview/duplicates, opening balances | Import 1,000 items + 200 parties from a sample sheet with an error report |
| **3. First MVP slice: Procure-to-Pay + stock + accounting** | PR → PO → approval → (mock) WhatsApp/email → GRN → QC → purchase invoice (manual + OCR) → 3-way match → stock + journals → vendor payment | E2E test passes; trial balance balances; stock valuation = inventory ledger balance |
| **4. Billing counter + GST basics** | Shift, cart, tax engine, finalize, payments, PDF + thermal receipt, notifications, credit note, close shift, GSTR-1 JSON, GSTR-3B draft | E2E walk-in sale < 30 s in a Playwright run; GSTR-1 JSON validates against the portal schema |
| **5. Production** | Manual WO, material issue, shop-floor terminal (touch + voice + handwriting), FG receipt, QC, costing + variance | E2E WO from release to close with correct WIP/FG/variance journals |
| **6. Sales & dispatch** | Leads, quotes, SO with credit check, allocation, pick/pack/dispatch, invoice from SO, returns, receivables | E2E lead → cash; salesperson can't see cost fields (API test) |
| **7. AI assistant** | Panel, read tools, draft tools with preview/confirm, voice (STT + read-back), handwriting, IDP review screen, rule-based anomalies, dashboard insights | AI cannot create a non-draft document or read out-of-scope data (adversarial tests) |
| **8. Intermediate tier** | Multi-level BOM, routing, MRP with explanations, capacity view, job work + ITC-04, IRP/EWB adapters (sandbox), 2B import + match, maker-checker thresholds, PO revisions, RFQ/comparison, stock count, traceability, offline POS, forecast sidecar | Month-end GST done fully from system data in a seeded demo month |
| **9. Hardening & deployment** | Security checklist, load test, backup/restore drill, observability dashboards, Docker production build, deployment guide | Restore drill succeeds; OWASP checklist signed off; p95 targets met |

### 10.2 Definition of done for v1
- [ ] All seven workflows (procure-to-pay, plan-to-produce, job work, order-to-cash, billing counter, GST cycle, dual verification) run end to end against a real database, covered by automated E2E tests.
- [ ] Every role can do exactly what §5.1 allows and nothing more. API-level permission tests cover every endpoint × role, including cross-tenant and cross-plant attempts.
- [ ] **Financial consistency tests**: after any seeded scenario, trial balance debits = credits; inventory sub-ledger value = inventory GL balance; AR/AP sub-ledgers = control accounts; no posted voucher was ever updated (DB trigger + test).
- [ ] **GST validation tests**: place of supply, CGST/SGST vs IGST split, rounding, B2B/B2CL/B2CS classification, HSN summary, credit-note effects. A golden-file test for the GSTR-1 JSON.
- [ ] **Event reliability tests**: kill the relay mid-publish → no lost or duplicate side effects; a poison message lands in the DLQ and replays correctly.
- [ ] **AI validation tests**: OCR extraction accuracy on a sample set ≥ target (record the baseline); the assistant refuses actions outside the user's role; injected instructions inside an uploaded PDF are ignored; numeric answers match the underlying query results.
- [ ] Simple-mode GRN, shop-floor reporting and POS sale can each be completed **without typing** (touch/voice/scan/handwriting only).
- [ ] A first-time user can complete a GRN in simple mode in under 2 minutes without help (hallway usability check with 3 non-technical users, findings logged).
- [ ] No placeholder buttons, no hardcoded demo data in production paths. Demo seed is a separate command (`pnpm seed:demo`) writing to a tenant flagged `is_demo`.
- [ ] Every integration has a working mock + a configuration screen + documented credentials; sandbox mode is visibly labelled.
- [ ] `README.md` explains setup, env vars, seed, test commands and deployment. `docs/` has ADRs, an API reference (OpenAPI generated) and runbooks (DLQ replay, IRP outage, restore).

### 10.3 Your first response (before writing much code)
Keep this to at most one screen of text, then start coding in the same session:
1. Architecture summary (≤ 15 bullets).
2. Existing stack and implementation (or "greenfield").
3. What exists / what's missing.
4. Confirm or adjust the phased roadmap in §10.1.
5. Core entities you'll create first.
6. Navigation map.
7. The first MVP slice (Phase 3: procure-to-pay + stock + accounting on top of the platform core).
8. **Then start implementing Phase 0 immediately.**

---

## 11. Assumptions Made

These gaps were filled in on your behalf. Change any of them before handing this prompt to a builder.

- **Target builder is a coding agent** (Claude Code / Cursor) working in a repo, so the spec names a concrete stack and folder layout. If you use Lovable/Bolt/v0 instead, drop §2's stack table and keep the behaviour sections.
- **Stack:** TypeScript end to end (React + NestJS + Postgres), with a Python sidecar only for ML. The architecture PDF also allowed FastAPI; NestJS was chosen so one language covers the UI, API and shared GST rules.
- **Event bus:** a Postgres outbox + RabbitMQ for the MVP, and a state-table saga runner instead of Temporal. This follows the PDFs' "smaller start" option, with interfaces so Kafka/Temporal can replace them later.
- **Modular monolith** rather than microservices for v1, as both the brief and the workflow PDF recommend. "PostgreSQL per service" becomes "schema/table ownership per module".
- **Store keeper, QC inspector, operator and accounts** are permission bundles, not extra top-level roles, so the five-role model stays intact.
- **Inventory valuation** defaults to weighted average with FIFO as an option; FEFO/FIFO applies to lot *selection*, not valuation.
- **Digital signatures:** a SHA-256 hash + verification QR in v1; a DSC/e-sign adapter in Phase 8 (needs a provider and certificates).
- **WhatsApp:** Meta WhatsApp Cloud API or a BSP (Gupshup/Interakt) behind one adapter. Business-initiated messages need opt-in and pre-approved templates, which you must register.
- **IRP/EWB access** goes through a GSP/ASP (needs a commercial agreement + sandbox credentials). Until then the adapter runs in mock/sandbox mode.
- **GSTR-2B import** is by JSON upload in v1, with API pull via a GSP later.
- **Indian languages:** voice input covers Hindi + English + Hinglish at minimum in v1 (others depend on the STT provider). UI translation to Hindi lands in Phase 8, and other scripts in v2.
- **Compliance seed values** (₹5 crore e-invoice AATO, ₹10 crore 30-day IRP limit, ₹50,000 EWB, ITC-04 frequency, 24 h IRN cancel, 1/3-year job-work window, 16-character invoice number, ₹1 lakh B2CL) were taken from the architecture PDFs and a November 2026 check of public sources. They are stored as **dated, editable rules** and must be re-verified on official portals before go-live. This spec is not tax or legal advice.
- **Company size** is assumed to be SME/mid-market (1–5 plants, up to ~200 concurrent users per tenant); the performance targets in §9 are sized for that.
- **Hosting** is in an Indian cloud region for data residency; Docker Compose for the MVP and Kubernetes later.
- **Payment gateway** is deferred to v2. UPI in v1 is static QR + manual reference.
- **Multi-currency** is out of scope for v1 (INR only; export invoices use INR with currency noted), and payroll/HR is out of scope entirely.
