-- GL Date Revision: Oracle integration tracking. Run once on the portal PostgreSQL database (NOT Oracle). Idempotent.
ALTER TABLE gl_date_revision_items
  ADD COLUMN IF NOT EXISTS attempt_count int NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS correlation_id text NULL,
  ADD COLUMN IF NOT EXISTS adapter_status text NULL,
  ADD COLUMN IF NOT EXISTS adapter_message text NULL,
  ADD COLUMN IF NOT EXISTS verified_gl_date date NULL;

ALTER TABLE gl_date_revision_audit
  ADD COLUMN IF NOT EXISTS item_id uuid NULL,
  ADD COLUMN IF NOT EXISTS correlation_id text NULL;

CREATE INDEX IF NOT EXISTS ix_gl_revision_audit_request ON gl_date_revision_audit(request_id, created_at);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_gl_revision_request_status') THEN
    ALTER TABLE gl_date_revision_requests ADD CONSTRAINT ck_gl_revision_request_status
      CHECK (status IN ('PENDING_APPROVAL','REJECTED','APPROVED_PROCESSING','APPROVED_PENDING_INTEGRATION','UPDATED','UPDATE_FAILED'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_gl_revision_item_status') THEN
    ALTER TABLE gl_date_revision_items ADD CONSTRAINT ck_gl_revision_item_status
      CHECK (status IN ('PENDING_APPROVAL','REJECTED','APPROVED_PROCESSING','APPROVED_PENDING_INTEGRATION','UPDATED','UPDATE_FAILED'));
  END IF;
END $$;
