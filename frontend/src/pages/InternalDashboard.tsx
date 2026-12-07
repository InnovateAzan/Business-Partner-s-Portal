import { QcDetailsModal } from "../components/QcDetailsModal";
import { StatusBadge } from "../components/StatusBadge";
import { useGlobalFilter, setGlobalFilter, clearGlobalFilter, AGE_BUCKETS as GF_BUCKETS } from "../lib/globalFilter";
import { CountUp, ClickableCard, DonutChart, BarList, FilterChips } from "../components/dashboard/CrossFilter";
import { PageSkeleton } from "../components/PageSkeleton";
import { ActionIconButton } from "../components/ActionIconButton";
import { useEffect, useMemo, useState } from "react";

import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icons";

import { useAuth } from "../auth/AuthContext";

import { getLiveDashboard } from "../api/portal";

import { getQcPendingGrns } from "../api/supplyChain";

import type { QcPendingGrn } from "../api/supplyChain";



type DashboardData = any;

type TabKey = string;



function formatDate(value?: string | null) {

  if (!value) return "-";

  const d = new Date(value);

  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

}

function formatMoney(value?: number | null) { return Number(value || 0).toLocaleString(); }

function pct(part: number, total: number) { return total ? `${((part / total) * 100).toFixed(1)}%` : "0.0%"; }

function StatusPill({ value }: { value: string }) {

  const v = (value || "-").toLowerCase();

  const cls =

    v.includes("reject") || v.includes("fail") || v.includes("cancel") || v.includes("disabled")

      ? "red"

      : v.includes("processing") || v.includes("review") || v.includes("partial") || v.includes("not invoiced")

        ? "blue"

        : "green";

  return <StatusBadge status={String((value || "-") || "")} />;

}

function PaymentStatusPill({ value }: { value?: string | null }) {
  return <StatusBadge status={value || ""} />;
}

function TrendBars({ rows, leftLabel, rightLabel }: { rows: any[]; leftLabel: string; rightLabel: string }) {

  const leftKey = leftLabel === "Purchase Orders" ? "purchaseOrders" : "submitted";

  const rightKey = rightLabel === "GRNs" ? "grns" : rightLabel === "Approved" ? "approved" : "integrated";

  const max = Math.max(1, ...rows.flatMap(r => [Number(r[leftKey] || 0), Number(r[rightKey] || 0)]));

  return <div className="role-trend-chart">

    <div className="role-chart-legend"><span><i className="light" />{leftLabel}</span><span><i className="dark" />{rightLabel}</span></div>

    <div className="role-bars">{rows.map((r) => <div className="role-bar-group" key={r.month}>

      <div className="role-bar-pair"><b style={{ height: `${Math.max(4, Number(r[leftKey] || 0) / max * 145)}px` }} /><b className="dark" style={{ height: `${Math.max(4, Number(r[rightKey] || 0) / max * 145)}px` }} /></div><span>{r.month}</span>

    </div>)}</div>

  </div>;

}

