import { useGlobalFilter, statusKey as gfStatusKey, ageBucketKey as gfAgeKey } from "../lib/globalFilter";
import { StatusBadge } from "../components/StatusBadge";
import { toast } from "../lib/ui";
import { ListToolbar } from "../components/ListToolbar";
import { PageSkeleton } from "../components/PageSkeleton";
import { ActionIconButton } from "../components/ActionIconButton";
import { InvoiceRequestDetailsModal, type FinanceInvoiceRow } from "../components/InvoiceRequestDetailsModal";
import { RecordsPagination, useRecordsPagination } from "../components/RecordsPagination";

import { useEffect, useMemo, useState } from "react";

import {

  downloadInvoiceDocument,

  getInvoiceDocuments,

  getLiveDashboard,

  type InvoiceDocumentDto,

  viewInvoiceDocument,

} from "../api/portal";


import { exportRowsToCsv } from "../utils/exportCsv";
import { buildSearchText, matchesSearch } from "../lib/searchText";



type SubmittedPoLine = {
  poNumber?: string | number | null;
  grnNumber?: string | number | null;
  poLine?: string | number | null;
  poLineNumber?: string | number | null;
  lineNumber?: string | number | null;
  itemDescription?: string | null;
  description?: string | null;
  submittedQty?: number | string | null;
  submittedQuantity?: number | string | null;
  allocatedQuantity?: number | string | null;
  quantity?: number | string | null;
  unitPrice?: number | string | null;
  amount?: number | string | null;
  lineAmount?: number | string | null;
};




function PaymentStatusPill({ value }: { value?: string | null }) {
  return <StatusBadge status={value || ""} />;
}

function formatDate(value?: string | null) {

  if (!value) return "-";



  const datePart = String(value).substring(0, 10);

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);



  if (match) {

    const [, year, month, day] = match;



    const date = new Date(

      Number(year),

      Number(month) - 1,

      Number(day)

    );



    return date.toLocaleDateString("en-GB", {

      day: "2-digit",

      month: "short",

      year: "numeric",

    });

  }



  const date = new Date(value);



  return Number.isNaN(date.getTime())

    ? String(value)

    : date.toLocaleDateString("en-GB", {

        day: "2-digit",

        month: "short",

        year: "numeric",

      });

}



function statusClass(value: string) {

  const status = (value || "").toLowerCase();



  if (

    status.includes("reject") ||

    status.includes("cancel") ||

    status.includes("return")

  ) {

    return "red";

  }



  if (

    status.includes("processing") ||

    status.includes("pending")

  ) {

    return "blue";

  }



  return "green";

}



function documentLabel(documentType: string) {

  const type = (documentType || "")

    .trim()

    .toUpperCase();



  if (type === "INVOICE") return "Invoice Copy";

  if (type === "DELIVERY_CHALLAN") return "Delivery Challan";



  return "Supporting Document";

}



