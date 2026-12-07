import { QcDetailsModal } from "../components/QcDetailsModal";
import { StatusBadge } from "../components/StatusBadge";
import { useGlobalFilter, statusKey as gfStatusKey, ageBucketKey as gfAgeKey } from "../lib/globalFilter";
import { ListToolbar } from "../components/ListToolbar";
import { ActionIconButton } from "../components/ActionIconButton";
import {
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  getQcPendingGrns,
} from "../api/supplyChain";

import type {
  QcPendingGrn,
} from "../api/supplyChain";

import {
  exportRowsToCsv,
} from "../utils/exportCsv";
import { buildSearchText, matchesSearch } from "../lib/searchText";

function formatDate(
  value?: string | null
) {
  if (!value) {
    return "-";
  }

  const date =
    new Date(value);

  if (
    Number.isNaN(
      date.getTime()
    )
  ) {
    return value;
  }

  return date.toLocaleDateString(
    "en-GB",
    {
      day:
        "2-digit",

      month:
        "short",

      year:
        "numeric",
    }
  );
}

function formatQuantity(
  value?: number | null
) {
  if (
    value === null
    ||
    value === undefined
  ) {
    return "-";
  }

  return Number(
    value
  ).toLocaleString(
    "en-US",
    {
      maximumFractionDigits:
        3,
    }
  );
}

function displayValue(
  value?: string | null
) {
  if (
    !value
    ||
    !value.trim()
  ) {
    return "-";
  }

  return value;
}

