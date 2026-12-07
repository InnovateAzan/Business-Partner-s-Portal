import { ListToolbar } from "./ListToolbar";

type StatusOption = {
  value: string;
  label: string;
};

type Props = {
  searchValue: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder: string;
  statusValue: string;
  onStatusChange: (value: string) => void;
  statusLabel?: string;
  statusOptions: StatusOption[];
  showDateFilter?: boolean;
  fromDate?: string;
  toDate?: string;
  onApplyDateRange?: (fromDate: string, toDate: string) => void;
  onExport: () => void;
  sortValue?: string;
  onSortChange?: (value: string) => void;
  sortOptions?: { value: string; label: string }[];
};

/** Vendor list pages toolbar. Same props as before, now rendered with the shared ListToolbar look. */
export function DataTableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  statusValue,
  onStatusChange,
  statusLabel = "Status",
  statusOptions,
  showDateFilter = false,
  fromDate = "",
  toDate = "",
  onApplyDateRange,
  onExport,
  sortValue,
  onSortChange,
  sortOptions,
}: Props) {
  const hasDateFilter = Boolean(fromDate || toDate);

  return (
    <ListToolbar
      searchValue={searchValue}
      onSearchChange={onSearchChange}
      searchPlaceholder={searchPlaceholder}
      filters={[
        {
          key: "status",
          label: statusLabel,
          value: statusValue,
          onChange: onStatusChange,
          options: statusOptions,
          allLabel: `All ${statusLabel}`,
        },
      ]}
      extra={
        showDateFilter ? (
          <>
            <label>
              <span>From Date</span>
              <input
                type="date"
                value={fromDate}
                onChange={(event) => onApplyDateRange?.(event.target.value, toDate)}
              />
            </label>
            <label>
              <span>To Date</span>
              <input
                type="date"
                value={toDate}
                onChange={(event) => onApplyDateRange?.(fromDate, event.target.value)}
              />
            </label>
          </>
        ) : undefined
      }
      extraActiveCount={hasDateFilter ? 1 : 0}
      onClearAll={() => {
        onStatusChange("");
        onApplyDateRange?.("", "");
      }}
      onExport={onExport}
      sortValue={sortValue}
      onSortChange={onSortChange}
      sortOptions={sortOptions}
    />
  );
}
