import { Icon } from "./Icons";
import { useEffect, useRef, useState } from "react";
import { onConfirm, onToast, type ConfirmRequest, type ToastItem } from "../lib/ui";

const ICONS: Record<ToastItem["kind"], string> = { success: "tick", error: "alert", info: "info" };

export function UiHost() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [request, setRequest] = useState<ConfirmRequest | null>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => onToast((item) => {
    setToasts((current) => [...current.slice(-3), item]);
    window.setTimeout(() => setToasts((current) => current.filter((t) => t.id !== item.id)), item.kind === "error" ? 6000 : 3500);
  }), []);

  useEffect(() => onConfirm((req) => setRequest((current) => {
    current?.resolve(false);
    return req;
  })), []);

  useEffect(() => {
    if (!request) return;
    confirmRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function close(value: boolean) {
    request?.resolve(value);
    setRequest(null);
  }

  return (
    <>
      <div className="ui-toasts no-initcap" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`ui-toast ui-toast-${t.kind}`} role={t.kind === "error" ? "alert" : "status"}>
            <span className="ui-toast-icon" aria-hidden="true"><Icon name={ICONS[t.kind]} size={14} /></span>
            <span className="ui-toast-text">{t.message}</span>
            <button type="button" className="ui-toast-x" aria-label="Dismiss" onClick={() => setToasts((c) => c.filter((x) => x.id !== t.id))}>×</button>
          </div>
        ))}
      </div>
      {request && (
        <div className="ui-confirm-backdrop" onClick={() => close(false)}>
          <div className="ui-confirm" role="alertdialog" aria-modal="true" aria-labelledby="ui-confirm-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="ui-confirm-title">{request.title}</h3>
            <p>{request.message}</p>
            <div className="ui-confirm-actions">
              <button type="button" className="ui-btn-ghost" onClick={() => close(false)}>Cancel</button>
              <button type="button" ref={confirmRef} className={request.danger ? "ui-btn-danger" : "ui-btn-primary"} onClick={() => close(true)}>{request.confirmLabel}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