function ApprovalTurnaroundChart({ rows }: { rows: any[] }) {

  const [period, setPeriod] = useState<3 | 6 | 12>(6);



  const chartRows = useMemo(() => {

    const allRows = Array.isArray(rows) ? rows : [];

    return allRows.slice(-period);

  }, [rows, period]);



  const width = 560;

  const height = 240;

  const left = 52;

  const right = 20;

  const top = 32;

  const bottom = 44;

  const plotWidth = width - left - right;

  const plotHeight = height - top - bottom;



  const numericValues = chartRows

    .map((row) => row?.averageDays)

    .filter((value) => value !== null && value !== undefined)

    .map((value) => Number(value))

    .filter((value) => Number.isFinite(value));



  const dataMax = numericValues.length ? Math.max(...numericValues) : 0;

  const yMax = Math.max(6, Math.ceil(dataMax));

  const yTicks = Array.from({ length: 7 }, (_, index) => index);



  const points = chartRows.map((row, index) => {

    const x = chartRows.length <= 1

      ? left + plotWidth / 2

      : left + (index / (chartRows.length - 1)) * plotWidth;



    const rawValue = row?.averageDays;

    const hasData =

      Number(row?.approvedCount || 0) > 0 &&

      rawValue !== null &&

      rawValue !== undefined &&

      Number.isFinite(Number(rawValue));



    const value = hasData ? Number(rawValue) : null;

    const y = value === null

      ? top + plotHeight

      : top + plotHeight - (value / yMax) * plotHeight;



    return { x, y, value, row, hasData };

  });



  const lineSegments: string[] = [];

  let currentSegment: string[] = [];



  points.forEach((point) => {

    if (!point.hasData) {

      if (currentSegment.length) {

        lineSegments.push(currentSegment.join(" "));

        currentSegment = [];

      }

      return;

    }



    currentSegment.push(

      `${currentSegment.length === 0 ? "M" : "L"} ${point.x} ${point.y}`

    );

  });



  if (currentSegment.length) {

    lineSegments.push(currentSegment.join(" "));

  }



  const activePoints = points.filter((point) => point.hasData);

  const canFillArea = activePoints.length > 1 && activePoints.length === points.length;

  const areaPath = canFillArea

    ? `${lineSegments[0]} L ${activePoints[activePoints.length - 1].x} ${top + plotHeight} L ${activePoints[0].x} ${top + plotHeight} Z`

    : "";



  const label = `Last ${period} Months`;



  return (

    <div style={{ width: "100%", paddingTop: 2 }}>

      <div

        style={{

          display: "flex",

          justifyContent: "space-between",

          alignItems: "flex-start",

          gap: 12,

          marginBottom: 4,

        }}

      >

        <div>

          <h3 style={{ margin: 0 }}>Average Approval Turnaround Time</h3>

          <p style={{ margin: "3px 0 0", fontSize: 12, color: "#64748b" }}>

            Average days from submission to approval ({label})

          </p>

        </div>



        <div

          style={{

            position: "relative",

            display: "inline-flex",

            alignItems: "center",

            minWidth: 142,

            height: 36,

            border: "1px solid #dbe3df",

            borderRadius: 8,

            background: "#ffffff",

            color: "#334155",

            boxShadow: "0 1px 2px rgba(15, 23, 42, 0.04)",

          }}

        >

          <svg

            width="15"

            height="15"

            viewBox="0 0 24 24"

            fill="none"

            stroke="currentColor"

            strokeWidth="1.8"

            strokeLinecap="round"

            strokeLinejoin="round"

            aria-hidden="true"

            style={{ position: "absolute", left: 10, pointerEvents: "none" }}

          >

            <rect x="3" y="5" width="18" height="16" rx="2" />

            <path d="M16 3v4M8 3v4M3 11h18" />

          </svg>



          <select

            value={period}

            onChange={(event) => setPeriod(Number(event.target.value) as 3 | 6 | 12)}

            aria-label="Approval turnaround period"

            style={{

              width: "100%",

              height: "100%",

              border: 0,

              outline: 0,

              appearance: "none",

              WebkitAppearance: "none",

              background: "transparent",

              padding: "0 30px 0 34px",

              fontSize: 11.5,

              fontWeight: 500,

              color: "#334155",

              cursor: "pointer",

            }}

          >

            <option value={3}>Last 3 Months</option>

            <option value={6}>Last 6 Months</option>

            <option value={12}>Last 12 Months</option>

          </select>



          <svg

            width="14"

            height="14"

            viewBox="0 0 24 24"

            fill="none"

            stroke="currentColor"

            strokeWidth="2"

            strokeLinecap="round"

            strokeLinejoin="round"

            aria-hidden="true"

            style={{ position: "absolute", right: 9, pointerEvents: "none" }}

          >

            <path d="m6 9 6 6 6-6" />

          </svg>

        </div>

      </div>



      <svg

        viewBox={`0 0 ${width} ${height}`}

        role="img"

        aria-label={`Average approval turnaround time during the last ${period} months`}

        style={{ width: "100%", height: 220, display: "block", overflow: "visible" }}

      >

        <defs>

          <linearGradient id="approvalTurnaroundFill" x1="0" y1="0" x2="0" y2="1">

            <stop offset="0%" stopColor="#16a34a" stopOpacity="0.20" />

            <stop offset="100%" stopColor="#16a34a" stopOpacity="0.02" />

          </linearGradient>

        </defs>



        {yTicks.map((tick) => {

          const value = (yMax / 6) * tick;

          const y = top + plotHeight - (value / yMax) * plotHeight;

          return (

            <g key={tick}>

              <line

                x1={left}

                x2={width - right}

                y1={y}

                y2={y}

                stroke="#edf2ef"

                strokeWidth="1"

              />

              <text

                x={left - 10}

                y={y + 4}

                textAnchor="end"

                fontSize="10"

                fill="#64748b"

              >

                {Number.isInteger(value) ? value : value.toFixed(1)}

              </text>

            </g>

          );

        })}



        <line

          x1={left}

          x2={left}

          y1={top}

          y2={top + plotHeight}

          stroke="#cbd5e1"

          strokeWidth="1"

        />

        <line

          x1={left}

          x2={width - right}

          y1={top + plotHeight}

          y2={top + plotHeight}

          stroke="#cbd5e1"

          strokeWidth="1"

        />



        <text

          x="14"

          y={top + plotHeight / 2}

          transform={`rotate(-90 14 ${top + plotHeight / 2})`}

          textAnchor="middle"

          fontSize="10"

          fill="#475569"

        >

          Days

        </text>



        {areaPath && <path d={areaPath} fill="url(#approvalTurnaroundFill)" />}



        {lineSegments.map((path, index) => (

          <path

            key={index}

            d={path}

            fill="none"

            stroke="#16a34a"

            strokeWidth="2.5"

            strokeLinecap="round"

            strokeLinejoin="round"

          />

        ))}



        {points.map((point, index) => (

          <g key={`${point.row.month}-${index}`}>

            {point.hasData && (

              <>

                <circle cx={point.x} cy={point.y} r="4.5" fill="#16a34a" />

                <circle cx={point.x} cy={point.y} r="9" fill="transparent">

                  <title>

                    {point.row.month}: {point.value!.toFixed(1)} days ({point.row.approvedCount} approved)

                  </title>

                </circle>

                <text

                  x={point.x}

                  y={Math.max(14, point.y - 11)}

                  textAnchor="middle"

                  fontSize="10.5"

                  fontWeight="700"

                  fill="#0f172a"

                >

                  {point.value!.toFixed(1)}

                </text>

              </>

            )}



            <text

              x={point.x}

              y={top + plotHeight + 23}

              textAnchor="middle"

              fontSize="10.5"

              fill="#64748b"

            >

              {point.row.month}

            </text>

          </g>

        ))}



        {activePoints.length === 0 && (

          <text

            x={left + plotWidth / 2}

            y={top + plotHeight / 2}

            textAnchor="middle"

            fontSize="12"

            fill="#94a3b8"

          >

            No approved invoices in this period.

          </text>

        )}

      </svg>

    </div>

  );

}