export function FinanceInvoiceRecordsPage() {

  const [rows, setRows] =

    useState<FinanceInvoiceRow[]>([]);



  const [documents, setDocuments] =

    useState<InvoiceDocumentDto[]>([]);



  const [search, setSearch] =

    useState("");



  const [statusFilter, setStatusFilter] =

    useState("");



  const gf = useGlobalFilter();
  const [payGroupFilter, setPayGroupFilter] = useState("");
  const [paymentStatusFilter, setPaymentStatusFilter] = useState("");
  const [sortOrder, setSortOrder] = useState("newest");

  const [loading, setLoading] =

    useState(true);



  const [error, setError] =

    useState("");



  const [

    documentActionId,

    setDocumentActionId,

  ] = useState<string | null>(null);



  const [

    selectedInvoice,

    setSelectedInvoice,

  ] = useState<FinanceInvoiceRow | null>(null);



  useEffect(() => {

    let active = true;



    const load = async () => {

      try {

        const [

          dashboardData,

          documentData,

        ] = await Promise.all([

          getLiveDashboard(),

          getInvoiceDocuments(),

        ]);



        if (!active) {

          return;

        }



        setRows(

          dashboardData?.finance?.invoices || []

        );



        setDocuments(

          documentData || []

        );



        setError("");

      } catch (err: any) {

        if (!active) {

          return;

        }



        setError(

          err?.response?.data?.message ||

            err?.message ||

            "Unable to load invoice records."

        );

      } finally {

        if (active) {

          setLoading(false);

        }

      }

    };



    load();



    const timer =

      window.setInterval(

        load,

        30_000

      );



    return () => {

      active = false;

      window.clearInterval(timer);

    };

  }, []);



  useEffect(() => {

    if (!selectedInvoice) {

      return;

    }



    const closeOnEscape = (

      event: KeyboardEvent

    ) => {

      if (event.key === "Escape") {

        setSelectedInvoice(null);

      }

    };



    window.addEventListener(

      "keydown",

      closeOnEscape

    );



    return () => {

      window.removeEventListener(

        "keydown",

        closeOnEscape

      );

    };

  }, [selectedInvoice]);



  const documentsByInvoiceId =

    useMemo(() => {

      const map =

        new Map<

          string,

          InvoiceDocumentDto[]

        >();



      documents.forEach(

        (document) => {

          const existing =

            map.get(

              document.invoiceId

            ) || [];



          existing.push(document);



          map.set(

            document.invoiceId,

            existing

          );

        }

      );



      map.forEach((items) => {

        items.sort((a, b) => {

          const typeOrder = (

            value: string

          ) => {

            const type =

              (

                value || ""

              ).toUpperCase();



            if (

              type === "INVOICE"

            ) {

              return 1;

            }



            if (

              type ===

              "DELIVERY_CHALLAN"

            ) {

              return 2;

            }



            return 3;

          };



          const byType =

            typeOrder(

              a.documentType

            ) -

            typeOrder(

              b.documentType

            );



          if (byType !== 0) {

            return byType;

          }



          return a.originalFileName.localeCompare(

            b.originalFileName

          );

        });

      });



      return map;

    }, [documents]);



  const statusOptions =

    useMemo(() => {

      const preferred = [

        "Pending for Approval",

        "Approved",

        "Rejected",

        "Cancelled",

        "Paid",

        "Processing",

      ];



      const available =

        new Set(

          rows

            .map(

              (row) =>

                row.status

            )

            .filter(Boolean)

        );



      return preferred

        .filter(

          (status) =>

            available.has(

              status

            )

        )

        .map(

          (status) => ({

            value: status,

            label: status,

          })

        );

    }, [rows]);



  const payGroupOptions = useMemo(() =>
    Array.from(new Set(rows.map(row => (row.payGroup || "").trim()).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b)), [rows]);

  const filteredUnsortedRows =

    useMemo(() => {

      const query =

        search

          .trim()

          .toLowerCase();



      return rows.filter(

        (row) => {

          const rowDocuments =

            documentsByInvoiceId.get(

              row.id

            ) || [];



          const visibleText = [

            row.invoiceNumber,

            row.vendorName,

            row.invoiceDate || "-",

            Number(

              row.invoiceAmount || 0

            ).toLocaleString(),

            row.poNumbers?.join(

              ", "

            ) || "-",

            row.grnNumbers?.join(

              ", "

            ) || "-",

            row.status,

            row.paymentStatus || "-",

            row.rawStatus || "-",

            row.integrationStatus ||

              "-",

            row.description || "-",

            row.remarks || "-",

            row.voucherNumber ||

              "-",

            row.payGroup || "-",

            rowDocuments

              .map(

                (document) =>

                  document.originalFileName

              )

              .join(" "),

            rowDocuments

              .map(

                (document) =>

                  documentLabel(

                    document.documentType

                  )

              )

              .join(" "),

          ]

            .join(" ")

            .toLowerCase();



  return (

            (

              !query ||

              matchesSearch(visibleText, query)

            ) &&

            (

              !statusFilter ||

              row.status ===

                statusFilter

            ) &&
            (!gf.status || gfStatusKey(row.status) === gf.status) &&
            (!gf.vendor || row.vendorName === gf.vendor) &&
            (!gf.age || (gfStatusKey(row.status) === "pending" && gfAgeKey(Math.max(0, Math.floor((Date.now() - new Date((row as any).submissionDate || row.invoiceDate).getTime()) / 86400000))) === gf.age)) &&
            (!payGroupFilter || (row.payGroup || "").trim() === payGroupFilter) &&
            (!paymentStatusFilter || (row.paymentStatus || "").trim().toUpperCase().replace(/[\s-]+/g, "_") === paymentStatusFilter)

          );

        }

      );

    }, [

      rows,

      search,

      statusFilter,
      gf,

      payGroupFilter,
      paymentStatusFilter,

      documentsByInvoiceId,

    ]);



  function exportCurrentRows() {

    exportRowsToCsv(

      "finance-invoice-records.csv",

      [

        "Invoice No",

        "Vendor",

        "Invoice Date",

        "Amount (PKR)",

        "PO No(s)",

        "GRN No(s)",

        "Status",

        "Payment Status",

        "Raw Status",

        "Integration Status",

        "Description",

        "Remarks",

        "Voucher Number",

        "Pay Group",

        "Documents",

      ],

      filteredRows.map(

        (row) => {

          const rowDocuments =

            documentsByInvoiceId.get(

              row.id

            ) || [];



          return [

            row.invoiceNumber,

            row.vendorName,

            formatDate(

              row.invoiceDate

            ),

            Number(

              row.invoiceAmount || 0

            ),

            row.poNumbers?.join(

              ", "

            ) || "-",

            row.grnNumbers?.join(

              ", "

            ) || "-",

            row.status,

            row.paymentStatus || "-",

            row.rawStatus || "-",

            row.integrationStatus ||

              "-",

            row.description || "-",

            row.remarks || "-",

            row.oracleInvoiceNo ||

              "-",

            row.payGroup || "-",

            rowDocuments.length

              ? rowDocuments

                  .map(

                    (

                      document

                    ) =>

                      `${documentLabel(

                        document.documentType

                      )}: ${

                        document.originalFileName

                      }`

                  )

                  .join(" | ")

              : "-",

          ];

        }

      )

    );

  }



  async function handleView(

    document: InvoiceDocumentDto

  ) {

    setDocumentActionId(

      document.id

    );



    try {

      await viewInvoiceDocument(

        document

      );

    } catch (err: any) {

      toast.error(

        err?.response?.data

          ?.message ||

          err?.message ||

          "Unable to open document."

      );

    } finally {

      setDocumentActionId(

        null

      );

    }

  }



  async function handleDownload(

    document: InvoiceDocumentDto

  ) {

    setDocumentActionId(

      document.id

    );



    try {

      await downloadInvoiceDocument(

        document

      );

    } catch (err: any) {

      toast.error(

        err?.response?.data

          ?.message ||

          err?.message ||

          "Unable to download document."

      );

    } finally {

      setDocumentActionId(

        null

      );

    }

  }



  const filteredRows = useMemo(() => {
    const time = (value?: string | null) => {
      const t = value ? new Date(value).getTime() : 0;
      return Number.isNaN(t) ? 0 : t;
    };
    const copy = [...filteredUnsortedRows];
    copy.sort((a, b) =>
      sortOrder === "oldest"
        ? time(a.invoiceDate) - time(b.invoiceDate)
        : time(b.invoiceDate) - time(a.invoiceDate)
    );
    return copy;
  }, [filteredUnsortedRows, sortOrder]);

  const recordsPaging = useRecordsPagination(filteredRows.length, [search, statusFilter, payGroupFilter, paymentStatusFilter]);



  if (loading) {

    return (

      <PageSkeleton />

    );

  }



  if (error) {

    return (

      <div className="page-card">

        <p className="error-message">

          {error}

        </p>

      </div>

    );

  }





  const selectedDocuments =

    selectedInvoice

      ? documentsByInvoiceId.get(

          selectedInvoice.id

        ) || []

      : [];





  return (

    <>

      <div className="page-card">

        <div className="page-card-head invoice-history-head">

          <div>

            <h2>

              Invoice Records

            </h2>

          </div>



<div className="invoice-history-actions">
        <ListToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search by invoice no, vendor, voucher..."
            filters={[
              {
                key: "payment",
                label: "Payment Status",
                value: paymentStatusFilter,
                onChange: setPaymentStatusFilter,
                allLabel: "All Payment Statuses",
                options: [
                  { value: "PAID", label: "Paid" },
                  { value: "UNPAID", label: "Unpaid" },
                  { value: "PARTIALLY_PAID", label: "Partially Paid" },
                ],
              },
              {
                key: "paygroup",
                label: "Pay Group",
                value: payGroupFilter,
                onChange: setPayGroupFilter,
                allLabel: "All Pay Groups",
                options: payGroupOptions.map((group) => ({ value: group, label: group })),
              },
              {
                key: "status",
                label: "Status",
                value: statusFilter,
                onChange: setStatusFilter,
                allLabel: "All Statuses",
                options: statusOptions.filter((option) => option.value),
              },
            ]}
            sortValue={sortOrder}
            onSortChange={setSortOrder}
            sortOptions={[
              { value: "newest", label: "Newest First" },
              { value: "oldest", label: "Oldest First" },
            ]}
            onExport={exportCurrentRows}
          />
</div>
</div>

        <div className="role-table-scroll">

          <table className="role-table">

            <thead>

              <tr>

                <th>

                  Invoice No

                </th>



                <th>

                  Vendor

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



                <th>Payment Status</th>

                <th>

                  Voucher Number

                </th>

                <th>Pay Group</th>

                <th>Action</th>

              </tr>

            </thead>



            <tbody>

              {filteredRows.slice(recordsPaging.start, recordsPaging.end).map(

                (row) => (

                  <tr

                    key={row.id}

                    onDoubleClick={() =>

                      setSelectedInvoice(

                        row

                      )

                    }

                    title="Double-click to view invoice details"

                    style={{

                      cursor:

                        "pointer",

                    }}

                  >

                    <td>

                      {

                        row.invoiceNumber

                      }

                    </td>



                    <td>

                      {

                        row.vendorName

                      }

                    </td>



                    <td>

                      {formatDate(

                        row.invoiceDate

                      )}

                    </td>



                    <td>

                      {Number(

                        row.invoiceAmount ||

                          0

                      ).toLocaleString()}

                    </td>



                    <td>

                      <StatusBadge status={row.status || ""} />

                    </td>



                    <td><PaymentStatusPill value={row.paymentStatus} /></td>

                    <td>

                      {row.voucherNumber ||

                        "-"}

                    </td>

                    <td>{row.payGroup || "-"}</td>

                    <td>
                      <ActionIconButton
                        action="View"
                        title="View Details"
                        onClick={() => setSelectedInvoice(row)}
                      />
                    </td>

                  </tr>

                )

              )}



              {!filteredRows.length && (

                <tr>

                  <td

                    colSpan={9}

                    className="empty"

                  >

                    {rows.length

                      ? "No invoices match the selected filters."

                      : "No invoice records available."}

                  </td>

                </tr>

              )}

            </tbody>

          </table>

        </div>

      </div>



      <RecordsPagination total={filteredRows.length} page={recordsPaging.page} pages={recordsPaging.pages} onPage={recordsPaging.setPage} noun="invoices" />

      <InvoiceRequestDetailsModal
        invoice={selectedInvoice}
        documents={selectedDocuments}
        documentActionId={documentActionId}
        onClose={() => setSelectedInvoice(null)}
        onViewDocument={handleView}
        onDownloadDocument={handleDownload}
      />

    </>

  );

}
