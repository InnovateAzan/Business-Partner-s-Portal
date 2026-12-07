import { StatusBadge } from "../components/StatusBadge";
import { EmptyState } from "../components/EmptyState";
import { LoadingButton } from "../components/LoadingButton";
import { toast } from "../lib/ui";
import "./GlDateRevisionPage.css";
import { ListToolbar } from "../components/ListToolbar";
import { ActionIconButton } from "../components/ActionIconButton";
import { InvoiceRequestDetailsModal, type FinanceInvoiceRow } from "../components/InvoiceRequestDetailsModal";
import { getLiveDashboard, getInvoiceDocuments, viewInvoiceDocument, downloadInvoiceDocument, type InvoiceDocumentDto } from "../api/portal";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api, getApiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";

type Invoice = { invoiceId: number; invoiceNumber: string; orgId: number; ledgerId: number; currentGlDate: string; paymentStatus: string;
  vendor?: string | null; invoiceDate?: string | null; amount?: number | null; currency?: string | null; description?: string | null; lines?: number; distributions?: number };
type RequestRow = { id: string; requestedBy: string; requestedAt: string; revisedGlDate: string; reason: string; status: string;
  decidedAt: string | null; rejectionRemarks: string | null; invoiceId: number; invoiceNumber: string; itemStatus: string; oracleError: string | null;
  attemptCount?: number; verifiedGlDate?: string | null };
type ProcessResult = { requestId: string; status: string; message: string; adapterConfigured: boolean;
  items: { invoiceId: number; invoiceNumber: string; status: string; error: string | null }[] };

const statusLabel: Record<string,string> = {
  PENDING_APPROVAL: "Pending Approval", REJECTED: "Rejected", APPROVED_PENDING_INTEGRATION: "Approved – Awaiting Oracle",
  APPROVED_PROCESSING: "Processing", UPDATE_FAILED: "Update Failed", UPDATED: "Updated"
};