function VendorBars({ title, rows }: { title: string; rows: any[] }) {

  const max = Math.max(1, ...rows.map(r => Number(r.amount || 0)));

  return <div className="role-panel"><h3>{title}</h3><div className="role-vendor-bars">

    {rows.length ? rows.map(r => <div className="role-vendor-row" key={`${r.vendorId}-${r.vendorName}`}><span>{r.vendorName}</span><div><b style={{ width: `${Number(r.amount || 0) / max * 100}%` }} /></div><strong>PKR {formatMoney(r.amount)}</strong></div>) : <p className="empty">No live vendor data available.</p>}

  </div></div>;

}

function Kpi({ icon, label, value, tone }: { icon: string; label: string; value: number; tone: string }) {

  return <div className={`role-kpi role-kpi-card-${tone}`}><span className={`role-kpi-icon ${tone}`}><Icon name={icon} size={24} /></span><div><small>{label}</small><strong><CountUp value={Number(value || 0)} /></strong></div></div>;

}

function Pager({ page, pages, total, pageSize, onPage }: { page: number; pages: number; total: number; pageSize: number; onPage: (n:number)=>void }) {

  const start = total ? (page - 1) * pageSize + 1 : 0, end = Math.min(total, page * pageSize);

  const buttons = Array.from({length: Math.min(5, pages)}, (_,i) => Math.min(Math.max(1, page - 2) + i, pages)).filter((n,i,a)=>a.indexOf(n)===i);

  return <div className="role-pagination"><span>Showing {start} to {end} of {total.toLocaleString()} records</span><div><button disabled={page<=1} onClick={()=>onPage(page-1)}>‹</button>{buttons.map(n=><button key={n} className={n===page?"active":""} onClick={()=>onPage(n)}>{n}</button>)}{pages>5&&<><em>…</em><button onClick={()=>onPage(pages)}>{pages}</button></>}<button disabled={page>=pages} onClick={()=>onPage(page+1)}>›</button></div></div>;

}



const FINANCE_STATUS: Record<string, { label: string; color: string }> = {
  pending: { label: "Pending for Approval", color: "#f59e0b" },
  approved: { label: "Approved", color: "#2563eb" },
  rejected: { label: "Rejected", color: "#ef4444" },
  cancelled: { label: "Cancelled", color: "#94a3b8" },
  paid: { label: "Paid", color: "#16a34a" },
};
const statusKeyOf = (label: string) => Object.keys(FINANCE_STATUS).find((k) => FINANCE_STATUS[k].label === label) || "";

const AGE_BUCKETS = [
  { key: "0-3", label: "0–3 Days", min: 0, max: 3, color: "#2563eb" },
  { key: "4-7", label: "4–7 Days", min: 4, max: 7, color: "#2563eb" },
  { key: "8-14", label: "8–14 Days", min: 8, max: 14, color: "#f59e0b" },
  { key: "15+", label: "15+ Days", min: 15, max: Infinity, color: "#ef4444" },
];
function ageDays(row: any) {
  const date = new Date(row.submissionDate || row.invoiceDate);
  return Number.isNaN(date.getTime()) ? 0 : Math.max(0, Math.floor((Date.now() - date.getTime()) / 86400000));
}
const bucketOf = (days: number) => AGE_BUCKETS.find((bucket) => days >= bucket.min && days <= bucket.max)?.key || "";

