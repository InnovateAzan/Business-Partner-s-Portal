import type { InvoiceDocumentDto } from "../api/portal";
import { ActionIconButton } from "./ActionIconButton";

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

export type FinanceInvoiceRow = {

  id: string;

  invoiceNumber: string;

  vendorName: string;

  invoiceDate?: string | null;

  invoiceAmount?: number | null;

  poNumbers?: string[];

  grnNumbers?: string[];

  status: string;
  paymentStatus?: string | null;

  rawStatus?: string;

  integrationStatus?: string;

  remarks?: string | null;

  oracleInvoiceNo?: string | null;

  payGroup?: string | null;
  docSequenceId?: string | null;
  voucherNumber?: string | null;

  updatedAt?: string | null;

  description?: string | null;

  // Populated when the finance dashboard API includes submitted invoice lines.
  submittedPoLines?: SubmittedPoLine[] | null;
  submittedLines?: SubmittedPoLine[] | null;
  poLines?: SubmittedPoLine[] | null;
  lines?: SubmittedPoLine[] | null;

};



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



function formatLineNumber(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "-" : String(value);
}

function formatLineAmount(value: number | string | null | undefined) {
  if (value === null || value === undefined || value === "") return "-";
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric.toLocaleString("en-US", { maximumFractionDigits: 2 }) : String(value);
}

function getSubmittedPoLines(invoice: FinanceInvoiceRow): SubmittedPoLine[] {
  const candidates = [invoice.submittedPoLines, invoice.submittedLines, invoice.poLines, invoice.lines];
  return candidates.find((candidate): candidate is SubmittedPoLine[] => Array.isArray(candidate)) || [];
}

function documentLabel(documentType: string) {

  const type = (documentType || "")

    .trim()

    .toUpperCase();



  if (type === "INVOICE") return "Invoice Copy";

  if (type === "DELIVERY_CHALLAN") return "Delivery Challan";



  return "Supporting Document";

}



type Props = {
  invoice: FinanceInvoiceRow | null;
  documents: InvoiceDocumentDto[];
  documentActionId: string | null;
  onClose: () => void;
  onViewDocument: (document: InvoiceDocumentDto) => void;
  onDownloadDocument: (document: InvoiceDocumentDto) => void;
};

