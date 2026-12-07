export type DateSort = "newest" | "oldest" | "recent";

export const DATE_SORT_OPTIONS = [
  { value: "newest", label: "Newest First" },
  { value: "oldest", label: "Oldest First" },
  { value: "recent", label: "Recently Updated" },
];

/** Returns a sorted copy by date. Rows without a valid date always go last. */
export function sortRowsByDate<T>(rows: T[], order: DateSort, getDate: (row: T) => string | null | undefined): T[] {
  const time = (row: T) => {
    const value = getDate(row);
    const parsed = value ? new Date(value).getTime() : NaN;
    return Number.isNaN(parsed) ? null : parsed;
  };
  const isToday = (row: T) => {
    const value = getDate(row);
    const d = value ? new Date(value) : null;
    if (!d || Number.isNaN(d.getTime())) return false;
    const n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  };
  const source = order === "recent" ? rows.filter(isToday) : rows;
  return [...source].sort((a, b) => {
    const ta = time(a);
    const tb = time(b);
    if (ta === null && tb === null) return 0;
    if (ta === null) return 1;
    if (tb === null) return -1;
    return order === "oldest" ? ta - tb : tb - ta;
  });
}
