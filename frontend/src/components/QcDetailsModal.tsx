import type { ReactNode } from "react";
import { Modal, DetailGrid } from "./Modal";
import { StatusBadge } from "./StatusBadge";
import type { QcPendingGrn } from "../api/supplyChain";

const dash = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? "-" : String(v));
function fmtDate(value?: string | null) {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/** Single QC-pending GRN popup used by the dashboard and the QC Pending page. */
export function QcDetailsModal({ row, onClose, actions }: { row: QcPendingGrn; onClose: () => void; actions?: ReactNode }) {
  const days = Number(row.agingDays || 0);
  return (
    <Modal
      title="QC Pending Details"
      subtitle={`${row.vendorName || "Vendor"} · GRN ${dash(row.grnNumber)}`}
      onClose={onClose}
      footer={<>{actions}<button type="button" className="primary-btn" onClick={onClose}>Close</button></>}
    >
      <DetailGrid
        items={[
          { label: "Vendor Name", value: dash(row.vendorName) },
          { label: "Vendor Code", value: dash(row.vendorCode) },
          { label: "Oracle Vendor ID", value: dash(row.oracleVendorId) },
          { label: "PO Number", value: dash(row.poNumber) },
          { label: "PO Date", value: fmtDate(row.poDate) },
          { label: "PR Number", value: dash(row.prNumber) },
          { label: "PO Line Number", value: dash(row.poLineNumber) },
          { label: "GRN Number", value: dash(row.grnNumber) },
          { label: "GRN Date", value: fmtDate(row.grnDate) },
          { label: "Item Code", value: dash(row.itemCode) },
          { label: "UOM", value: dash(row.uom) },
          { label: "Received Quantity", value: row.receivedQuantity === null || row.receivedQuantity === undefined ? "-" : Number(row.receivedQuantity).toLocaleString() },
          { label: "QC Status", value: <StatusBadge status={row.qcStatus || "Pending With QC"} /> },
          { label: "Oracle QC Status", value: dash(row.oracleQcStatus) },
          { label: "Aging", value: `${days} day${days === 1 ? "" : "s"}` },
          { label: "Item Description", value: dash(row.itemDescription), wide: true },
        ]}
      />
    </Modal>
  );
}