export function InvoiceRequestDetailsModal({ invoice, documents, documentActionId, onClose, onViewDocument, onDownloadDocument }: Props) {
  if (!invoice) return null;
  const selectedPoLines = getSubmittedPoLines(invoice);
  const selectedDocuments = documents;
  const handleView = onViewDocument;
  const handleDownload = onDownloadDocument;
  return <>
      {invoice && (

        <div

          className="invoice-detail-modal-backdrop"

          onMouseDown={(event) => {

            if (

              event.target ===

              event.currentTarget

            ) {

              onClose();

            }

          }}

          style={{

            position:

              "fixed",

            inset: 0,

            zIndex: 9999,

            background:

              "rgba(15, 23, 42, 0.42)",

            display: "flex",

            alignItems:

              "center",

            justifyContent:

              "center",

            padding: 24,

          }}

        >

          <div

            className="invoice-detail-modal"

            role="dialog"

            aria-modal="true"

            aria-label="Invoice Request Details"

            style={{

              width:

                "min(900px, 94vw)",

              maxHeight:

                "88vh",

              overflowY:

                "auto",

              background:

                "#ffffff",

              borderRadius: 14,

              boxShadow:

                "0 24px 70px rgba(15, 23, 42, 0.24)",

            }}

          >

            <div

              style={{

                display:

                  "flex",

                alignItems:

                  "flex-start",

                justifyContent:

                  "space-between",

                gap: 20,

                padding:

                  "20px 22px",

                borderBottom:

                  "1px solid #e5e7eb",

                position:

                  "sticky",

                top: 0,

                background:

                  "#ffffff",

                zIndex: 2,

              }}

            >

              <div>

                <h2

                  style={{

                    margin: 0,

                    fontSize: 20,

                  }}

                >

                  Invoice Request

                  Details

                </h2>



                <p

                  style={{

                    margin:

                      "5px 0 0",

                    color:

                      "#64748b",

                    fontSize: 13,

                  }}

                >

                  Complete vendor

                  submission and

                  Oracle status

                  details.

                </p>

              </div>



              <button

                type="button"

                onClick={() =>

                  onClose()

                }

                aria-label="Close"

                style={{

                  border:

                    "1px solid #d9e0dd",

                  background:

                    "#ffffff",

                  borderRadius: 8,

                  width: 36,

                  height: 36,

                  cursor:

                    "pointer",

                  fontSize: 20,

                  lineHeight: 1,

                }}

              >

                ×

              </button>

            </div>



            <div

              style={{

                padding:

                  "22px",

              }}

            >

              <div

                style={{

                  display:

                    "grid",

                  gridTemplateColumns:

                    "repeat(3, minmax(0, 1fr))",

                  gap: 14,

                }}

              >

                {[

                  [

                    "Invoice No",

                    invoice.invoiceNumber ||

                      "-",

                  ],

                  [

                    "Vendor",

                    invoice.vendorName ||

                      "-",

                  ],

                  [

                    "Invoice Date",

                    formatDate(

                      invoice.invoiceDate

                    ),

                  ],

                  [

                    "Invoice Amount",

                    `PKR ${Number(

                      invoice.invoiceAmount ||

                        0

                    ).toLocaleString()}`,

                  ],

                  [

                    "Status",

                    invoice.status ||

                      "-",

                  ],

                  [
                    "Payment Status",
                    invoice.paymentStatus || "-",
                  ],

                  [

                    "Oracle Invoice No",

                    invoice.oracleInvoiceNo ||

                      "-",

                  ],

                  ["Doc Sequence ID", invoice.docSequenceId || "-"],
                  ["Voucher Number", invoice.voucherNumber || "-"],
                  ["Pay Group", invoice.payGroup || "-"],

                  [

                    "PO No(s)",

                    invoice.poNumbers?.join(

                      ", "

                    ) || "-",

                  ],

                  [

                    "GRN No(s)",

                    invoice.grnNumbers?.join(

                      ", "

                    ) || "-",

                  ],

                  [

                    "Raw Status",

                    invoice.rawStatus ||

                      "-",

                  ],

                  [

                    "Integration Status",

                    invoice.integrationStatus ||

                      "-",

                  ],

                  [

                    "Last Updated",

                    formatDate(

                      invoice.updatedAt

                    ),

                  ],

                ].map(

                  ([label, value]) => (

                    <div

                      key={label}

                      style={{

                        border:

                          "1px solid #e5e7eb",

                        borderRadius: 10,

                        padding:

                          "12px 14px",

                        minWidth: 0,

                      }}

                    >

                      <div

                        style={{

                          fontSize: 11,

                          color:

                            "#64748b",

                          marginBottom: 5,

                          fontWeight: 600,

                        }}

                      >

                        {label}

                      </div>



                      <div

                        style={{

                          fontSize: 13,

                          color:

                            "#0f172a",

                          fontWeight: 600,

                          wordBreak:

                            "break-word",

                        }}

                      >

                        {value}

                      </div>

                    </div>

                  )

                )}

              </div>



              <div

                style={{

                  display:

                    "grid",

                  gridTemplateColumns:

                    "1fr 1fr",

                  gap: 14,

                  marginTop: 14,

                }}

              >

                <div

                  style={{

                    border:

                      "1px solid #e5e7eb",

                    borderRadius: 10,

                    padding:

                      "12px 14px",

                  }}

                >

                  <div

                    style={{

                      fontSize: 11,

                      color:

                        "#64748b",

                      marginBottom: 6,

                      fontWeight: 600,

                    }}

                  >

                    Description

                  </div>



                  <div

                    style={{

                      fontSize: 13,

                      color:

                        "#0f172a",

                      whiteSpace:

                        "pre-wrap",

                    }}

                  >

                    {invoice.description ||

                      "-"}

                  </div>

                </div>



                <div

                  style={{

                    border:

                      "1px solid #e5e7eb",

                    borderRadius: 10,

                    padding:

                      "12px 14px",

                  }}

                >

                  <div

                    style={{

                      fontSize: 11,

                      color:

                        "#64748b",

                      marginBottom: 6,

                      fontWeight: 600,

                    }}

                  >

                    Remarks

                  </div>



                  <div

                    style={{

                      fontSize: 13,

                      color:

                        "#0f172a",

                      whiteSpace:

                        "pre-wrap",

                    }}

                  >

                    {invoice.remarks ||

                      "-"}

                  </div>

                </div>

              </div>



              <div style={{ marginTop: 22 }}>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 10 }}>
                  <h3 style={{ margin: 0, fontSize: 15 }}>Submitted PO Lines</h3>
                  <span style={{ fontSize: 12, color: "#64748b" }}>
                    {selectedPoLines.length} {selectedPoLines.length === 1 ? "line" : "lines"}
                  </span>
                </div>
                {selectedPoLines.length ? (
                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, textAlign: "left" }}>
                      <thead>
                        <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e5e7eb" }}>
                          {["PO Number", "GRN Number", "PO Line", "Item Description", "Submitted Qty", "Unit Price", "Amount"].map((heading) => (
                            <th key={heading} style={{ padding: "11px 9px", whiteSpace: "nowrap" }}>{heading}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {selectedPoLines.map((line, index) => (
                          <tr key={`${line.poNumber || "po"}-${line.grnNumber || "grn"}-${line.poLine ?? line.poLineNumber ?? line.lineNumber ?? index}-${index}`} style={{ borderBottom: "1px solid #e5e7eb" }}>
                            <td style={{ padding: "11px 9px" }}>{formatLineNumber(line.poNumber)}</td>
                            <td style={{ padding: "11px 9px" }}>{formatLineNumber(line.grnNumber)}</td>
                            <td style={{ padding: "11px 9px" }}>{formatLineNumber(line.poLine ?? line.poLineNumber ?? line.lineNumber)}</td>
                            <td style={{ padding: "11px 9px", minWidth: 210 }}>{line.itemDescription || line.description || "-"}</td>
                            <td style={{ padding: "11px 9px", textAlign: "right" }}>{formatLineAmount(line.submittedQuantity ?? line.submittedQty ?? line.allocatedQuantity ?? line.quantity)}</td>
                            <td style={{ padding: "11px 9px", textAlign: "right" }}>{formatLineAmount(line.unitPrice)}</td>
                            <td style={{ padding: "11px 9px", textAlign: "right" }}>{formatLineAmount(line.amount ?? line.lineAmount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ padding: "15px 12px", border: "1px dashed #d6dedb", borderRadius: 8, fontSize: 12, color: "#64748b" }}>
                    Submitted PO line details are not available in the Finance dashboard response for this invoice.
                  </div>
                )}
              </div>

              <div

                style={{

                  marginTop: 22,

                }}

              >

                <div

                  style={{

                    display:

                      "flex",

                    alignItems:

                      "center",

                    justifyContent:

                      "space-between",

                    gap: 12,

                    marginBottom: 10,

                  }}

                >

                  <h3

                    style={{

                      margin: 0,

                      fontSize: 15,

                    }}

                  >

                    Submitted

                    Attachments

                  </h3>



                  <span

                    style={{

                      fontSize: 12,

                      color:

                        "#64748b",

                    }}

                  >

                    {

                      selectedDocuments.length

                    }{" "}

                    file

                    {selectedDocuments.length ===

                    1

                      ? ""

                      : "s"}

                  </span>

                </div>



                {selectedDocuments.length ? (

                  <div

                    style={{

                      display:

                        "flex",

                      flexDirection:

                        "column",

                      gap: 10,

                    }}

                  >

                    {selectedDocuments.map(

                      (

                        document

                      ) => (

                        <div

                          key={

                            document.id

                          }

                          style={{

                            display:

                              "flex",

                            alignItems:

                              "center",

                            justifyContent:

                              "space-between",

                            gap: 14,

                            border:

                              "1px solid #e5e7eb",

                            borderRadius: 10,

                            padding:

                              "11px 13px",

                          }}

                        >

                          <div

                            style={{

                              minWidth:

                                0,

                            }}

                          >

                            <div

                              style={{

                                fontWeight: 700,

                                fontSize: 12,

                                color:

                                  "#0f172a",

                              }}

                            >

                              {documentLabel(

                                document.documentType

                              )}

                            </div>



                            <div

                              title={

                                document.originalFileName

                              }

                              style={{

                                marginTop: 3,

                                color:

                                  "#64748b",

                                fontSize: 12,

                                overflow:

                                  "hidden",

                                textOverflow:

                                  "ellipsis",

                                whiteSpace:

                                  "nowrap",

                                maxWidth:

                                  520,

                              }}

                            >

                              {

                                document.originalFileName

                              }

                            </div>

                          </div>



                          <div

                            style={{

                              display:

                                "flex",

                              alignItems:

                                "center",

                              gap: 8,

                              flexShrink: 0,

                            }}

                          >

                            <ActionIconButton action="View"

                              

                              type="button"

                              disabled={

                                documentActionId ===

                                document.id

                              }

                              onClick={() =>

                                handleView(

                                  document

                                )

                              }

                             />



                            <ActionIconButton action="Download"

                              

                              type="button"

                              disabled={

                                documentActionId ===

                                document.id

                              }

                              onClick={() =>

                                handleDownload(

                                  document

                                )

                              }

                             />

                          </div>

                        </div>

                      )

                    )}

                  </div>

                ) : (

                  <div

                    style={{

                      border:

                        "1px dashed #d6dedb",

                      borderRadius: 10,

                      padding: 20,

                      textAlign:

                        "center",

                      color:

                        "#64748b",

                      fontSize: 13,

                    }}

                  >

                    No submitted

                    attachments are

                    available for this

                    invoice.

                  </div>

                )}

              </div>

            </div>

          </div>

        </div>

      )}
  </>;
}
