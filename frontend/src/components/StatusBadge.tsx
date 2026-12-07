type Tone = "success" | "danger" | "info" | "warning" | "neutral";

export function toneFor(status: string): Tone {
  const s = status.toLowerCase();
  if (/(fail|reject|error|lock|disabled|cancel|declin|overdue)/.test(s)) return "danger";
  if (/pending.*qc|qc.*pending/.test(s)) return "warning";
  if (/(unpaid|return|hold|warning|partial|expired|not invoiced)/.test(s)) return "warning";
  if (/(pending|await|progress|submitted|processing|review|queued|sent)/.test(s)) return "info";
  if (/(available|received|open|paid|updated|approved|accepted|enabled|active|complete|success|passed|verified|posted)/.test(s)) return "success";
  return "neutral";
}

/** One status look for every table. Tone is picked from the status text unless given. */
export function StatusBadge({ status, label, tone }: { status: string; label?: string; tone?: Tone }) {
  const raw = label ?? status;
  const text = raw && raw === raw.toUpperCase() ? raw.toLowerCase().replace(/(^|[\s_-])([a-z])/g, (_m, a, b) => a.replace("_", " ") + b.toUpperCase()) : raw;
  if (!text) return <span className="ui-muted">—</span>;
  return (
    <span className={`ui-badge ui-badge-${tone ?? toneFor(status)}`}>
      {text}
    </span>
  );
}
