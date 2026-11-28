import PDFDocument from "pdfkit";
import {
  signedCentsToMoney,
  signedMoneyToCents,
} from "@/lib/payments/state";
import type { InvoiceRegisterItem } from "./query";

const PAGE_MARGIN = 36;
const TABLE_HEADER_HEIGHT = 24;
type PdfColumn = {
  label: string;
  width: number;
  align: "left" | "right";
};
const COLUMNS: PdfColumn[] = [
  { label: "Invoice", width: 104, align: "left" },
  { label: "Customer / account", width: 130, align: "left" },
  { label: "Meter / usage", width: 112, align: "left" },
  { label: "Total", width: 96, align: "right" },
  { label: "Paid", width: 74, align: "right" },
  { label: "Outstanding", width: 100, align: "right" },
  { label: "Due date", width: 80, align: "left" },
  { label: "Status", width: 72, align: "left" },
];
const TABLE_WIDTH = COLUMNS.reduce((total, column) => total + column.width, 0);

type InvoiceRegisterPdfOptions = {
  searchTerm: string;
  generatedAt?: Date;
};

function formatNairobiDate(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "Africa/Nairobi",
  }).format(new Date(`${value}T00:00:00+03:00`));
}

function formatNairobiDateTime(value: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(new Date(value));
}

function formatCorrectionAdjustment(value: string): string {
  const cents = signedMoneyToCents(value);
  if (cents === null) {
    throw new Error("An invoice correction adjustment has an invalid amount.");
  }
  if (cents === BigInt(0)) return "No correction adjustment";
  return cents > BigInt(0)
    ? `Ksh ${value} owed`
    : `Ksh ${signedCentsToMoney(-cents)} credit`;
}

function getInvoiceCells(invoice: InvoiceRegisterItem): string[] {
  const totalDetails = [`Ksh ${invoice.adjustedAmount}`];
  if (invoice.correctionAdjustment !== "0.00") {
    totalDetails.push(
      `Original Ksh ${invoice.originalAmount}`,
      formatCorrectionAdjustment(invoice.correctionAdjustment),
    );
  }

  return [
    [
      invoice.invoiceNumber,
      `Issued ${formatNairobiDateTime(invoice.issuedAt)}`,
      `${formatNairobiDate(invoice.billingPeriodStart)} to ${formatNairobiDate(invoice.billingPeriodEnd)}`,
    ].join("\n"),
    `${invoice.customerName}\n${invoice.customerNumber} / ${invoice.accountNumber}`,
    `${invoice.meterSerialNumber}\n${invoice.previousReading} to ${invoice.currentReading} m3\n${invoice.consumption} m3 consumed`,
    totalDetails.join("\n"),
    `Ksh ${invoice.allocatedAmount}`,
    `Ksh ${invoice.outstandingAmount}`,
    formatNairobiDate(invoice.dueDate),
    invoice.status.replaceAll("_", " "),
  ];
}

function drawTableHeader(document: PDFKit.PDFDocument, y: number): number {
  const x = PAGE_MARGIN;
  document
    .rect(x, y, TABLE_WIDTH, TABLE_HEADER_HEIGHT)
    .fillAndStroke("#f1f5f9", "#e2e8f0");
  document.font("Helvetica-Bold").fontSize(7).fillColor("#475569");

  let columnX = x;
  for (const column of COLUMNS) {
    document.text(column.label.toUpperCase(), columnX + 6, y + 8, {
      width: column.width - 12,
      align: column.align ?? "left",
      lineBreak: false,
    });
    columnX += column.width;
  }

  return y + TABLE_HEADER_HEIGHT;
}

