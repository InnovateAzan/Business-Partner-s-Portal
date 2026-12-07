import { Icon } from "./Icons";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type ActionName = "Edit" | "View" | "Delete" | "Download" | "Retry" | "Resend" | "View Issue" | "Resubmit";
const names: Record<ActionName, string> = { Edit: "edit", View: "eye", Delete: "trash", Download: "download", Retry: "refresh", Resend: "send", "View Issue": "alert", Resubmit: "refresh" };
export function ActionGlyph({ action }: { action: ActionName }) {
  return <Icon name={names[action]} size={17} />;
}
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { action: ActionName };
export function ActionIconButton({ action, className = "", ...props }: Props) {
  return <button {...props} type={props.type ?? "button"} className={`action-icon-btn ${action === "Delete" ? "action-icon-danger" : ""} ${className}`} title={props.title ?? action} aria-label={props["aria-label"] ?? action}><ActionGlyph action={action}/></button>;
}
