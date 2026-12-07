export const TEXT_SIZES = [
  { key: "XS", zoom: 0.88 }, { key: "S", zoom: 0.94 }, { key: "M", zoom: 1 }, { key: "L", zoom: 1.08 }, { key: "XL", zoom: 1.16 },
];
const KEY = "bpp.textSize";
export function getTextSize() { try { return localStorage.getItem(KEY) || "M"; } catch { return "M"; } }
export function applyTextSize(key: string) {
  const zoom = TEXT_SIZES.find((s) => s.key === key)?.zoom ?? 1;
  (document.documentElement.style as any).zoom = String(zoom);
  try { localStorage.setItem(KEY, key); } catch { /* ignore */ }
}
applyTextSize(getTextSize());

// Date inputs open their calendar on a click anywhere in the field (not just the small icon).
if (typeof document !== "undefined") {
  document.addEventListener("click", (e) => {
    const el = e.target as HTMLInputElement | null;
    if (el && el.tagName === "INPUT" && el.type === "date" && !el.disabled && !el.readOnly) {
      try { (el as any).showPicker?.(); } catch { /* picker already open or not allowed */ }
    }
  });
}
