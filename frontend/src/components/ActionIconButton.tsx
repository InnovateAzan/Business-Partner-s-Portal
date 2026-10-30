import type { ButtonHTMLAttributes, ReactNode } from "react";

type ActionName = "Edit" | "View" | "Delete" | "Download" | "Retry" | "Resend" | "View Issue" | "Resubmit";
const shapes: Record<ActionName, ReactNode> = {
  Edit: <><path d="m16 4 4 4-12 12H4v-4L16 4Z"/><path d="m14 6 4 4"/></>,
  View: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
  Delete: <><path d="M4 7h16M10 4h4M6 7l1 14h10l1-14M10 11v6M14 11v6"/></>,
  Download: <><path d="M12 3v12m-5-5 5 5 5-5M4 20h16"/></>,
  Retry: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9a7 7 0 0 1 12-2l2.5 5M4 12l2.5 5a7 7 0 0 0 12-2"/></>,
  Resend: <><path d="M3 12 21 3l-7 18-3-8-8-1Z"/><path d="m11 13 10-10"/></>,
  "View Issue": <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/></>,
  Resubmit: <><path d="M20 7v5h-5M4 17v-5h5"/><path d="M5.5 9a7 7 0 0 1 12-2l2.5 5M4 12l2.5 5a7 7 0 0 0 12-2"/></>,
};
export function ActionGlyph({ action }: { action: ActionName }) {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{shapes[action]}</svg>;
}
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { action: ActionName };
export function ActionIconButton({ action, className = "", ...props }: Props) {
  return <button {...props} type={props.type ?? "button"} className={`action-icon-btn ${action === "Delete" ? "action-icon-danger" : ""} ${className}`} title={props.title ?? action} aria-label={props["aria-label"] ?? action}><ActionGlyph action={action}/></button>;
}
