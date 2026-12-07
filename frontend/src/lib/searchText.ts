const MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];

/** Expands one value into every form a person may type: raw, "17 Aug 2024", "17/08/2024", numbers with and without commas. */
function expand(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map(expand).join(" ");
  if (typeof value === "number") return `${value} ${value.toLocaleString()} ${value.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
  const text = String(value);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  const d = value instanceof Date ? value : iso ? new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])) : null;
  if (d && !Number.isNaN(d.getTime())) {
    const dd = String(d.getDate()).padStart(2, "0");
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const long = MONTHS[d.getMonth()];
    const short = long.slice(0, 3);
    const day = d.getDate();
    const y = d.getFullYear();
    return `${text} ${dd} ${short} ${y} ${day} ${short} ${y} ${dd} ${long} ${y} ${day} ${long} ${y} ${dd}/${mm}/${y} ${dd}-${mm}-${y} ${short} ${y} ${long} ${y}`;
  }
  return text;
}

const norm = (s: string) => s.toLowerCase().replace(/,/g, "").replace(/\s+/g, " ").trim();

/** Build one lowercase searchable string from any mix of row values. */
export function buildSearchText(parts: unknown[]): string {
  return norm(parts.map(expand).join(" "));
}

/** True when every word the user typed appears somewhere in the text (case, commas and spacing ignored). */
export function matchesSearch(text: string, query: string): boolean {
  const q = norm(query);
  if (!q) return true;
  const hay = norm(text);
  return hay.includes(q) || q.split(" ").every((token) => hay.includes(token));
}
