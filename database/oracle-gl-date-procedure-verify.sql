-- READ-ONLY diagnostics for the proposed APPS.XX_UPDATE_INVOICE_GL_DATE. Run in Oracle EBS (e.g. DEV/TEST clone) as APPS or a read-only user.
-- Nothing here changes data. Review the output with the Oracle EBS / Payables functional team BEFORE enabling the adapter.

-- 1. Does the object exist, is it VALID, who owns it?
SELECT owner, object_name, object_type, status, last_ddl_time
FROM   all_objects WHERE object_name = 'XX_UPDATE_INVOICE_GL_DATE';

-- 2. Signature: expected p_invoice_id, p_gl_date, p_user_id, p_resp_id, p_resp_appl_id (IN) and p_status, p_message (OUT).
SELECT position, argument_name, data_type, in_out
FROM   all_arguments WHERE object_name = 'XX_UPDATE_INVOICE_GL_DATE' AND owner = 'APPS' ORDER BY position;

-- 3. Implementation: review the source. It must use a supported API (AP/XLA/Oracle-supported packages) and must NOT contain
--    direct UPDATE/DELETE on AP_INVOICES_ALL, AP_INVOICE_LINES_ALL, AP_INVOICE_DISTRIBUTIONS_ALL or XLA tables.
SELECT line, text FROM all_source WHERE name = 'XX_UPDATE_INVOICE_GL_DATE' AND owner = 'APPS' ORDER BY type, line;
SELECT COUNT(*) AS suspicious_direct_dml_lines
FROM   all_source
WHERE  name = 'XX_UPDATE_INVOICE_GL_DATE' AND owner = 'APPS'
AND    REGEXP_LIKE(UPPER(text), '(UPDATE|DELETE|INSERT)\s+(INTO\s+)?(AP|XLA)\.?\w*\s*(AP_INVOICE|XLA_)|UPDATE\s+AP_INVOICE');

-- 4. Execute grant for the adapter's database user.
SELECT grantee, privilege FROM all_tab_privs WHERE table_name = 'XX_UPDATE_INVOICE_GL_DATE';

-- 5. Responsibility used by the adapter must be an AP responsibility for the invoice's operating unit (value of p_resp_id / p_resp_appl_id=200).
SELECT responsibility_id, responsibility_name, application_id FROM fnd_responsibility_vl WHERE application_id = 200 AND end_date IS NULL;
