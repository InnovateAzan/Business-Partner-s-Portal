import { useGlobalFilter, setGlobalFilter, statusKey as gfStatusKey } from "../lib/globalFilter";
import { StatusBadge } from "../components/StatusBadge";
import { DonutChart, FilterChips, BarList } from "../components/dashboard/CrossFilter";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";

import { Icon } from "../components/Icons";

import {
  getMyOracleInvoices,
  getMyPoGrns,
  getMySupplier,
  getMyPortalInvoices,
} from "../api/portal";

import type {
  OracleInvoice,
  OraclePoGrn,
  OracleSupplier,
  PortalInvoice,
} from "../types";

// ============================================================
// HELPERS
// ============================================================

const money = (
  v: number | null | undefined
) =>
  `PKR ${Number(
    v || 0
  ).toLocaleString()}`;

const formatDate = (
  value?: string | null
) => {
  if (!value) {
    return "-";
  }

  const date =
    new Date(value);

  return date.toLocaleDateString(
    "en-GB",
    {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }
  );
};

const qcLabel = (
  s?: string | null
) => {
  const x =
    (
      s || ""
    ).toUpperCase();

  if (
    [
      "PENDING",
      "PENDING QC",
      "PENDING_QC",
      "AWAITING INSPECTION",
      "NOT RECEIVED",
    ].includes(x)
  ) {
    return "Pending with QC";
  }

  if (
    x === "ACCEPTED"
  ) {
    return "Available";
  }

  if (
    x === "REJECTED"
  ) {
    return "Rejected";
  }

  return (
    s ||
    "Not Required"
  );
};

const statusClass = (
  s?: string | null
) => {
  const x =
    (
      s || ""
    ).toUpperCase();

  if (
    x.includes(
      "PAID"
    ) ||
    x.includes(
      "ACCEPT"
    ) ||
    x.includes(
      "APPROV"
    ) ||
    x.includes(
      "AVAILABLE"
    ) ||
    x.includes(
      "SUCCESS"
    )
  ) {
    return "green";
  }

  if (
    x.includes(
      "RETURN"
    ) ||
    x.includes(
      "REJECT"
    ) ||
    x.includes(
      "CANCEL"
    )
  ) {
    return "red";
  }

  if (
    x.includes(
      "PENDING"
    ) ||
    x.includes(
      "NOT RECEIVED"
    )
  ) {
    return "orange";
  }

  return "blue";
};

/*
 * Dashboard-only invoice status label.
 *
 * The backend / Oracle status is NOT changed.
 * Invoice History, Payments and reconciliation keep using
 * their existing status values.
 *
 * On the vendor dashboard Recent Invoices table only,
 * pending workflow statuses are presented as "Submitted".
 */
const dashboardInvoiceStatus = (
  status?: string | null
) => {
  const normalized =
    (
      status ||
      ""
    )
      .trim()
      .toUpperCase()
      .replace(
        /_/g,
        " "
      );

  if (
    normalized ===
      "PENDING" ||
    normalized ===
      "PENDING FOR APPROVAL" ||
    normalized ===
      "PENDING APPROVAL" ||
    normalized ===
      "SENT TO ORACLE" ||
    normalized ===
      "SUBMITTED" ||
    normalized ===
      "RESUBMITTED"
  ) {
    return "Submitted";
  }

  return (
    status ||
    "Submitted"
  );
};

// ============================================================
// PAGE
// ============================================================

const KPI_STATUS: Record<string, string> = { "Invoices Paid": "Paid", "Invoices Returned": "Returned", "Invoices Cancelled": "Cancelled", "Invoices Submitted": "" };

