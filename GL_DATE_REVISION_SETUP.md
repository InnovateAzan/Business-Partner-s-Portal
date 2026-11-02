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
