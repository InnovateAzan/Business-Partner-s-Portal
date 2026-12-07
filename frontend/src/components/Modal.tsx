import { useEffect, type ReactNode } from "react";
import { Icon } from "./Icons";

type ModalProps = {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  /** Buttons for the footer. Rendered right-aligned; use `footerLeft` for secondary/destructive actions. */
  footer?: ReactNode;
  footerLeft?: ReactNode;
  size?: "sm" | "md" | "lg";
  children: ReactNode;
};

/** The one popup shell: header (title, subtitle, close), scrolling body, sticky footer. */
export function Modal({ title, subtitle, onClose, footer, footerLeft, size = "md", children }: ModalProps) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="mdl-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`mdl-card mdl-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="mdl-head">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="mdl-close" onClick={onClose} aria-label="Close"><Icon name="x" size={16} /></button>
        </div>
        <div className="mdl-body">{children}</div>
        {(footer || footerLeft) && (
          <div className="mdl-foot">
            {footerLeft && <div className="mdl-foot-left">{footerLeft}</div>}
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

/** Label/value cards in a responsive grid. `wide` items span the full row. */
export function DetailGrid({ items }: { items: { label: string; value: ReactNode; wide?: boolean }[] }) {
  return (
    <div className="mdl-grid">
      {items.map((item) => (
        <div key={item.label} className={`mdl-field${item.wide ? " wide" : ""}`}>
          <small>{item.label}</small>
          <strong>{item.value === null || item.value === undefined || item.value === "" ? "-" : item.value}</strong>
        </div>
      ))}
    </div>
  );
}