export function VendorDashboard() {
  const [
    supplier,
    setSupplier,
  ] =
    useState<
      OracleSupplier | null
    >(null);

  const [
    rows,
    setRows,
  ] =
    useState<
      OraclePoGrn[]
    >([]);

  const [
    invoices,
    setInvoices,
  ] =
    useState<
      OracleInvoice[]
    >([]);

  const [
    portalInvoices,
    setPortalInvoices,
  ] =
    useState<
      PortalInvoice[]
    >([]);

  const [
    error,
    setError,
  ] =
    useState("");

  // ============================================================
  // FISCAL WINDOW DISPLAY
  // FY starts 01-Jul.
  // Data starts at the beginning of the fiscal year (01-Jul).
  // Example FY 2026-27 => Data from 01 Jul 2026
  // ============================================================
  const [statusFilter, setStatusFilterRaw] = useState("");
  const gf = useGlobalFilter();
  const setStatusFilter = (v: string) => { setStatusFilterRaw(v); setGlobalFilter({ status: v ? gfStatusKey(v) : "" }); };
  useEffect(() => { if (!gf.status) setStatusFilterRaw(""); }, [gf.status]);

  // ============================================================
  // LOAD DASHBOARD DATA
  // ============================================================

  useEffect(() => {
    Promise.all([
      getMySupplier(),
      getMyPoGrns(),
      getMyOracleInvoices(),
      getMyPortalInvoices(),
    ])
      .then(
        (
          [
            s,
            p,
            i,
            pi,
          ]
        ) => {
          setSupplier(
            s
          );

          setRows(
            p
          );

          setInvoices(
            i
          );

          setPortalInvoices(
            pi
          );
        }
      )
      .catch(
        (
          e
        ) =>
          setError(
            e?.response
              ?.data
              ?.message ||
              e.message
          )
      );
  }, []);

  // ============================================================
  // PURCHASE ORDERS
  // ============================================================

  const poMap =
    useMemo(
      () =>
        new Map(
          rows
            .filter(
              (
                x
              ) =>
                x.poNumber
            )
            .map(
              (
                x
              ) => [
                x.poNumber,
                x,
              ]
            )
        ),
      [
        rows,
      ]
    );

  // ============================================================
  // GRNS
  // ============================================================

  const grns =
    rows.filter(
      (
        x
      ) =>
        x.grnNumber
    );

  // ============================================================
  // PORTAL / ORACLE INVOICES
  // ============================================================

  const submittedKeys =
    new Set(
      invoices.map(
        (
          x
        ) =>
          x.invoiceNumber.toLowerCase()
      )
    );

  const pendingPortal =
    portalInvoices.filter(
      (
        x
      ) =>
        !submittedKeys.has(
          (
            x.invoiceNumber ||
            ""
          ).toLowerCase()
        )
    );

  // ============================================================
  // PAID
  // ============================================================

  const paid =
    invoices.filter(
      (
        x
      ) =>
        (
          x.paymentStatus ||
          ""
        )
          .toUpperCase()
          .includes(
            "PAID"
          )
    );

  // ============================================================
  // RETURNED
  // ============================================================

  const returned =
    invoices.filter(
      (
        x
      ) =>
        (
          x.approvalStatus ||
          ""
        )
          .toUpperCase()
          .includes(
            "RETURN"
          )
    );

  // ============================================================
  // CANCELLED
  // ============================================================

  const cancelled =
    invoices.filter(
      (
        x
      ) =>
        (
          x.approvalStatus ||
          ""
        )
          .toUpperCase()
          .includes(
            "CANCEL"
          )
    );

  // ============================================================
  // TOTALS
  // ============================================================

  const paidAmt =
    paid.reduce(
      (
        a,
        x
      ) =>
        a +
        (
          x.amountPaid ||
          0
        ),
      0
    );

  const totalInv =
    invoices.reduce(
      (
        a,
        x
      ) =>
        a +
        x.invoiceAmount,
      0
    );

  const statusKey = (x: any) => {
    const paymentPaid = String(x.paymentStatus || "").toUpperCase().includes("PAID");
    const a = String(x.approvalStatus || "").toUpperCase();
    if (paymentPaid) return "Paid";
    if (a.includes("RETURN")) return "Returned";
    if (a.includes("CANCEL")) return "Cancelled";
    if (a.includes("PEND")) return "Pending Finance";
    return "Submitted";
  };
  const statusColors: Record<string, string> = { Submitted: "#2563eb", "Pending Finance": "#f59e0b", Returned: "#ef4444", Paid: "#16a34a", Cancelled: "#94a3b8" };
  const statusSegments = Object.keys(statusColors).map((k) => ({ key: k, label: k, color: statusColors[k], value: invoices.filter((x) => statusKey(x) === k).length }));
  const filteredInvoices = invoices.filter((x) => !statusFilter || statusKey(x) === statusFilter);

  // ============================================================
  // RENDER
  // ============================================================

  return (
    <div className="dashboard-v2">
      {error && (
        <div className="error-banner">
          {error}
        </div>
      )}

      {/* ========================================================
          DATA VISIBILITY + LAST UPDATED
      ======================================================== */}

      {/* ========================================================
          KPI CARDS
      ======================================================== */}

      <section className="kpi-grid">
        {[
          [
            "POs Outstanding",
            poMap.size,
            money(
              [
                ...poMap.values(),
              ].reduce(
                (
                  a,
                  x
                ) =>
                  a +
                  (
                    x.poLineAmount ||
                    0
                  ),
                0
              )
            ),
            "po",
            "green",
          ],

          [
            "GRNs Available",
            grns.length,
            money(
              grns.reduce(
                (
                  a,
                  x
                ) =>
                  a +
                  (
                    x.grnReceivedQuantity ||
                    0
                  ),
                0
              )
            ),
            "grn",
            "blue",
          ],

          [
            "Invoices Submitted",
            invoices.length +
              pendingPortal.filter(
                (
                  x
                ) =>
                  x.status !==
                  "DRAFT"
              ).length,

            money(
              totalInv +
                pendingPortal.reduce(
                  (
                    a,
                    x
                  ) =>
                    a +
                    x.invoiceAmount,
                  0
                )
            ),

            "invoice",
            "purple",
          ],

          [
            "Invoices Paid",
            paid.length,
            money(
              paidAmt
            ),
            "payment",
            "teal",
          ],

          [
            "Invoices Returned",
            returned.length,

            money(
              returned.reduce(
                (
                  a,
                  x
                ) =>
                  a +
                  x.invoiceAmount,
                0
              )
            ),

            "invoice",
            "orange",
          ],

          [
            "Invoices Cancelled",
            cancelled.length,

            money(
              cancelled.reduce(
                (
                  a,
                  x
                ) =>
                  a +
                  x.invoiceAmount,
                0
              )
            ),

            "support",
            "red",
          ],
        ].map(
          (
            [
              l,
              n,
              a,
              i,
              c,
            ]
          ) => (
            <div
              className={`kpi-v2 kpi-${c} ${KPI_STATUS[String(l)] !== undefined ? "kpi-click" : ""} ${KPI_STATUS[String(l)] && statusFilter === KPI_STATUS[String(l)] ? "on" : ""}`}
              key={
                String(
                  l
                )
              }
            role={KPI_STATUS[String(l)] !== undefined ? "button" : undefined}
              tabIndex={KPI_STATUS[String(l)] !== undefined ? 0 : undefined}
              onClick={() => { const k = KPI_STATUS[String(l)]; if (k !== undefined) setStatusFilter(statusFilter === k ? "" : k); }}
            >
              <span
                className={`kpi-round ${c}`}
              >
                <Icon
                  name={
                    String(
                      i
                    )
                  }
                  size={
                    20
                  }
                />
              </span>

              <div className="kpi-copy">
                <small>
                  {l}
                </small>

                <strong>
                  {n}
                </strong>

                <p>
                  {a}
                </p>
              </div>
            </div>
          )
        )}
      </section>

      {/* ========================================================
          TOP ROW
      ======================================================== */}

      <section className="dashboard-row top-row">
        {/* ======================================================
            INVOICE STATUS OVERVIEW
        ====================================================== */}

        <div className="panel invoice-overview">
          <h3>
            Invoice Status Overview
          </h3>

          <DonutChart segments={statusSegments} activeKey={statusFilter} onSelect={setStatusFilter} centerValue={invoices.length} centerLabel="Total Invoices" />
          <Link to="/invoices">
            View Invoice History <Icon name="arrow-right" size={14} />
          </Link>
        </div>

        {/* ======================================================
            RECENT INVOICES
            Dashboard-only status display mapping:
            pending workflow statuses => Submitted
        ====================================================== */}

        <div className="panel recent">
          <div className="panel-title">
            <h3>
              Recent Invoices
            </h3>

            <Link to="/invoices">
              View All <Icon name="arrow-right" size={14} />
            </Link>
          </div>

          <table>
            <thead>
              <tr>
                <th>
                  Invoice #
                </th>

                <th>
                  Invoice Date
                </th>

                <th>
                  Amount (PKR)
                </th>

                <th>
                  Status
                </th>

                <th>
                  Payment Status
                </th>
              </tr>
            </thead>

            <tbody>
              {filteredInvoices
                .slice(
                  0,
                  5
                )
                .map(
                  (
                    x
                  ) => {
                    const dashboardStatus =
                      dashboardInvoiceStatus(
                        x.approvalStatus
                      );

                    return (
                      <tr
                        key={
                          x.invoiceNumber
                        }
                      >
                        <td>
                          {
                            x.invoiceNumber
                          }
                        </td>

                        <td>
                          {formatDate(
                            x.invoiceDate
                          )}
                        </td>

                        <td>
                          {Number(
                            x.invoiceAmount
                          ).toLocaleString()}
                        </td>

                        <td>
                          <StatusBadge status={String((dashboardStatus) || "")} />
                        </td>

                        <td>
                          <StatusBadge status={String((x.paymentStatus ||
                              "Pending") || "")} />
                        </td>
                      </tr>
                    );
                  }
                )}

              {!invoices.length && (
                <tr>
                  <td
                    colSpan={
                      5
                    }
                    className="empty"
                  >
                    No Oracle invoice activity yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* ========================================================
          PURCHASE ORDERS / GRNS / CREATE INVOICE
      ======================================================== */}

      <section className="dashboard-row triple">
        {/* ======================================================
            PURCHASE ORDERS
        ====================================================== */}

        <div className="panel">
          <div className="panel-title">
            <h3>
              Purchase Orders
            </h3>

            <Link to="/purchase-orders">
              View All <Icon name="arrow-right" size={14} />
            </Link>
          </div>

          <table>
            <thead>
              <tr>
                <th>
                  PO Number
                </th>

                <th>
                  Status
                </th>

                <th>
                  Total Amount
                </th>

                <th>
                  Open Amount
                </th>
              </tr>
            </thead>

            <tbody>
              {[
                ...poMap.values(),
              ]
                .slice(
                  0,
                  5
                )
                .map(
                  (
                    x
                  ) => (
                    <tr
                      key={
                        x.poNumber
                      }
                    >
                      <td>
                        {
                          x.poNumber
                        }
                      </td>

                      <td>
                        <StatusBadge status={String((x.poStatus ||
                            "Open") || "")} />
                      </td>

                      <td>
                        {Number(
                          x.poLineAmount ||
                            0
                        ).toLocaleString()}
                      </td>

                      <td>
                        {Number(
                          x.quantityAvailableToInvoice ||
                            0
                        ).toLocaleString()}
                      </td>
                    </tr>
                  )
                )}
            </tbody>
          </table>
        </div>

        {/* ======================================================
            GRNS
        ====================================================== */}

        <div className="panel">
          <div className="panel-title">
            <h3>
              GRNs
            </h3>

            <Link to="/grns">
              View All <Icon name="arrow-right" size={14} />
            </Link>
          </div>

          <table>
            <thead>
              <tr>
                <th>
                  GRN Number
                </th>

                <th>
                  PO Number
                </th>

                <th>
                  Available Qty
                </th>

                <th>
                  QC Status
                </th>
              </tr>
            </thead>

            <tbody>
              {grns
                .slice(
                  0,
                  5
                )
                .map(
                  (
                    x,
                    i
                  ) => (
                    <tr
                      key={`${x.grnNumber}-${i}`}
                    >
                      <td>
                        {
                          x.grnNumber
                        }
                      </td>

                      <td>
                        {
                          x.poNumber
                        }
                      </td>

                      <td>
                        {x.quantityAvailableToInvoice ??
                          x.grnReceivedQuantity ??
                          0}
                      </td>

                      <td>
                        <StatusBadge status={String((qcLabel(
                            x.inspectionStatus
                          )) || "")} />
                      </td>
                    </tr>
                  )
                )}
            </tbody>
          </table>
        </div>

        {/* ======================================================
            CREATE INVOICE
        ====================================================== */}

        <div className="panel create-card compact">
          <div className="doc-plus">
            <Icon name="file" size={26} />
          </div>

          <h3>
            Create Invoice
          </h3>

          <p>
            Create a new invoice
            against your eligible
            POs and GRNs.
          </p>

          <Link
            className="primary-btn"
            to="/invoices/new"
          >
            <Icon name="plus" size={16} /> Create New Invoice
          </Link>
        </div>
      </section>

      {/* ========================================================
          PAYMENTS / PROFILE
      ======================================================== */}

      <section className="dashboard-row bottom-row">
        {/* ======================================================
            PAYMENTS
        ====================================================== */}

        <div className="panel">
          <div className="panel-title">
            <h3>
              Payments
            </h3>

            <Link to="/payments">
              View All <Icon name="arrow-right" size={14} />
            </Link>
          </div>

          <div className="mini-kpis">
            <div>
              <small>
                Total Paid
              </small>

              <b>
                {money(
                  paidAmt
                )}
              </b>
            </div>

            <div>
              <small>
                Pending
              </small>

              <b>
                {money(
                  invoices.reduce(
                    (
                      a,
                      x
                    ) =>
                      a +
                      (
                        x.outstandingAmount ||
                        0
                      ),
                    0
                  )
                )}
              </b>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th>
                  Invoice #
                </th>

                <th>
                  Invoice Amount
                </th>

                <th>
                  Paid Amount
                </th>

                <th>
                  Status
                </th>
              </tr>
            </thead>

            <tbody>
              {invoices
                .slice(
                  0,
                  5
                )
                .map(
                  (
                    x
                  ) => (
                    <tr
                      key={
                        x.invoiceNumber
                      }
                    >
                      <td>
                        {
                          x.invoiceNumber
                        }
                      </td>

                      <td>
                        {Number(
                          x.invoiceAmount
                        ).toLocaleString()}
                      </td>

                      <td>
                        {Number(
                          x.amountPaid ||
                            0
                        ).toLocaleString()}
                      </td>

                      <td>
                        <StatusBadge status={String((x.paymentStatus ||
                            "Pending") || "")} />
                      </td>
                    </tr>
                  )
                )}
            </tbody>
          </table>
        </div>

        {/* ======================================================
            VENDOR PROFILE
        ====================================================== */}

        <div className="panel profile-card">
          <h3>
            Vendor Profile
          </h3>

          <dl>
            <dt>
              Company
            </dt>

            <dd>
              {supplier?.vendorName ||
                "-"}
            </dd>

            <dt>
              Supplier #
            </dt>

            <dd>
              {supplier?.supplierNumber ||
                "-"}
            </dd>

            <dt>
              Vendor ID
            </dt>

            <dd>
              {supplier?.vendorId ||
                "-"}
            </dd>

            <dt>
              Site
            </dt>

            <dd>
              {supplier?.vendorSiteCode ||
                "-"}
            </dd>

            <dt>
              Status
            </dt>

            <dd>
              Active
            </dd>
          </dl>

          <Link
            to="/vendor-profile"
            className="secondary-btn"
          >
            View Profile <Icon name="arrow-right" size={14} />
          </Link>
        </div>
      </section>
    </div>
  );
}