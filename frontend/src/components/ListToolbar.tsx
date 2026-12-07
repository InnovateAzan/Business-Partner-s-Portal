import { Icon } from "./Icons";
import { useRef, useState, type ReactNode } from "react";

export type ToolbarFilter = {
  key: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  allLabel?: string;
};

type Props = {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  filters?: ToolbarFilter[];
  onClearAll?: () => void;
  sortValue?: string;
  onSortChange?: (value: string) => void;
  sortOptions?: { value: string; label: string }[];
  onExport?: () => void;
  exportDisabled?: boolean;
  /** Extra controls rendered inside the filter panel (for example a date range). */
  extra?: ReactNode;
  extraActiveCount?: number;
};

const SearchIcon = () => <Icon name="search" size={16} />;
const FilterIcon = () => <Icon name="sliders" size={16} />;
const DownloadIcon = () => <Icon name="download" size={18} />;

function SortMenu({ value, options, onChange }: { value?: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const enter = () => { window.clearTimeout(timer.current); setOpen(true); };
  const leave = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(false), 200); };
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <div className="lt-sort" onMouseEnter={enter} onMouseLeave={leave}>
      <button type="button" className="lt-sort-btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <span>{current.label}</span>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <ul className="lt-sort-menu" role="listbox">
          {options.map((o) => (
            <li key={o.value} role="option" aria-selected={o.value === current.value} className={o.value === current.value ? "on" : ""} onClick={() => { onChange(o.value); setOpen(false); }}>
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Shared list toolbar: pill search with Filters button, optional sort, export icon and a collapsible filter panel. */
export function ListToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search...",
  filters = [],
  onClearAll,
  sortValue,
  onSortChange,
  sortOptions,
  onExport,
  exportDisabled,
  extra,
  extraActiveCount = 0,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const hoverOpen = () => {
    window.clearTimeout(closeTimer.current);
    setOpen(true);
  };
  const hoverClose = () => {
    if (pinned) return;
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setOpen(false), 250);
  };
  const activeCount = filters.filter((f) => f.value).length + extraActiveCount;
  const hasPanel = filters.length > 0 || Boolean(extra);

  const clearAll = () => {
    if (onClearAll) onClearAll();
    else filters.forEach((f) => f.onChange(""));
  };

  return (
    <div className="list-toolbar">
      <div className="list-toolbar-row">
        <div className="list-toolbar-search">
          <span className="list-toolbar-search-icon"><SearchIcon /></span>
          <input
            type="text"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
          />
          {hasPanel && (
            <button
              type="button"
              className={`list-toolbar-filters-btn${open || activeCount ? " active" : ""}`}
              aria-expanded={open}
              onMouseEnter={hoverOpen}
              onMouseLeave={hoverClose}
              onClick={() => { const next = !(open && pinned); setPinned(next); setOpen(next); }}
            >
              <FilterIcon />
              <span>Filters</span>
              {activeCount > 0 && <b>{activeCount}</b>}
            </button>
          )}
        </div>

        {sortOptions && onSortChange && (
          <SortMenu value={sortValue} options={sortOptions} onChange={onSortChange} />
        )}

        {onExport && (
          <button type="button" className="list-toolbar-export" onClick={onExport} disabled={exportDisabled} title="Export to CSV" aria-label="Export to CSV">
            <DownloadIcon />
          </button>
        )}
      </div>

      <div className={`list-toolbar-panel-wrap${open && hasPanel ? " open" : ""}`} aria-hidden={!open} onMouseEnter={hasPanel ? hoverOpen : undefined} onMouseLeave={hasPanel ? hoverClose : undefined}>
        <div className="list-toolbar-panel-inner">
          <div className="list-toolbar-panel">
            {filters.map((filter) => (
              <label key={filter.key}>
                <span>{filter.label}</span>
                <select value={filter.value} onChange={(event) => filter.onChange(event.target.value)}>
                  <option value="">{filter.allLabel ?? "All"}</option>
                  {filter.options.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
            ))}
            {extra}
            <button type="button" className="list-toolbar-clear" disabled={activeCount === 0} onClick={clearAll}>
              Clear All
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