export function SupplyChainQcPendingPage() {
  const [
    rows,
    setRows,
  ] =
    useState<
      QcPendingGrn[]
    >([]);

  const [
    loading,
    setLoading,
  ] =
    useState(
      true
    );

  const [
    error,
    setError,
  ] =
    useState(
      ""
    );

  const [
    search,
    setSearch,
  ] =
    useState(
      ""
    );

  const [
    vendor,
    setVendor,
  ] =
    useState(
      ""
    );

  const [
    page,
    setPage,
  ] =
    useState(
      1
    );

  const [
    selectedRow,
    setSelectedRow,
  ] =
    useState<
      QcPendingGrn | null
    >(
      null
    );

  const pageSize =
    10;

  // ============================================================
  // LOAD DATA
  // ============================================================

  useEffect(() => {
    let active =
      true;

    setLoading(
      true
    );

    setError(
      ""
    );

    getQcPendingGrns()
      .then(
        (
          data
        ) => {
          if (
            active
          ) {
            setRows(
              Array.isArray(
                data
              )
                ? data
                : []
            );
          }
        }
      )
      .catch(
        (
          err: any
        ) => {
          if (
            active
          ) {
            setError(
              err
                ?.response
                ?.data
                ?.message
              ||
              err
                ?.message
              ||
              "Unable to load QC pending GRNs."
            );
          }
        }
      )
      .finally(
        () => {
          if (
            active
          ) {
            setLoading(
              false
            );
          }
        }
      );

    return () => {
      active =
        false;
    };
  }, []);

  // ============================================================
  // CLOSE DETAILS WITH ESCAPE
  // ============================================================

  useEffect(() => {
    const handleKeyDown =
      (
        event:
          KeyboardEvent
      ) => {
        if (
          event.key ===
          "Escape"
        ) {
          setSelectedRow(
            null
          );
        }
      };

    document.addEventListener(
      "keydown",
      handleKeyDown
    );

    return () => {
      document.removeEventListener(
        "keydown",
        handleKeyDown
      );
    };
  }, []);

  // ============================================================
  // VENDORS
  // ============================================================

  const vendors =
    useMemo(
      () =>
        Array.from(
          new Set(
            rows
              .map(
                (
                  row
                ) =>
                  row.vendorName
              )
              .filter(
                Boolean
              )
          )
        )
          .sort(
            (
              a,
              b
            ) =>
              a.localeCompare(
                b
              )
          ),
      [
        rows,
      ]
    );

  // ============================================================
  // FILTER
  // ============================================================

  const gf = useGlobalFilter();
  const filtered =
    useMemo(
      () => {
        const query =
          search
            .trim()
            .toLowerCase();

        return rows.filter(
          (
            row
          ) => {
            if (gf.vendor && String(row.vendorName || "").trim() !== gf.vendor) return false;
            if (gf.po && String(row.poNumber || "").trim() !== gf.po) return false;
            if (gf.age) { const d = new Date(row.grnDate || ""); const days = Number.isNaN(d.getTime()) ? 0 : Math.max(0, Math.floor((Date.now() - d.getTime()) / 86400000)); if (gfAgeKey(days) !== gf.age) return false; }
            if (
              vendor
              &&
              row.vendorName !==
                vendor
            ) {
              return false;
            }

            if (
              !query
            ) {
              return true;
            }

            return matchesSearch(buildSearchText([
              row.vendorName,
              row.vendorCode,
              row.oracleVendorId,
              row.poNumber,
              row.prNumber,
              row.grnNumber,
              row.poLineNumber,
              row.itemCode,
              row.itemDescription,
              row.qcStatus,
              row.oracleQcStatus,
            ]), query);
          }
        );
      },
      [
        rows,
        search,
        vendor,
        gf,
      ]
    );

  useEffect(() => {
    setPage(
      1
    );
  }, [
    search,
    vendor,
  ]);

  // ============================================================
  // PAGINATION
  // ============================================================

  const totalPages =
    Math.max(
      1,
      Math.ceil(
        filtered.length
        /
        pageSize
      )
    );

  const safePage =
    Math.min(
      page,
      totalPages
    );

  const visibleRows =
    filtered.slice(
      (
        safePage -
        1
      )
      *
      pageSize,

      safePage
      *
      pageSize
    );

  // ============================================================
  // EXPORT
  // ============================================================

  function exportRows() {
    exportRowsToCsv(
      "qc-pending-grns.csv",

      [
        "Vendor",
        "Vendor Code",
        "Oracle Vendor ID",
        "PO Number",
        "PO Date",
        "PR Number",
        "GRN Number",
        "GRN Date",
        "PO Line",
        "Item Code",
        "Item Description",
        "Received Quantity",
        "UOM",
        "QC Status",
        "Oracle QC Status",
        "Aging Days",
      ],

      filtered.map(
        (
          row
        ) => [
          row.vendorName,

          row.vendorCode,

          row.oracleVendorId,

          row.poNumber,

          formatDate(
            row.poDate
          ),

          row.prNumber
          ||
          "-",

          row.grnNumber
          ||
          "-",

          formatDate(
            row.grnDate
          ),

          row.poLineNumber
          ||
          "-",

          row.itemCode
          ||
          "-",

          row.itemDescription
          ||
          "-",

          row.receivedQuantity
          ??
          "-",

          row.uom
          ||
          "-",

          row.qcStatus,

          row.oracleQcStatus
          ||
          "-",

          row.agingDays,
        ]
      )
    );
  }

  // ============================================================
  // DETAILS
  // ============================================================

  function openDetails(
    row:
      QcPendingGrn
  ) {
    setSelectedRow(
      row
    );
  }

  function closeDetails() {
    setSelectedRow(
      null
    );
  }

  // ============================================================
  // PAGE
  // ============================================================

  return (
    <section className="page-card">

      {/* ========================================================
          HEADER
      ======================================================== */}

      <div
        className="page-card-head"
        style={{
          alignItems:
            "center",

          gap:
            "16px",

          flexWrap:
            "wrap",
        }}
      >
        <div>
          <h2>
            QC Pending GRNs
          </h2>

          <p>
            GRNs pending Quality Control for active, onboarded portal vendors only.
          </p>
        </div>

<div style={{ marginLeft: "auto", flex: "1 1 460px", maxWidth: 640 }}>
          <ListToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search vendor, PO, PR or item..."
            filters={[{ key: "vendor", label: "Vendor", value: vendor, onChange: setVendor, allLabel: "All Active Vendors", options: vendors.map((name) => ({ value: name, label: name })) }]}
            onExport={exportRows}
            exportDisabled={filtered.length === 0}
          />
        </div>
      </div>

      {/* ========================================================
          LOADING / ERROR
      ======================================================== */}

      {loading ? (
        <div className="empty">
          Loading QC pending GRNs...
        </div>
      ) : error ? (
        <div className="error-banner">
          {
            error
          }
        </div>
      ) : (
        <>
          {/* ====================================================
              FRONT TABLE
          ==================================================== */}

          <div className="role-table-scroll">
            <table className="role-table">
              <thead>
                <tr>
                  <th>
                    Vendor
                  </th>

                  <th>
                    Oracle Vendor ID
                  </th>

                  <th>
                    PO Number
                  </th>

                  <th>
                    PR Number
                  </th>

                  <th>
                    Item Description
                  </th>

                  <th>
                    QC Status
                  </th>

                  <th>
                    Action
                  </th>
                </tr>
              </thead>

              <tbody>
                {visibleRows.map(
                  (
                    row,
                    index
                  ) => (
                    <tr
                      key={
                        `${row.oracleVendorId}-${row.poNumber}-${row.prNumber || ""}-${row.poLineNumber || index}`
                      }
                      onDoubleClick={() =>
                        openDetails(
                          row
                        )
                      }
                      title="Double-click to view details"
                      style={{
                        cursor:
                          "pointer",
                      }}
                    >
                      <td>
                        <strong>
                          {
                            row.vendorName
                          }
                        </strong>
                      </td>

                      <td>
                        {
                          row.oracleVendorId
                        }
                      </td>

                      <td>
                        {
                          row.poNumber
                        }
                      </td>

                      <td>
                        {displayValue(
                          row.prNumber
                        )}
                      </td>

                      <td
                        title={
                          row.itemDescription
                          ||
                          ""
                        }
                        style={{
                          maxWidth:
                            "390px",

                          whiteSpace:
                            "normal",
                        }}
                      >
                        {
                          row.itemDescription
                          ||
                          row.itemCode
                          ||
                          "-"
                        }
                      </td>

                      <td>
                        <StatusBadge status="Pending with QC" />
                      </td>

                      <td>
                        <ActionIconButton
                          action="View"
                          title="View Details"
                          onClick={(event) => {
                            event.stopPropagation();
                            openDetails(row);
                          }}
                        />
                      </td>
                    </tr>
                  )
                )}

                {visibleRows.length ===
                0 ? (
                  <tr>
                    <td
                      colSpan={
                        7
                      }
                      className="empty"
                    >
                      No QC pending GRNs found for active vendors.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>

          {/* ====================================================
              PAGINATION
          ==================================================== */}

          <div className="po-pagination">
            <span>
              Showing{" "}
              {
                visibleRows.length
              }{" "}
              of{" "}
              {
                filtered.length
              }{" "}
              QC pending record
              {filtered.length ===
              1
                ? ""
                : "s"}
            </span>

            <div>
              <button
                type="button"
                disabled={
                  safePage <=
                  1
                }
                onClick={() =>
                  setPage(
                    (
                      current
                    ) =>
                      Math.max(
                        1,

                        current -
                        1
                      )
                  )
                }
              >
                Previous
              </button>

              <em>
                Page {safePage} of {totalPages}
              </em>

              <button
                type="button"
                disabled={
                  safePage >=
                  totalPages
                }
                onClick={() =>
                  setPage(
                    (
                      current
                    ) =>
                      Math.min(
                        totalPages,

                        current +
                        1
                      )
                  )
                }
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      {/* ========================================================
          VIEW DETAILS MODAL
      ======================================================== */}

      {selectedRow && <QcDetailsModal row={selectedRow} onClose={closeDetails} />}
    </section>
  );
}

// ============================================================
// DETAIL FIELD
// ============================================================

function DetailField({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div
      style={{
        padding:
          "14px 16px",

        border:
          "1px solid #e4e9e7",

        borderRadius:
          "10px",

        background:
          "#fbfcfc",

        minHeight:
          "72px",

        boxSizing:
          "border-box",
      }}
    >
      <span
        style={{
          display:
            "block",

          marginBottom:
            "6px",

          color:
            "#7a8699",

          fontSize:
            "12px",

          fontWeight:
            500,
        }}
      >
        {
          label
        }
      </span>

      <strong
        style={{
          display:
            "block",

          color:
            "#162033",

          fontSize:
            "14px",

          lineHeight:
            1.45,

          wordBreak:
            "break-word",
        }}
      >
        {
          value
        }
      </strong>
    </div>
  );
}