function FinanceDashboard({ data }: { data: any }) {
  const rows: any[] = data.invoices || [];
  const gf = useGlobalFilter();
  const { status, vendor, age } = gf;
  const setStatusState = (value: string) => setGlobalFilter({ status: value });
  const setVendor = (value: string) => setGlobalFilter({ vendor: value });
  const setAge = (value: string) => setGlobalFilter({ age: value });
  const setStatus = (value: string) => setGlobalFilter(value !== "pending" ? { status: value, age: "" } : { status: value });
  const clearAll = () => clearGlobalFilter();

  const matches = (row: any, skip: "status" | "vendor" | "age" | "") =>
    (skip === "status" || !status || statusKeyOf(row.status) === status) &&
    (skip === "vendor" || !vendor || row.vendorName === vendor) &&
    (skip === "age" || !age || (row.status === FINANCE_STATUS.pending.label && bucketOf(ageDays(row)) === age));

  const statusData = data.status || {};
  const baseCounts: Record<string, number> = {
    pending: Number(statusData.pending || 0), approved: Number(statusData.approved || 0), rejected: Number(statusData.rejected || 0),
    cancelled: Number(statusData.cancelled || 0), paid: Number(statusData.paid || 0),
  };
  const counts = useMemo(() => {
    if (!vendor && !age) return baseCounts;
    const out: Record<string, number> = { pending: 0, approved: 0, rejected: 0, cancelled: 0, paid: 0 };
    rows.filter((r) => matches(r, "status")).forEach((r) => { const k = statusKeyOf(r.status); if (k) out[k] += 1; });
    return out;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, vendor, age, data]);
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0) || Number(statusData.total || 0);
  const totalShown = vendor || age ? total : Number(statusData.total || total);

  const ageRows = useMemo(
    () => AGE_BUCKETS.map((bucket) => ({
      key: bucket.key, label: bucket.label, color: bucket.color,
      value: rows.filter((r) => r.status === FINANCE_STATUS.pending.label && (!vendor || r.vendorName === vendor) && bucketOf(ageDays(r)) === bucket.key).length,
    })),
    [rows, vendor]
  );

  const vendorRows = useMemo(() => {
    if (!status && !age) {
      return (data.topVendors || []).map((v: any) => ({ key: v.vendorName, label: v.vendorName, value: Number(v.amount || 0), display: `PKR ${formatMoney(v.amount)}` }));
    }
    const sums = new Map<string, number>();
    rows.filter((r) => matches(r, "vendor")).forEach((r) => sums.set(r.vendorName, (sums.get(r.vendorName) || 0) + Number(r.invoiceAmount || 0)));
    return [...sums.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([name, amount]) => ({ key: name, label: name, value: amount, display: `PKR ${formatMoney(amount)}` }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, status, age, data]);

  const tableRows = useMemo(() => rows.filter((r) => matches(r, "")), [rows, status, vendor, age]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = Boolean(status || vendor || age);
  const visible = tableRows.slice(0, filtered ? 25 : 10);

  const chips = [
    status ? { key: "status", label: "Status", value: FINANCE_STATUS[status].label } : null,
    vendor ? { key: "vendor", label: "Vendor", value: vendor } : null,
    age ? { key: "age", label: "Waiting", value: AGE_BUCKETS.find((b) => b.key === age)?.label || age } : null,
  ].filter(Boolean) as { key: string; label: string; value: string }[];
  const removeChip = (key: string) => { if (key === "status") setStatus(""); if (key === "vendor") setVendor(""); if (key === "age") setAge(""); };

  const kpi = (key: string, icon: string, label: string, value: number, tone: string) => (
    <ClickableCard active={status === key} dim={Boolean(status) && status !== key} onClick={() => setStatus(status === key ? "" : key)}>
      <Kpi icon={icon} label={label} value={value} tone={tone} />
    </ClickableCard>
  );

  return <div className="role-dashboard finance-dashboard">
    <section className="role-kpis" style={{ gridTemplateColumns: "repeat(6, minmax(0, 1fr))" }}>
      <ClickableCard active={!filtered} onClick={clearAll}>
        <Kpi icon="invoice" label="Total Invoices" value={vendor || age ? total : Number(data.kpis?.totalInvoices ?? totalShown)} tone="green" />
      </ClickableCard>
      {kpi("pending", "clock", "Pending for Approval", vendor || age ? counts.pending : Number(data.kpis?.pendingForApproval ?? counts.pending), "orange")}
      {kpi("approved", "check", "Approved", vendor || age ? counts.approved : Number(data.kpis?.approved ?? counts.approved), "blue")}
      {kpi("rejected", "alert", "Rejected", vendor || age ? counts.rejected : Number(data.kpis?.rejected ?? counts.rejected), "red")}
      {kpi("cancelled", "ban", "Cancelled", vendor || age ? counts.cancelled : Number(data.kpis?.cancelled ?? counts.cancelled), "purple")}
      {kpi("paid", "payment", "Paid", vendor || age ? counts.paid : Number(data.kpis?.paid ?? counts.paid), "green")}
    </section>
    <section className="role-analytics-grid">
      <div className="role-panel">
        <h3>Invoice Status</h3>
        <DonutChart
          segments={Object.keys(FINANCE_STATUS).map((k) => ({ key: k, label: FINANCE_STATUS[k].label, value: counts[k], color: FINANCE_STATUS[k].color }))}
          activeKey={status}
          onSelect={setStatus}
          centerValue={vendor || age ? total : totalShown}
          centerLabel="Total"
        />
      </div>
      <div className="role-panel">
        <h3>Pending Invoices By Age</h3>
        <p className="role-panel-sub">How Long Invoices Have Been Waiting For Approval</p>
        <BarList
          rows={ageRows.map((r) => ({ key: r.key, label: r.label, value: r.value, display: String(r.value), color: r.color }))}
          activeKey={age}
          onSelect={(key) => { if (key) { setStatusState("pending"); setAge(key); } else setAge(""); }}
          empty="No Pending Invoices."
        />
      </div>
      <div className="role-panel">
        <h3>Top Vendors (By Invoice Amount)</h3>
        <BarList rows={vendorRows} activeKey={vendor} onSelect={setVendor} empty="No Live Vendor Data Available." />
      </div>
    </section>
    <section className="role-table-card">
      <div className="role-tabs">
        <button className={!status ? "active" : ""} onClick={() => setStatus("")}>Recent Invoices</button>
        {Object.keys(FINANCE_STATUS).map((k) => (
          <button key={k} className={status === k ? "active" : ""} onClick={() => setStatus(status === k ? "" : k)}>{FINANCE_STATUS[k].label} ({counts[k]})</button>
        ))}
      </div>
      <div className="role-table-scroll">
        <table className="role-table">
          <thead>
            <tr>
              <th>Invoice No</th>
              <th>Vendor</th>
              <th>Invoice Date</th>
              <th>Amount (PKR)</th>
              <th>PO No(s)</th>
              <th>GRN No(s)</th>
              <th>Status</th>
              <th>Payment Status</th>
              <th>Voucher Number</th>
            </tr>
          </thead>
          <tbody>
            {visible.map((r: any) => <tr key={r.id}>
              <td>{r.invoiceNumber}</td>
              <td>{r.vendorName}</td>
              <td>{formatDate(r.invoiceDate)}</td>
              <td>{formatMoney(r.invoiceAmount)}</td>
              <td>{(r.poNumbers || []).join(", ") || "-"}</td>
              <td>{(r.grnNumbers || []).join(", ") || "-"}</td>
              <td><StatusPill value={r.status} /></td>
              <td><PaymentStatusPill value={r.paymentStatus} /></td>
              <td>{r.voucherNumber || "-"}</td>
            </tr>)}
            {!visible.length && <tr><td colSpan={9} className="empty">{filtered ? "No Invoices Match These Filters." : "No Live Records Available."}</td></tr>}
          </tbody>
        </table>
      </div>
      {tableRows.length > visible.length && <div className="role-table-note">Showing {visible.length} Of {tableRows.length.toLocaleString()} Invoices. Open Invoice Records To See Everything.</div>}
    </section>
  </div>;
}

function SupplyChainDashboard({ data }: { data: any }) {

  const navigate = useNavigate();

  const [qcAll, setQcAll] = useState<QcPendingGrn[]>([]);
  const gfs = useGlobalFilter();
  const vendorSel = gfs.vendor, poSel = gfs.po, ageSel = gfs.age;
  const setVendorSel = (v: string) => setGlobalFilter({ vendor: v });
  const setPoSel = (v: string) => setGlobalFilter({ po: v });
  const setAgeSel = (v: string) => setGlobalFilter({ age: v });
  const qcAge = (r: any) => { const d = new Date(r.grnDate || ""); return Number.isNaN(d.getTime()) ? 0 : Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000)); };
  const vKey = (r: any) => String(r.vendorName || r.oracleVendorId || r.portalVendorId || "").trim();
  const pass = (r: any, skip: string) => (skip === "v" || !vendorSel || vKey(r) === vendorSel) && (skip === "p" || !poSel || String(r.poNumber || "").trim() === poSel) && (skip === "a" || !ageSel || bucketOf(qcAge(r)) === ageSel);
  const qcRows = useMemo(() => qcAll.filter((r) => pass(r, "")), [qcAll, vendorSel, poSel, ageSel]); // eslint-disable-line react-hooks/exhaustive-deps
  const vendorBase = useMemo(() => qcAll.filter((r) => pass(r, "v")), [qcAll, poSel, ageSel]); // eslint-disable-line react-hooks/exhaustive-deps
  const poBase = useMemo(() => qcAll.filter((r) => pass(r, "p")), [qcAll, vendorSel, ageSel]); // eslint-disable-line react-hooks/exhaustive-deps
  const ageBase = useMemo(() => qcAll.filter((r) => pass(r, "a")), [qcAll, vendorSel, poSel]); // eslint-disable-line react-hooks/exhaustive-deps
  const anySel = Boolean(vendorSel || poSel || ageSel);
  const clearSel = () => clearGlobalFilter();

  const [qcLoading, setQcLoading] = useState(true);

  const [qcError, setQcError] = useState("");

  const [selectedQc, setSelectedQc] = useState<QcPendingGrn | null>(null);



  const [vendorLimit, setVendorLimit] = useState(5);
  const [poLimit, setPoLimit] = useState(10);

  const qcByVendor = useMemo(() => {
    const counts = new Map<string, { name: string; count: number }>();
    vendorBase.forEach((row) => {
      const id = String(row.oracleVendorId ?? row.portalVendorId ?? row.vendorName ?? "").trim();
      if (!id) return;
      const previous = counts.get(id);
      counts.set(id, { name: row.vendorName || id, count: (previous?.count ?? 0) + 1 });
    });
    return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [vendorBase]);

  const qcByPo = useMemo(() => {
    const counts = new Map<string, number>();
    poBase.forEach((row) => {
      const po = String(row.poNumber ?? "").trim();
      if (po) counts.set(po, (counts.get(po) ?? 0) + 1);
    });
    return [...counts].map(([po, count]) => ({ po, count }))
      .sort((a, b) => b.count - a.count || a.po.localeCompare(b.po));
  }, [poBase]);

  const qcPendingVendorCount = new Set(qcRows.map(vKey).filter(Boolean)).size;
  const vendorColors = ["#5499f7", "#8060f2", "#f46b9b", "#ffbf7a", "#36b6b0", "#9aa4b2"];
  const visibleVendorGroups = qcByVendor.slice(0, vendorLimit);
  const otherVendorCount = qcByVendor.slice(vendorLimit).reduce((sum, row) => sum + row.count, 0);
  const vendorSegments = [
    ...visibleVendorGroups.map((row, index) => ({ ...row, color: vendorColors[index % 5] })),
    ...(otherVendorCount ? [{ name: "Others", count: otherVendorCount, color: vendorColors[5] }] : []),
  ];
  let donutPosition = 0;
  const vendorDonutGradient = qcRows.length
    ? `conic-gradient(${vendorSegments.map((row) => {
        const from = donutPosition;
        donutPosition += row.count / qcRows.length * 100;
        return `${row.color} ${from}% ${donutPosition}%`;
      }).join(", ")})`
    : "conic-gradient(#e5e7eb 0% 100%)";

  const visiblePoGroups = qcByPo.slice(0, poLimit);
  const maxPoCount = Math.max(1, ...visiblePoGroups.map((row) => row.count));
  const recentOnboarded: any[] = (data.recentlyOnboardedVendors || []).slice(0, 5);

  const pendingVendors: any[] = (data.pendingVendorRequests || []).slice(0, 5);



  useEffect(() => {

    let active = true;



    setQcLoading(true);

    setQcError("");



    getQcPendingGrns()

      .then((rows) => {

        if (active) {

          setQcAll(Array.isArray(rows) ? rows : []);

        }

      })

      .catch((error: any) => {

        if (active) {

          setQcAll([]);

          setQcError(

            error?.response?.data?.message ||

            error?.message ||

            "Unable to load QC pending GRNs."

          );

        }

      })

      .finally(() => {

        if (active) setQcLoading(false);

      });



    return () => {

      active = false;

    };

  }, []);



  useEffect(() => {

    const onKeyDown = (event: KeyboardEvent) => {

      if (event.key === "Escape") setSelectedQc(null);

    };



    if (selectedQc) window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);

  }, [selectedQc]);



  const latestQcRows = useMemo(() => {

    return [...qcRows]

      .sort((a, b) => {

        const aDate = a.grnDate ? new Date(a.grnDate).getTime() : 0;

        const bDate = b.grnDate ? new Date(b.grnDate).getTime() : 0;

        return bDate - aDate;

      })

      .slice(0, 5);

  }, [qcRows]);



  return <div className="role-dashboard supply-dashboard">

    <section className="role-kpis" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>

      <Kpi icon="building" label="Total Vendors" value={data.kpis?.totalVendors} tone="green"/>

      <Kpi icon="admin" label="Active Portal Users" value={data.kpis?.activePortalUsers} tone="blue"/>

      <Kpi icon="history" label="QC Pending Vendors" value={qcPendingVendorCount} tone="purple"/>

      <Kpi icon="grn" label="QC Pending GRNs" value={qcRows.length} tone="orange"/>

    </section>



    <section className="role-analytics-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
      <div className="role-panel" style={{ minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 18 }}>
          <div>
            <h3 style={{ margin: 0 }}>QC Pending GRNs by Vendor</h3>
            <p style={{ fontSize: 12, color: "#64748b", margin: "5px 0 0" }}>Distribution of pending QC GRNs across vendors</p>
          </div>
          <select aria-label="Vendor chart limit" value={vendorLimit} onChange={(event) => setVendorLimit(Number(event.target.value))}
            style={{ border: "1px solid #e2e8f0", borderRadius: 20, padding: "7px 10px", background: "white", color: "#334155", fontSize: 12 }}>
            <option value={5}>Top 5 Vendors</option>
            <option value={10}>Top 10 Vendors</option>
            <option value={20}>Top 20 Vendors</option>
          </select>
        </div>
        {qcError ? <p style={{ color: "#b91c1c" }}>{qcError}</p> : qcLoading ? <p>Loading QC data...</p> : (
          <DonutChart
            segments={vendorSegments.map((r) => ({ key: r.name, label: r.name, value: r.count, color: r.color }))}
            activeKey={vendorSel}
            onSelect={(k) => setVendorSel(k === "Others" ? "" : k)}
            centerValue={vendorBase.length}
            centerLabel="Pending GRNs"
          />
        )}
      </div>
      <div className="role-panel" style={{ minWidth: 0 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 18 }}>
          <div>
            <h3 style={{ margin: 0 }}>QC Pending GRNs by PO Number</h3>
            <p style={{ fontSize: 12, color: "#64748b", margin: "5px 0 0" }}>Pending QC GRNs count by PO number</p>
          </div>
          <select aria-label="PO chart limit" value={poLimit} onChange={(event) => setPoLimit(Number(event.target.value))}
            style={{ border: "1px solid #e2e8f0", borderRadius: 20, padding: "7px 10px", background: "white", color: "#334155", fontSize: 12 }}>
            <option value={5}>Top 5 PO Numbers</option>
            <option value={10}>Top 10 PO Numbers</option>
            <option value={20}>Top 20 PO Numbers</option>
          </select>
        </div>
        {qcError ? <p style={{ color: "#b91c1c" }}>{qcError}</p> : qcLoading ? <p>Loading QC data...</p> : visiblePoGroups.length ? (
          <div className="dash-scroll5"><BarList rows={visiblePoGroups.map((r) => ({ key: r.po, label: `PO ${r.po}`, value: r.count, display: String(r.count) }))} activeKey={poSel} onSelect={setPoSel} empty="No Pending GRNs." /></div>
        ) : <p style={{ color: "#64748b" }}>No pending GRNs.</p>}
      </div>
    </section>



    <section className="role-analytics-grid" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>

      <div className="role-table-card">

        <div className="role-tabs">

          <button className="active" type="button">Recently Onboarded Vendors</button>

        </div>

        <div className="role-table-scroll">

          <table className="role-table">

            <thead>

              <tr>

                <th>Vendor</th>

                <th>Oracle Vendor ID</th>

                <th>Onboarded Date</th>

              </tr>

            </thead>

            <tbody>

              {recentOnboarded.map((row: any, index: number) => (

                <tr key={row.vendorId || `${row.vendorName}-${index}`}>

                  <td>{row.vendorName}</td>

                  <td>{row.oracleVendorId || "-"}</td>

                  <td>{formatDate(row.onboardedAt)}</td>

                </tr>

              ))}

              {!recentOnboarded.length && <tr><td colSpan={3} className="empty">No onboarded vendors available.</td></tr>}

            </tbody>

          </table>

        </div>

      </div>



      <div className="role-table-card">

        <div className="role-tabs">

          <button className="active" type="button">Pending Vendor Access Requests</button>

        </div>

        <div className="role-table-scroll">

          <table className="role-table">

            <thead>

              <tr>

                <th>Vendor</th>

                <th>Oracle Vendor ID</th>

                <th>Status</th>

              </tr>

            </thead>

            <tbody>

              {pendingVendors.map((row: any, index: number) => (

                <tr key={row.vendorId || `${row.vendorName}-${index}`}>

                  <td>{row.vendorName}</td>

                  <td>{row.oracleVendorId || "-"}</td>

                  <td><StatusPill value="Not Enabled"/></td>

                </tr>

              ))}

              {!pendingVendors.length && <tr><td colSpan={3} className="empty">No pending vendor access requests.</td></tr>}

            </tbody>

          </table>

        </div>

      </div>

    </section>



    <section className="role-table-card">

      <div

        style={{

          display: "flex",

          alignItems: "center",

          justifyContent: "space-between",

          gap: 16,

          padding: "14px 16px 10px"

        }}

      >

        <div style={{ display: "flex", alignItems: "center", gap: 11 }}>

          <span

            style={{

              width: 36,

              height: 36,

              borderRadius: 9,

              display: "grid",

              placeItems: "center",

              background: "#fff5e8",

              color: "#f39a14",

              flex: "0 0 36px"

            }}

          >

            <Icon name="grn" size={22} />

          </span>

          <div>

            <h3 style={{ margin: 0, fontSize: 14, color: "#15213b" }}>QC Pending GRNs</h3>

            <p style={{ margin: "3px 0 0", fontSize: 11, color: "#69778a" }}>

              Latest GRNs pending Quality Control for active, onboarded vendors.

            </p>

          </div>

        </div>



        <button

          type="button"

          onClick={() => navigate("/supply-chain/qc-pending-grns")}

          style={{

            border: 0,

            background: "transparent",

            color: "#0b67d1",

            fontSize: 11,

            fontWeight: 700,

            cursor: "pointer",

            whiteSpace: "nowrap",

            padding: "8px 4px"

          }}

        >

          ›&nbsp;&nbsp;View All

        </button>

      </div>



      <div className="role-table-scroll">

        <table className="role-table">

          <thead>

            <tr>

              <th>Vendor</th>

              <th>PO Number</th>

              <th>PR Number</th>

              <th>Item Description</th>

              <th>QC Status</th>

              <th style={{ textAlign: "center" }}>Action</th>

            </tr>

          </thead>

          <tbody>

            {latestQcRows.map((row, index) => (

              <tr

                key={`${row.grnNumber}-${row.poNumber}-${row.poLineNumber || index}`}

                onDoubleClick={() => setSelectedQc(row)}

                style={{ cursor: "pointer" }}

                title="Double-click to view details"

              >

                <td style={{ fontWeight: 500 }}>{row.vendorName || "-"}</td>

                <td>{row.poNumber || "-"}</td>

                <td>{row.prNumber || "-"}</td>

                <td

                  style={{

                    maxWidth: 420,

                    overflow: "hidden",

                    textOverflow: "ellipsis",

                    whiteSpace: "nowrap"

                  }}

                  title={row.itemDescription || ""}

                >

                  {row.itemDescription || "-"}

                </td>

                <td><StatusBadge status="Pending with QC" /></td>

                <td style={{ textAlign: "center" }}>

                  <ActionIconButton
                    action="View"
                    title="View Details"
                    onClick={() => setSelectedQc(row)}
                  />

                </td>

              </tr>

            ))}



            {qcLoading && (

              <tr><td colSpan={6} className="empty">Loading QC pending GRNs...</td></tr>

            )}



            {!qcLoading && qcError && (

              <tr><td colSpan={6} className="empty">{qcError}</td></tr>

            )}



            {!qcLoading && !qcError && !latestQcRows.length && (

              <tr><td colSpan={6} className="empty">No QC pending GRNs available.</td></tr>

            )}

          </tbody>

        </table>

      </div>

    </section>



    {selectedQc && <QcDetailsModal row={selectedQc} onClose={() => setSelectedQc(null)} actions={<button type="button" className="secondary-btn" onClick={() => navigate("/supply-chain/qc-pending-grns")}>Open QC Pending GRNs</button>} />}

  </div>;

}



export function InternalDashboard() {

  const { user } = useAuth(); const [data,setData]=useState<DashboardData|null>(null); const [error,setError]=useState("");

  useEffect(()=>{getLiveDashboard().then(setData).catch((e:any)=>setError(e?.response?.data?.message||e?.message||"Unable to load live dashboard data."));},[]);

  if(error)return <div className="page-card"><p className="error-message">{error}</p></div>;

  if(!data)return <PageSkeleton />;

  const roles=(user?.roles??[]).map(r=>r.toUpperCase()),permissions=user?.permissions??[]; const isFinance=roles.includes("FINANCE")||permissions.includes("INVOICE.VIEW_ALL");

  return isFinance?<FinanceDashboard data={data.finance}/>:<SupplyChainDashboard data={data.supplyChain}/>;

}
