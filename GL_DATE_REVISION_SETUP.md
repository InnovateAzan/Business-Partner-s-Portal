# GL Date Revision module — installation and safety

Source base: `business-partner-portal(20261030-054320).zip`. Only the six files in this patch are new/changed.

## Installation
1. Back up your current files and database.
2. Copy the five `.cs` / `.tsx` files to their matching project paths (one new C# endpoint, one new TSX page, and three existing files patched: `Program.cs`, `App.tsx`, `PortalLayout.tsx`).
3. Run `backend/BusinessPartnerPortal.Api/Sql/20261030_gl_date_revision.sql` **on the portal PostgreSQL database, NOT Oracle**.
4. In the portal's Users & Roles administration, create role code `FINANCE_HEAD` (or `HEAD_OF_FINANCE`) and assign it to the approver. Finance requesters need `FINANCE` or `INVOICE.VIEW_ALL`. `ADMIN` is allowed for administration. Self-approval is blocked.
5. Restart backend/frontend; run `dotnet build` and `npm run build` in your environment. These builds were not available/verified in this workspace.
6. Navigate to `/finance/gl-date-revision`. The Finance sidebar shows the new menu.

## Oracle update adapter — required before automatic updates
This package **does not directly update Oracle EBS**. No Oracle-supported write API has been verified in the supplied evidence. Approval records `APPROVED_PENDING_INTEGRATION` until an approved adapter is configured. Do not treat approval as successful Oracle posting.

Configure these server-only environment variables once your Oracle EBS team supplies an **approved** API endpoint:

```
GL_DATE_UPDATE_API_URL=https://your-approved-internal-oracle-adapter.example/api/gl-date
GL_DATE_UPDATE_API_TOKEN=<server-side-secret>
```

Adapter contract: authenticated HTTPS `POST` JSON containing `invoiceId`, `orgId`, `ledgerId`, `originalGlDate`, `revisedGlDate`, `requestId`, `itemId`, and `Idempotency-Key` HTTP header. The adapter must validate EBS accounting state, apply the **supported Oracle transaction**, update header/line/distribution dates consistently, and make retries idempotent. This portal API re-reads Oracle before marking `UPDATED` and checks all three date levels. Non-2xx, mismatches and errors become `UPDATE_FAILED`; Finance Head can retry after investigation. If adapter not configured, requests remain `APPROVED_PENDING_INTEGRATION` and can be retried once configured.

**Do not** point this URL at a generic SQL execution service or call `AP_INVOICES_PKG.UPDATE_ROW` without Oracle EBS support approval. Avoid automatic retries for unknown outcomes until Oracle reconciliation has been checked.

## Included endpoints
- `GET /api/v1/gl-date-revisions/eligible`
- `GET /api/v1/gl-date-revisions/requests`
- `POST /api/v1/gl-date-revisions/requests`
- `POST /api/v1/gl-date-revisions/requests/{id}/approve`
- `POST /api/v1/gl-date-revisions/requests/{id}/reject`
- `POST /api/v1/gl-date-revisions/requests/{id}/retry`

All endpoints require authentication. Eligibility checks include unpaid, no posted/final-accounted distributions, no active holds, date alignment, and open revised AP period. UI supports individual and bulk selection, approval/rejection with mandatory remarks, history and per-invoice statuses. No existing invoice submission or payment API is modified.

## Testing
- Finance requester submits one eligible invoice; verify `PENDING_APPROVAL`.
- Finance Head sees request; cannot approve their own request; rejects with mandatory remarks.
- Submit new request, approve: without configured adapter, verify `APPROVED_PENDING_INTEGRATION` (not `UPDATED`).
- With a verified Oracle adapter on clone EBS, approve and check all invoice dates, accounting periods, logs and user/head history.
- Test bulk partial failures, duplicate requests, closed period, paid/accounted invoices, stale Oracle state, retry idempotency and authorization.

## Update 2026-11-12 — Oracle integration hardening
1. Run `backend/BusinessPartnerPortal.Api/Sql/20261112_gl_date_revision_integration.sql` on the portal PostgreSQL DB (after the original script). Required before deploying the new backend.
2. Adapter contract (single Oracle write path): `POST GL_DATE_UPDATE_API_URL` (`{invoiceId}` placeholder supported, e.g. `https://host/invoices/{invoiceId}/gl-date`), Bearer `GL_DATE_UPDATE_API_TOKEN`, headers `Idempotency-Key` (item id) and `X-Correlation-ID`. Body includes `glDate` (`yyyy-MM-dd`) plus `invoiceId, orgId, ledgerId, originalGlDate, revisedGlDate, requestId, itemId, correlationId`. Optional response `{ "status":"S|E", "message":"..." }` (or `p_status`/`p_message`). Optional `GL_DATE_UPDATE_API_TIMEOUT_SECONDS` (default 60).
3. The adapter's credentials, `p_user_id`, `p_resp_id`, `p_resp_appl_id` live on the adapter side, never in the portal.
4. Before enabling, run `database/oracle-gl-date-procedure-verify.sql` in an Oracle clone and have EBS/Payables confirm `XX_UPDATE_INVOICE_GL_DATE` uses supported APIs and updates header, lines and distributions.
5. `UPDATED` is set only after the portal re-reads Oracle and sees the revised date on header, all lines and all distributions.
6. New endpoint: `GET /api/v1/gl-date-revisions/requests/{id}/audit`.

## Update 2026-12-02 — Oracle adapter project (`backend/GlDateAdapter`)
Small .NET 8 minimal API that connects the portal contract to `APPS.XX_UPDATE_INVOICE_GL_DATE`. **Not yet compiled or tested against Oracle** (no .NET SDK / Oracle access when written).

**Behaviour**
- `POST /invoices/{invoiceId}/gl-date`, body `{ "glDate": "yyyy-MM-dd" }` (extra portal fields are ignored). `GET /health` needs no token.
- Bearer token (`ADAPTER_TOKEN`) checked in constant time. 401 if wrong.
- `ADAPTER_PROCEDURE_APPROVED=false` (default) → 403 on every update, nothing touches Oracle.
- Read-only pre-check: if header, lines and distributions already have the date → 200 `S`, procedure not called (safe retries).
- Procedure runs in a transaction: commit only on `S`; rollback on `E` or unknown.
- `S` → 200, `E` → 422, anything else / Oracle exception → 500 (portal treats 5xx as outcome-unknown). 404 if invoice missing, 409 if same invoice already running, 400 for bad body.
- Logs carry `X-Correlation-ID`, invoice id and `Idempotency-Key`. Oracle error detail stays in the log only.
- All settings come from environment variables; see `backend/GlDateAdapter/.env.example`.

**Steps**
1. On an Oracle clone run `database/oracle-gl-date-procedure-verify.sql`; EBS/Payables must confirm the procedure uses supported APIs and updates header, lines and distributions.
2. `dotnet build backend/GlDateAdapter` and `dotnet build backend/BusinessPartnerPortal.Api`.
3. Deploy the adapter on an internal server with HTTPS (port 5443), set the variables, keep `ADAPTER_PROCEDURE_APPROVED=false` until step 1 is signed off, then set it to `true`.
4. Portal `.env`: `GL_DATE_UPDATE_API_URL=https://<adapter-host>:5443/invoices/{invoiceId}/gl-date` and `GL_DATE_UPDATE_API_TOKEN=<same as ADAPTER_TOKEN>`.
5. On the clone: submit → approve → expect `UPDATED`, then check the date in Oracle. Only then go to production.

**Verify during testing:** whether the procedure commits itself (adapter commit is harmless either way), and the AP/XLA accounting restrictions (the adapter pre-check does not replace the procedure's own validation).
