export type ToastKind = "success" | "error" | "info";
export type ToastItem = { id: number; kind: ToastKind; message: string };
export type ConfirmRequest = {
  id: number;
  title: string;
  message: string;
  confirmLabel: string;
  danger: boolean;
  resolve: (value: boolean) => void;
};
export type ConfirmOptions = { title?: string; confirmLabel?: string; danger?: boolean };

type Listener<T> = (value: T) => void;
const toastListeners = new Set<Listener<ToastItem>>();
const confirmListeners = new Set<Listener<ConfirmRequest>>();
let seq = 0;

export function onToast(listener: Listener<ToastItem>) {
  toastListeners.add(listener);
  return () => { toastListeners.delete(listener); };
}
export function onConfirm(listener: Listener<ConfirmRequest>) {
  confirmListeners.add(listener);
  return () => { confirmListeners.delete(listener); };
}

function push(kind: ToastKind, message: unknown) {
  const text = typeof message === "string" ? message : message instanceof Error ? message.message : String(message ?? "");
  if (!text.trim()) return;
  const item = { id: ++seq, kind, message: text };
  toastListeners.forEach((l) => l(item));
}

/** Imperative toasts, usable from any handler (no hook needed). */
export const toast = {
  success: (message: unknown) => push("success", message),
  error: (message: unknown) => push("error", message),
  info: (message: unknown) => push("info", message),
};

/** Replacement for window.confirm. Resolves true when the user confirms. Falls back to a native confirm if the host is not mounted. */
export function uiConfirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  if (confirmListeners.size === 0) return Promise.resolve(window.confirm(message));
  const danger = options.danger ?? /delete|remove|reject|cannot be undone/i.test(message);
  return new Promise((resolve) => {
    const request: ConfirmRequest = {
      id: ++seq,
      title: options.title ?? (danger ? "Are you sure?" : "Please confirm"),
      message,
      confirmLabel: options.confirmLabel ?? (danger ? "Delete" : "Confirm"),
      danger,
      resolve,
    };
    confirmListeners.forEach((l) => l(request));
  });
}
