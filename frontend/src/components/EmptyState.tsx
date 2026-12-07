import { Icon } from "./Icons";
import type { ReactNode } from "react";

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="ui-empty">
      <div className="ui-empty-icon" aria-hidden="true">
        <Icon name="package" size={22} />
      </div>
      <p className="ui-empty-title">{title}</p>
      {hint && <p className="ui-empty-hint">{hint}</p>}
      {action}
    </div>
  );
}
