import { useEffect, useRef, useState, type ReactNode } from "react";

/** True only for the first render of a component, so entry animations never replay on background refresh. */
export function useFirstMount() {
  const [first, setFirst] = useState(true);
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setFirst(false));
    return () => window.cancelAnimationFrame(id);
  }, []);
  return first;
}

/** Counts up once on mount, then only animates when the value really changes. */
export function CountUp({ value, format }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setShown(value); from.current = value; return; }
    const start = from.current;
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 700);
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(start + (value - start) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
      else from.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  const n = Math.round(shown);
  return <>{format ? format(n) : n.toLocaleString()}</>;
}

export type FilterChip = { key: string; label: string; value: string };

/** Shows what is filtering the dashboard right now, with a Clear All button. */
export function FilterChips({ chips, onRemove, onClear }: { chips: FilterChip[]; onRemove: (key: string) => void; onClear: () => void }) {
  if (!chips.length) return null;
  return (
    <div className="dash-chips" role="status">
      <span className="dash-chips-label">Filtered By</span>
      {chips.map((chip) => (
        <button key={chip.key} type="button" className="dash-chip" onClick={() => onRemove(chip.key)} title="Remove This Filter">
          <span>{chip.label}:</span> <b>{chip.value}</b>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      ))}
      <button type="button" className="dash-chips-clear" onClick={onClear}>Clear All</button>
    </div>
  );
}

export type DonutSegment = { key: string; label: string; value: number; color: string };

/** Clickable SVG donut. Clicking a slice or a legend row selects it; clicking again clears it. */
export function DonutChart({
  segments, activeKey, onSelect, centerValue, centerLabel,
}: { segments: DonutSegment[]; activeKey: string; onSelect: (key: string) => void; centerValue: number; centerLabel: string }) {
  const first = useFirstMount();
  const total = Math.max(1, segments.reduce((sum, s) => sum + s.value, 0));
  const R = 52;
  const C = 2 * Math.PI * R;
  let offset = 0;
  return (
    <div className="dash-donut-wrap">
      <svg className="dash-donut" width="150" height="150" viewBox="0 0 150 150" role="img" aria-label={`${centerLabel}: ${centerValue}`}>
        <circle cx="75" cy="75" r={R} fill="none" stroke="#eef2f0" strokeWidth="20" />
        {segments.filter((s) => s.value > 0).map((s) => {
          const len = (s.value / total) * C;
          const dash = first ? `0 ${C}` : `${Math.max(0, len - 1.5)} ${C - Math.max(0, len - 1.5)}`;
          const circle = (
            <circle
              key={s.key}
              className={`dash-slice${activeKey && activeKey !== s.key ? " dim" : ""}${activeKey === s.key ? " on" : ""}`}
              cx="75" cy="75" r={R} fill="none" stroke={s.color} strokeWidth="20"
              strokeDasharray={dash} strokeDashoffset={-offset}
              transform="rotate(-90 75 75)"
              onClick={() => onSelect(activeKey === s.key ? "" : s.key)}
            >
              <title>{`${s.label}: ${s.value.toLocaleString()}`}</title>
            </circle>
          );
          offset += len;
          return circle;
        })}
        <text x="75" y="73" textAnchor="middle" className="dash-donut-num no-initcap">{centerValue.toLocaleString()}</text>
        <text x="75" y="91" textAnchor="middle" className="dash-donut-sub">{centerLabel}</text>
      </svg>
      <ul className="dash-legend">
        {segments.map((s) => (
          <li key={s.key}>
            <button type="button" className={`dash-legend-row${activeKey === s.key ? " on" : ""}${activeKey && activeKey !== s.key ? " dim" : ""}`} onClick={() => onSelect(activeKey === s.key ? "" : s.key)}>
              <i style={{ background: s.color }} />
              <span>{s.label}</span>
              <b>{s.value.toLocaleString()} <em>({((s.value / total) * 100).toFixed(1)}%)</em></b>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export type BarRow = { key: string; label: string; value: number; display: string; color?: string };

/** Clickable horizontal bars. Bars grow in on first mount. */
export function BarList({
  rows, activeKey, onSelect, color = "#18b35f", empty = "No Data Available.",
}: { rows: BarRow[]; activeKey: string; onSelect: (key: string) => void; color?: string; empty?: string }) {
  const first = useFirstMount();
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="empty">{empty}</p>;
  return (
    <div className="dash-bars">
      {rows.map((row) => (
        <button
          key={row.key}
          type="button"
          className={`dash-bar-row${activeKey === row.key ? " on" : ""}${activeKey && activeKey !== row.key ? " dim" : ""}`}
          onClick={() => onSelect(activeKey === row.key ? "" : row.key)}
        >
          <span className="dash-bar-label">{row.label}</span>
          <span className="dash-bar-track"><i style={{ width: first ? "0%" : `${Math.max(3, (row.value / max) * 100)}%`, background: row.color ?? color }} /></span>
          <strong>{row.display}</strong>
        </button>
      ))}
    </div>
  );
}

/** Wrapper that makes the KPI card clickable and highlights it while active. */
export function ClickableCard({ active, dim, onClick, children, className = "" }: { active?: boolean; dim?: boolean; onClick: () => void; children: ReactNode; className?: string }) {
  return (
    <button type="button" className={`dash-click ${className}${active ? " on" : ""}${dim ? " dim" : ""}`} onClick={onClick} aria-pressed={active}>
      {children}
    </button>
  );
}
