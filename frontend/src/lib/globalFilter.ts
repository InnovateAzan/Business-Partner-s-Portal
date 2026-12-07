import { useSyncExternalStore } from "react";

/** One cross-filter shared by every page (dashboards, records, QC lists). Kept for the browser session. */
export type GlobalFilter = { status: string; vendor: string; age: string; po: string };
const EMPTY: GlobalFilter = { status: "", vendor: "", age: "", po: "" };
const KEY = "bpp.globalFilter";
let state: GlobalFilter = (() => {
  try { return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(KEY) || "{}") }; } catch { return EMPTY; }
})();
const listeners = new Set<() => void>();

export function setGlobalFilter(patch: Partial<GlobalFilter>) {
  state = { ...state, ...patch };
  try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}
export const clearGlobalFilter = () => setGlobalFilter(EMPTY);
export function useGlobalFilter() {
  const value = useSyncExternalStore((cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; }, () => state);
  return value;
}
/** Normalises any status text ("Pending for Approval", "Returned", "PAID") to a filter key. */
export function statusKey(label?: string | null) {
  const v = String(label || "").toLowerCase();
  if (/pend|submit/.test(v)) return "pending";
  if (/reject|return/.test(v)) return "rejected";
  if (/cancel/.test(v)) return "cancelled";
  if (/paid/.test(v)) return "paid";
  if (/approv/.test(v)) return "approved";
  return "";
}
export const AGE_BUCKETS = [
  { key: "0-3", label: "0–3 Days", min: 0, max: 3 },
  { key: "4-7", label: "4–7 Days", min: 4, max: 7 },
  { key: "8-14", label: "8–14 Days", min: 8, max: 14 },
  { key: "15+", label: "15+ Days", min: 15, max: Infinity },
];
export const ageBucketKey = (days: number) => AGE_BUCKETS.find((b) => days >= b.min && days <= b.max)?.key || "";
