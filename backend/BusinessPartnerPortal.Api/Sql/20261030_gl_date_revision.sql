-- Run once in the portal PostgreSQL database (NOT Oracle).
CREATE TABLE IF NOT EXISTS gl_date_revision_requests (
 id uuid PRIMARY KEY,
 requested_by uuid NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 revised_gl_date date NOT NULL,
 reason text NOT NULL,
 status varchar(40) NOT NULL DEFAULT 'PENDING_APPROVAL',
 decided_by uuid NULL,
 decided_at timestamptz NULL,
 rejection_remarks text NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS gl_date_revision_items (
 id uuid PRIMARY KEY,
 request_id uuid NOT NULL REFERENCES gl_date_revision_requests(id),
 oracle_invoice_id numeric(18,0) NOT NULL,
 invoice_number text NOT NULL,
 org_id numeric(18,0) NOT NULL,
 ledger_id numeric(18,0) NOT NULL,
 original_gl_date date NOT NULL,
 status varchar(40) NOT NULL DEFAULT 'PENDING_APPROVAL',
 oracle_error text NULL,
 processed_at timestamptz NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_gl_revision_active_invoice
 ON gl_date_revision_items (oracle_invoice_id)
 WHERE status IN ('PENDING_APPROVAL','APPROVED_PROCESSING','APPROVED_PENDING_INTEGRATION','UPDATE_FAILED');
CREATE INDEX IF NOT EXISTS ix_gl_revision_request_status ON gl_date_revision_requests(status, requested_at DESC);
CREATE TABLE IF NOT EXISTS gl_date_revision_audit (
 id uuid PRIMARY KEY,
 request_id uuid NOT NULL REFERENCES gl_date_revision_requests(id),
 actor_id uuid NOT NULL,
 event_type varchar(50) NOT NULL,
 detail text NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
