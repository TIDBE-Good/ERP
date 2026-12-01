# AGENTS.md — Rules for any coding agent working on Ai powered ERP

Read this file before every session. The full specification is in `MASTER_PROMPT.md`, and progress is tracked in `PROGRESS.md`.

## Must never happen
1. **Never update or delete a posted voucher, a finalized invoice, a stock movement or an audit entry.** Corrections are reversals, credit/debit notes or returns. DB triggers enforce this, so don't remove them.
2. **Never rely on hidden UI for security.** Every endpoint checks role permission, scope (tenant/company/plant/warehouse/counter/own) and threshold gate on the server. RLS stays on.
3. **Never let AI commit.** AI tools create drafts only. Finalize, approve, pay, cancel, sign-off and period-lock are never AI tools. AI calls run as the signed-in user with the same checks.
4. **Never hardcode GST thresholds, rates, windows or frequencies.** Read them from the dated `compliance_rules` / `gst_rates` tables.
5. **Never use floats for money, quantity or tax.** Use `NUMERIC` in the DB and a decimal library in code. All GST maths lives in `packages/gst-rules`.
6. **Never do slow or external work inside a user request.** IRP, WhatsApp, email, PDF, OCR and ML calls run in event consumers or sagas.
7. **Never write a domain state change without its outbox event in the same transaction**, and never write a consumer without an idempotency record.
8. **Never put secrets in frontend code, logs or the repo.**
9. **Never fake it.** No placeholder buttons, no hardcoded demo data in production code paths, and no claiming an integration works when it runs in mock mode. Label mock/sandbox mode in the UI.
10. **Never silently swallow an error.** Log it with `correlation_id`, surface a clear message, and route failed events to the DLQ.

## Always
- Inspect the existing code before changing it. Keep working functionality.
- Work phase by phase from `PROGRESS.md`. After each meaningful change, run `pnpm lint && pnpm typecheck && pnpm test` and fix failures before moving on.
- Add tests with every feature: unit + API, permission tests for each role, and financial-consistency checks when anything posts to the ledger or stock.
- Keep the app runnable (`docker compose up && pnpm dev`) at the end of every session.
- Update `PROGRESS.md` (tick items, note gaps and decisions) and add an ADR in `docs/adr/` for any architectural deviation from the spec.
- Handle loading, empty, error and validation states on every screen. Simple mode must work by touch, voice, scan or handwriting without typing.
- Use Indian formatting: ₹ with lakh/crore grouping, DD-MMM-YYYY dates, IST.
- When an integration needs credentials: build the adapter, the mock, the settings screen and the "Test connection" check, then document the required credentials in `docs/integrations.md`.