export function GlDateRevisionPage() {
  const { user } = useAuth();
  const [tab, setTab] = useState<"request" | "approvals" | "history">("request");
  const [eligible, setEligible] = useState<Invoice[]>([]);
  const [rows, setRows] = useState<RequestRow[]>([]);
  const [isHead, setIsHead] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [remarks, setRemarks] = useState<Record<string,string>>({});
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [detailInvoice, setDetailInvoice] = useState<FinanceInvoiceRow | null>(null);
  const [detailDocuments, setDetailDocuments] = useState<InvoiceDocumentDto[]>([]);
  const [detailLoading, setDetailLoading] = useState<number | null>(null);
  const [oracleDetail, setOracleDetail] = useState<Invoice | null>(null);
  const [portalNote, setPortalNote] = useState("");
  const [documentActionId, setDocumentActionId] = useState<string | null>(null);

  useEffect(() => {
    if (!detailInvoice) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setDetailInvoice(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [detailInvoice]);

  async function openInvoiceDetails(inv: Invoice) {
    setDetailLoading(inv.invoiceId);
    setError("");
    try {
      const [dashboard, documents] = await Promise.all([getLiveDashboard(), getInvoiceDocuments()]);
      const matches = ((dashboard?.finance?.invoices || []) as FinanceInvoiceRow[]).filter(
        row => row.invoiceNumber.trim().toLowerCase() === inv.invoiceNumber.trim().toLowerCase()
      );
      if (matches.length !== 1) {
        setPortalNote("This invoice was not submitted through the vendor portal, so there is no portal record or documents for it.");
        return;
      }
      setOracleDetail(null);
      setDetailInvoice(matches[0]);
      setDetailDocuments((documents || []).filter(doc => doc.invoiceId === matches[0].id));
    } catch (e) { setError(getApiErrorMessage(e)); }
    finally { setDetailLoading(null); }
  }

  async function documentAction(doc: InvoiceDocumentDto, action: "view" | "download") {
    setDocumentActionId(doc.id);
    try {
      if (action === "view") await viewInvoiceDocument(doc);
      else await downloadInvoiceDocument(doc);
    } catch (e) { toast.error(getApiErrorMessage(e)); }
    finally { setDocumentActionId(null); }
  }


  const refresh = useCallback(async () => {
    const [invoices, requests] = await Promise.all([
      api.get<Invoice[]>("/gl-date-revisions/eligible"),
      api.get<{ isFinanceHead: boolean; rows: RequestRow[] }>("/gl-date-revisions/requests")
    ]);
    setEligible(invoices.data);
    setRows(requests.data.rows);
    setIsHead(requests.data.isFinanceHead);
    setSelected(prev => prev.filter(id => invoices.data.some(inv => inv.invoiceId === id)));
  }, []);

  useEffect(() => {
    let active = true;
    let inFlight = false;
    const update = async () => {
      if (inFlight || document.visibilityState === "hidden") return;
      inFlight = true;
      try {
        await refresh();
        if (active) setError("");
      } catch (e) {
        if (active) setError(getApiErrorMessage(e));
      } finally {
        inFlight = false;
      }
    };
    void update();
    const timer = window.setInterval(() => { void update(); }, 30000);
    return () => { active = false; window.clearInterval(timer); };
  }, [refresh]);

  const filtered = useMemo(() => eligible.filter(x =>
    x.invoiceNumber.toLowerCase().includes(search.toLowerCase()) || String(x.invoiceId).includes(search) ||
    (x.vendor ?? "").toLowerCase().includes(search.toLowerCase())
  ), [eligible, search]);
  const allChecked = filtered.length > 0 && filtered.every(x => selected.includes(x.invoiceId));
  const groups = useMemo(() => {
    const map = new Map<string, RequestRow[]>();
    for (const row of rows) map.set(row.id, [...(map.get(row.id) ?? []), row]);
    return [...map.entries()].map(([id, items]) => ({ id, items, first: items[0] }));
  }, [rows]);

  async function run(action: () => Promise<unknown>, success: string) {
    setLoading(true); setError(""); setMessage("");
    try { await action(); setMessage(success); await refresh(); }
    catch (e) { setError(getApiErrorMessage(e)); }
    finally { setLoading(false); }
  }

  // Approve/Retry run the Oracle update synchronously; report the real outcome (never claim success unless Oracle confirmed it).
  async function runProcessing(path: string, fallbackMessage: string) {
    setLoading(true); setError(""); setMessage("");
    try {
      const { data } = await api.post<ProcessResult>(path, {}, { timeout: 180000 });
      if (data.status === "UPDATED") setMessage(data.message || fallbackMessage);
      else setError(data.message || fallbackMessage);
      await refresh();
    } catch (e) { setError(getApiErrorMessage(e)); try { await refresh(); } catch { /* keep original error */ } }
    finally { setLoading(false); }
  }

  useEffect(() => { if (error) toast.error(error); }, [error]);
  useEffect(() => { if (message) toast.success(message); }, [message]);

  return (
    <div className="gl-revision-page" style={{ padding: 0, maxWidth: "none", margin: 0 }}>
      <div className="gl-page-head">
        <h2>GL Date Revision</h2>
  <div className="gl-tabs">
        {([ ["request","Request Revision"], ["approvals","Pending Approvals"], ["history","Request History"] ] as const).map(([key,label]) =>
          <button key={key} type="button" className={`gl-tab${tab === key ? " active" : ""}`} onClick={() => setTab(key)}>{label}</button>
        )}
      </div>
      </div>
      {tab === "request" && <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 20 }}>
        <div className="gl-form">
          <h2 className="gl-form-title">Submit Revision Request</h2>
        <div className="gl-form-grid">
          <label className="gl-field"><span>Revised GL Date</span><input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
          <div className="gl-field"><span>Selected Invoices</span><strong className="gl-count">{selected.length}</strong></div>
        </div>
        <label className="gl-field gl-field-wide"><span>Reason / Description</span><textarea value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} rows={3} placeholder="Why does the GL date need to change?" /></label>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 15 }}>
          <LoadingButton type="button" loading={loading} loadingLabel="Submitting…" disabled={!selected.length || !date || !reason.trim()} onClick={() => run(async () => {
            await api.post("/gl-date-revisions/requests", { invoiceIds: selected, revisedGlDate: date, reason });
            setSelected([]); setDate(""); setReason(""); setTab("history");
          }, "GL Date revision request submitted for approval.")} className="gl-submit">Submit Request</LoadingButton>
        </div>
        </div>
        <div className="gl-page-head" style={{ margin: "0 0 12px" }}>
          <h2 style={{ fontSize: 20 }}>Eligible Unpaid Invoices ({selected.length} Selected)</h2>
          <div style={{ flex: "0 0 auto" }}><ListToolbar searchValue={search} onSearchChange={setSearch} searchPlaceholder="Search invoice number / ID" filters={[]} /></div>
        </div>
        <div style={{ overflowX: "auto", maxHeight: 450, overflowY: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
          <thead style={{ position: "sticky", top: 0, zIndex: 3, background: "#f8fafc", boxShadow: "0 1px 0 #e2e8f0" }}><tr><th><input type="checkbox" aria-label="Select all visible" checked={allChecked} onChange={e => setSelected(prev => e.target.checked ? [...new Set([...prev, ...filtered.map(x => x.invoiceId)])] : prev.filter(id => !filtered.some(x => x.invoiceId === id)))} /></th><th>Invoice</th><th>Vendor</th><th>Oracle ID</th><th>Invoice Date</th><th>Amount</th><th>Current GL Date</th><th>Payment</th><th>Action</th></tr></thead>
          <tbody>{filtered.map(inv => <tr key={inv.invoiceId} className="gl-row" style={{ borderTop: "1px solid #e2e8f0" }} onDoubleClick={() => { setPortalNote(""); setOracleDetail(inv); }}>
            <td style={{ padding: 10 }} onDoubleClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${inv.invoiceNumber}`} checked={selected.includes(inv.invoiceId)} onChange={e => setSelected(prev => e.target.checked ? [...prev, inv.invoiceId] : prev.filter(x => x !== inv.invoiceId))} /></td>
            <td>{inv.invoiceNumber}</td><td>{inv.vendor || "—"}</td><td>{inv.invoiceId}</td><td>{inv.invoiceDate ? inv.invoiceDate.slice(0,10) : "—"}</td><td style={{ whiteSpace: "nowrap" }}>{inv.amount != null ? `${inv.currency ?? ""} ${Number(inv.amount).toLocaleString()}`.trim() : "—"}</td><td>{inv.currentGlDate.slice(0,10)}</td><td><StatusBadge status="UNPAID" /></td>
            <td style={{ padding: 10 }}><ActionIconButton action="View" title="View Details" onClick={() => { setPortalNote(""); setOracleDetail(inv); }} /></td>
          </tr>)}</tbody></table>{!filtered.length && <EmptyState title={search ? "No invoices match your search" : "No eligible invoices"} hint={search ? "Try a different invoice number or vendor." : "Unpaid, unposted invoices will appear here."} action={search ? <button type="button" className="ui-btn-ghost" onClick={() => setSearch("")}>Clear search</button> : undefined} />}</div>
      </div>}
      {tab === "approvals" && <div>
        {!isHead && <p>Only Finance Head can approve or reject requests.</p>}
        {isHead && !groups.some(g => g.first.status === "PENDING_APPROVAL") && <EmptyState title="No pending approvals" hint="New revision requests will show up here for review." />}
        {isHead && groups.filter(g => g.first.status === "PENDING_APPROVAL").map(g => {
          const remark = remarks[g.id] ?? "";
          return (
          <div key={g.id} className="gl-appr-card">
            <div className="gl-appr-head">
              <div>
                <span className="gl-appr-label">Invoice</span>
                <strong className="gl-appr-title">{g.items.map(x => x.invoiceNumber).join(", ")}</strong>
              </div>
              <StatusBadge status="Pending Approval" />
            </div>
            <div className="gl-appr-meta">
              <div><span>Revised GL Date</span><b>{g.first.revisedGlDate}</b></div>
              <div><span>Requested On</span><b>{g.first.requestedAt.slice(0, 10)}</b></div>
              <div className="wide"><span>Reason</span><b>{g.first.reason || "-"}</b></div>
            </div>
            <label className="gl-appr-remarks">
              <span>Remarks <em>Required When Rejecting</em></span>
              <textarea aria-label="Rejection remarks" placeholder="Add remarks for this decision" value={remark} onChange={e => setRemarks(prev => ({ ...prev, [g.id]: e.target.value }))} rows={2} />
            </label>
            <div className="gl-appr-actions">
              <button type="button" className="gl-appr-reject" disabled={loading || !remark.trim()} title={!remark.trim() ? "Enter remarks to reject" : undefined} onClick={() => run(() => api.post(`/gl-date-revisions/requests/${g.id}/reject`, { remarks: remark }), "Request rejected.")}>Reject</button>
              <button type="button" className="gl-appr-approve" disabled={loading} onClick={() => void runProcessing(`/gl-date-revisions/requests/${g.id}/approve`, "Request approved.")}>Approve</button>
            </div>
          </div>);
        })}
      </div>}
      {tab === "history" && <div style={{ overflowX: "auto", background: "#fff", borderRadius: 12, padding: 16, border: "1px solid #e2e8f0" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}><thead><tr><th>Invoice</th><th>Requested Date</th><th>Reason</th><th>Status</th><th>Remarks / Error</th><th>Action</th></tr></thead>
          <tbody>{rows.map((r,i) => <tr key={`${r.id}-${i}`} style={{ borderTop: "1px solid #e2e8f0" }}>
            <td style={{ padding: 12 }}>{r.invoiceNumber}</td><td>{r.revisedGlDate}</td><td>{r.reason}</td><td><StatusBadge status={r.itemStatus} label={statusLabel[r.itemStatus] ?? r.itemStatus} /></td><td>{r.rejectionRemarks ?? r.oracleError ?? "—"}</td>
            <td>{isHead && ["UPDATE_FAILED", "APPROVED_PENDING_INTEGRATION", "APPROVED_PROCESSING"].includes(r.itemStatus) && <ActionIconButton action="Retry" title="Retry Oracle Update" disabled={loading} onClick={() => void runProcessing(`/gl-date-revisions/requests/${r.id}/retry`, "Oracle processing retried.")} />}</td>
          </tr>)}</tbody></table>{!rows.length && <EmptyState title="No revision requests yet" hint="Submitted requests and their Oracle update status appear here." />}
      </div>}
      {oracleDetail && (
        <div className="gl-modal-backdrop" onClick={() => setOracleDetail(null)}>
          <div className="gl-modal" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
            <div className="gl-modal-head">
              <div><h3>{oracleDetail.invoiceNumber}</h3><span>Oracle invoice details</span></div>
              <button type="button" className="gl-modal-close" onClick={() => setOracleDetail(null)} aria-label="Close">×</button>
            </div>
            <dl className="gl-modal-grid">
              {([
                ["Vendor", oracleDetail.vendor || "—"],
                ["Oracle Invoice ID", String(oracleDetail.invoiceId)],
                ["Invoice Date", oracleDetail.invoiceDate ? oracleDetail.invoiceDate.slice(0, 10) : "—"],
                ["Amount", oracleDetail.amount != null ? `${oracleDetail.currency ?? ""} ${Number(oracleDetail.amount).toLocaleString()}`.trim() : "—"],
                ["Current GL Date", oracleDetail.currentGlDate.slice(0, 10)],
                ["Payment Status", oracleDetail.paymentStatus],
                ["Org ID", String(oracleDetail.orgId)],
                ["Ledger ID", String(oracleDetail.ledgerId)],
                ["Invoice Lines", oracleDetail.lines != null ? String(oracleDetail.lines) : "—"],
                ["Distributions", oracleDetail.distributions != null ? String(oracleDetail.distributions) : "—"],
              ] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              <div className="gl-modal-wide"><dt>Description</dt><dd>{oracleDetail.description || "—"}</dd></div>
            </dl>
            {portalNote && <p className="gl-modal-note">{portalNote}</p>}
            <div className="gl-modal-actions">
              <button type="button" className="gl-modal-secondary" disabled={detailLoading === oracleDetail.invoiceId} onClick={() => { setPortalNote(""); void openInvoiceDetails(oracleDetail); }}>
                {detailLoading === oracleDetail.invoiceId ? "Loading portal record…" : "Open Portal Record & Documents"}
              </button>
              <button type="button" className="gl-submit" onClick={() => setOracleDetail(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
      <InvoiceRequestDetailsModal
        invoice={detailInvoice}
        documents={detailDocuments}
        documentActionId={documentActionId}
        onClose={() => setDetailInvoice(null)}
        onViewDocument={doc => void documentAction(doc, "view")}
        onDownloadDocument={doc => void documentAction(doc, "download")}
      />
    </div>
  );
}