function drawPageHeader(
  document: PDFKit.PDFDocument,
  searchTerm: string,
  invoiceCount: number,
  generatedAt: Date,
  continued: boolean,
): number {
  const x = PAGE_MARGIN;
  const contentWidth = document.page.width - PAGE_MARGIN * 2;
  const titleY = PAGE_MARGIN;
  document
    .font("Helvetica-Bold")
    .fontSize(17)
    .fillColor("#0f172a")
    .text(
      continued ? "Invoice Register (continued)" : "Invoice Register",
      x,
      titleY,
      { width: contentWidth },
    );

  const generatedLabel = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Nairobi",
  }).format(generatedAt);
  const searchLabel = searchTerm
    ? `Search: ${searchTerm.replace(/\s+/gu, " ")}`
    : "Search: All recent invoices";
  const details = `Ololua Water Services | Generated ${generatedLabel} | ${invoiceCount} ${invoiceCount === 1 ? "invoice" : "invoices"} | ${searchLabel}`;
  document.font("Helvetica").fontSize(8).fillColor("#475569");
  const detailsY = titleY + 27;
  const detailsHeight = document.heightOfString(details, {
    width: contentWidth,
  });
  document.text(details, x, detailsY, { width: contentWidth });

  const tableY = detailsY + detailsHeight + 13;
  document
    .moveTo(x, tableY - 5)
    .lineTo(x + contentWidth, tableY - 5)
    .lineWidth(0.7)
    .strokeColor("#cbd5e1")
    .stroke();
  return drawTableHeader(document, tableY);
}

export async function createInvoiceRegisterPdf(
  invoices: InvoiceRegisterItem[],
  options: InvoiceRegisterPdfOptions,
): Promise<Buffer> {
  const document = new PDFDocument({
    size: "A4",
    layout: "landscape",
    margins: {
      top: PAGE_MARGIN,
      bottom: PAGE_MARGIN,
      left: PAGE_MARGIN,
      right: PAGE_MARGIN,
    },
  });
  const chunks: Buffer[] = [];
  const output = new Promise<Buffer>((resolve, reject) => {
    document.on("data", (chunk: Buffer | Uint8Array) => {
      chunks.push(Buffer.from(chunk));
    });
    document.once("end", () => resolve(Buffer.concat(chunks)));
    document.once("error", reject);
  });

  let y = drawPageHeader(
    document,
    options.searchTerm,
    invoices.length,
    options.generatedAt ?? new Date(),
    false,
  );
  const bottomLimit = document.page.height - PAGE_MARGIN;

  if (invoices.length === 0) {
    document
      .font("Helvetica")
      .fontSize(10)
      .fillColor("#475569")
      .text("No invoices matched this search.", PAGE_MARGIN + 6, y + 12);
  }

  invoices.forEach((invoice, index) => {
    const cells = getInvoiceCells(invoice);
    document.font("Helvetica").fontSize(8);
    const rowHeight = Math.max(
      34,
      ...cells.map((cell, cellIndex) =>
        document.heightOfString(cell, {
          width: COLUMNS[cellIndex].width - 12,
          lineGap: 1,
        }),
      ),
    ) + 12;

    if (y + rowHeight > bottomLimit) {
      document.addPage();
      y = drawPageHeader(
        document,
        options.searchTerm,
        invoices.length,
        options.generatedAt ?? new Date(),
        true,
      );
    }

    document
      .rect(PAGE_MARGIN, y, TABLE_WIDTH, rowHeight)
      .fill(index % 2 === 0 ? "#ffffff" : "#f8fafc");
    let columnX = PAGE_MARGIN;
    cells.forEach((cell, cellIndex) => {
      const column = COLUMNS[cellIndex];
      document
        .font(column.label === "Status" ? "Helvetica-Bold" : "Helvetica")
        .fontSize(8)
        .fillColor(column.label === "Outstanding" ? "#115e59" : "#1e293b")
        .text(cell, columnX + 6, y + 6, {
          width: column.width - 12,
          align: column.align ?? "left",
          lineGap: 1,
        });
      columnX += column.width;
    });
    document
      .moveTo(PAGE_MARGIN, y + rowHeight)
      .lineTo(PAGE_MARGIN + TABLE_WIDTH, y + rowHeight)
      .lineWidth(0.5)
      .strokeColor("#e2e8f0")
      .stroke();
    y += rowHeight;
  });

  document.end();
  return output;
}
