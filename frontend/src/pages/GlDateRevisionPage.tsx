import { useCallback, useEffect, useMemo, useState } from "react";
import { api, getApiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthContext";

type Invoice = { invoiceId: number; invoiceNumber: string; orgId: number; ledgerId: number; currentGlDate: string; paymentStatus: string };
type RequestRow = { id: string; requestedBy: string; requestedAt: string; revisedGlDate: string; reason: string; status: string;
  decidedAt: string | null; rejectionRemarks: string | null; invoiceId: number; invoiceNumber: string; itemStatus: string; oracleError: string | null };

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
    x.invoiceNumber.toLowerCase().includes(search.toLowerCase()) || String(x.invoiceId).includes(search)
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

  return (
    <div className="gl-revision-page" style={{ padding: 24, maxWidth: 1400, margin: "0 auto" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
        <div><h1 style={{ margin: 0 }}>GL Date Revision</h1><p style={{ color: "#64748b" }}>Finance requests, approvals and Oracle update tracking</p></div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 20 }}>
        {([ ["request","Request Revision"], ["approvals","Pending Approvals"], ["history","Request History"] ] as const).map(([key,label]) =>
          <button key={key} type="button" onClick={() => setTab(key)} style={{ padding: "10px 16px", borderRadius: 8, border: "1px solid #d1d5db", background: tab === key ? "#087e4a" : "#fff", color: tab === key ? "#fff" : "#334155" }}>{label}</button>
        )}
      </div>
      {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}
      {message && <p role="status" style={{ color: "#047857" }}>{message}</p>}
      {tab === "request" && <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 12 }}>
          <h2 style={{ fontSize: 18, margin: 0 }}>Eligible UNPAID Invoices ({selected.length} selected)</h2>
          <input aria-label="Search invoices" placeholder="Search invoice number / ID" value={search} onChange={e => setSearch(e.target.value)} style={{ padding: 9, border: "1px solid #cbd5e1", borderRadius: 8 }} />
        </div>
        <div style={{ overflowX: "auto", maxHeight: 450, overflowY: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
          <thead><tr><th><input type="checkbox" aria-label="Select all visible" checked={allChecked} onChange={e => setSelected(prev => e.target.checked ? [...new Set([...prev, ...filtered.map(x => x.invoiceId)])] : prev.filter(id => !filtered.some(x => x.invoiceId === id)))} /></th><th>Invoice</th><th>Oracle ID</th><th>Current GL Date</th><th>Payment</th></tr></thead>
          <tbody>{filtered.map(inv => <tr key={inv.invoiceId} style={{ borderTop: "1px solid #e2e8f0" }}>
            <td style={{ padding: 10 }}><input type="checkbox" aria-label={`Select ${inv.invoiceNumber}`} checked={selected.includes(inv.invoiceId)} onChange={e => setSelected(prev => e.target.checked ? [...prev, inv.invoiceId] : prev.filter(x => x !== inv.invoiceId))} /></td>
            <td>{inv.invoiceNumber}</td><td>{inv.invoiceId}</td><td>{inv.currentGlDate.slice(0,10)}</td><td><span style={{ color: "#b45309" }}>UNPAID</span></td>
          </tr>)}</tbody></table>{!filtered.length && <p>No eligible invoices found.</p>}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 16, marginTop: 22 }}>
          <label>Revised GL Date <input type="date" value={date} onChange={e => setDate(e.target.value)} style={{ display: "block", padding: 10, width: "100%", marginTop: 5 }} /></label>
          <label>Selected Invoices <strong style={{ display: "block", marginTop: 12 }}>{selected.length}</strong></label>
        </div>
        <label style={{ display: "block", marginTop: 15 }}>Reason / Description <textarea value={reason} maxLength={2000} onChange={e => setReason(e.target.value)} rows={3} style={{ display: "block", width: "100%", marginTop: 5, padding: 10 }} /></label>
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 15 }}>
          <button type="button" disabled={loading || !selected.length || !date || !reason.trim()} onClick={() => run(async () => {
            await api.post("/gl-date-revisions/requests", { invoiceIds: selected, revisedGlDate: date, reason });
            setSelected([]); setDate(""); setReason(""); setTab("history");
          }, "GL Date revision request submitted for approval.")} style={{ background: "#087e4a", color: "white", padding: "12px 18px", border: 0, borderRadius: 8, opacity: loading || !selected.length || !date || !reason.trim() ? .5 : 1 }}>Submit Request</button>
        </div>
      </div>}
      {tab === "approvals" && <div>
        {!isHead && <p>Only Finance Head can approve or reject requests.</p>}
        {isHead && !groups.some(g => g.first.status === "PENDING_APPROVAL") && <p>No pending approvals.</p>}
        {isHead && groups.filter(g => g.first.status === "PENDING_APPROVAL").map(g => <div key={g.id} style={{ background: "white", border: "1px solid #e2e8f0", padding: 20, borderRadius: 12, marginBottom: 12 }}>
          <strong>{g.items.map(x => x.invoiceNumber).join(", ")}</strong><p>Revised Date: {g.first.revisedGlDate} · Requested: {g.first.requestedAt.slice(0,10)}</p>
          <p>Reason: {g.first.reason}</p>
          <textarea aria-label="Rejection remarks" placeholder="Mandatory remarks when rejecting" value={remarks[g.id] ?? ""} onChange={e => setRemarks(prev => ({ ...prev, [g.id]: e.target.value }))} rows={2} style={{ display: "block", width: "100%", padding: 10, marginBottom: 12 }} />
          <div style={{ display: "flex", gap: 10 }}>
            <button type="button" disabled={loading || g.first.requestedBy === user?.id} onClick={() => run(() => api.post(`/gl-date-revisions/requests/${g.id}/approve`, {}), "Request approved; Oracle processing status refreshed.")}>Approve</button>
            <button type="button" disabled={loading || g.first.requestedBy === user?.id || !(remarks[g.id] ?? "").trim()} onClick={() => run(() => api.post(`/gl-date-revisions/requests/${g.id}/reject`, { remarks: remarks[g.id] }), "Request rejected.")}>Reject</button>
          </div>
        </div>)}
      </div>}
      {tab === "history" && <div style={{ overflowX: "auto", background: "#fff", borderRadius: 12, padding: 16, border: "1px solid #e2e8f0" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}><thead><tr><th>Invoice</th><th>Requested Date</th><th>Reason</th><th>Status</th><th>Remarks / Error</th><th>Action</th></tr></thead>
          <tbody>{rows.map((r,i) => <tr key={`${r.id}-${i}`} style={{ borderTop: "1px solid #e2e8f0" }}>
            <td style={{ padding: 12 }}>{r.invoiceNumber}</td><td>{r.revisedGlDate}</td><td>{r.reason}</td><td>{statusLabel[r.itemStatus] ?? r.itemStatus}</td><td>{r.rejectionRemarks ?? r.oracleError ?? "—"}</td>
            <td>{isHead && ["UPDATE_FAILED", "APPROVED_PENDING_INTEGRATION"].includes(r.itemStatus) && <button type="button" disabled={loading} onClick={() => run(() => api.post(`/gl-date-revisions/requests/${r.id}/retry`, {}), "Oracle processing retried.")}>Retry</button>}</td>
          </tr>)}</tbody></table>{!rows.length && <p>No revision requests yet.</p>}
      </div>}
    </div>
  );
}
