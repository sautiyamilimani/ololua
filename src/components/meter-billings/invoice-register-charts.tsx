"use client";

import type { InvoiceRegisterSummary } from "@/lib/meter-billings/state";
import {
  moneyToCents,
  signedCentsToMoney,
} from "@/lib/payments/state";
import { MaterialIcon } from "@/components/ui/material-icon";

type DonutSegment = {
  key: string;
  title: string;
  amountLabel: string;
  count: number;
  amount: string;
  color: string;
};

function formatKes(value: string): string {
  const match = /^(-?)(\d+)\.(\d{2})$/u.exec(value);
  if (!match) {
    throw new Error("An invoice summary amount could not be formatted.");
  }
  const wholeAmount = BigInt(match[2]).toLocaleString("en-KE");
  const sign = match[1] === "-" ? "-" : "";
  return `${sign}Ksh ${wholeAmount}.${match[3]}`;
}

function getNonOverdueAmount(summary: InvoiceRegisterSummary): string {
  const remaining = moneyToCents(summary.remainingAmount);
  const overdue = moneyToCents(summary.overdueAmount);
  if (remaining === null || overdue === null || overdue > remaining) {
    throw new Error("Invoice summary outstanding balances are inconsistent.");
  }
  return signedCentsToMoney(remaining - overdue);
}

function formatPercent(share: number): string {
  const percentage = share * 100;
  if (percentage > 0 && percentage < 1) return "<1%";
  return `${Math.round(percentage)}%`;
}

export function InvoiceRegisterCharts({
  summary,
}: {
  summary: InvoiceRegisterSummary;
}) {
  const nonOverdueCount =
    summary.remainingInvoiceCount - summary.overdueInvoiceCount;
  if (
    nonOverdueCount < 0 ||
    summary.paidInvoiceCount +
      nonOverdueCount +
      summary.overdueInvoiceCount !==
      summary.totalInvoiceCount
  ) {
    throw new Error("Invoice summary status counts are inconsistent.");
  }
  const nonOverdueAmount = getNonOverdueAmount(summary);
  const donutSegments: DonutSegment[] = [
    {
      key: "paid",
      title: "Paid",
      amountLabel: "Paid / allocated",
      count: summary.paidInvoiceCount,
      amount: summary.paidAmount,
      color: "#047857",
    },
    {
      key: "current",
      title: "Current due",
      amountLabel: "Current due",
      count: nonOverdueCount,
      amount: nonOverdueAmount,
      color: "#0369a1",
    },
    {
      key: "overdue",
      title: "Overdue",
      amountLabel: "Overdue",
      count: summary.overdueInvoiceCount,
      amount: summary.overdueAmount,
      color: "#be123c",
    },
  ];
  return (
    <section
      aria-label="Invoice summary"
      className="space-y-3"
      key={[
        summary.totalInvoiceCount,
        summary.totalAmount,
        summary.paidInvoiceCount,
        summary.paidAmount,
        summary.overdueInvoiceCount,
        summary.overdueAmount,
        summary.remainingInvoiceCount,
        summary.remainingAmount,
      ].join(":")}
    >
      <article
        aria-labelledby="invoice-summary-mobile-title"
        className="rounded-[18px] bg-[var(--surface-container-low)] p-3 shadow-[var(--shadow-soft)] sm:hidden"
      >
        <h2
          className="mb-3 text-base font-bold text-[var(--ink)]"
          id="invoice-summary-mobile-title"
        >
          Invoice summary
        </h2>
        <div className="relative mx-auto aspect-square w-full max-w-[220px]">
          <svg
            aria-labelledby="invoice-donut-title invoice-donut-description"
            className="size-full"
            role="img"
            viewBox="0 0 200 200"
          >
            <title id="invoice-donut-title">Invoice status share</title>
            <desc id="invoice-donut-description">
              Share of invoices that are paid, currently due, or overdue.
            </desc>
            <circle
              cx="100"
              cy="100"
              fill="none"
              r="63"
              stroke="#e2e8f0"
              strokeWidth="24"
            />
            {(() => {
              const radius = 63;
              const circumference = 2 * Math.PI * radius;
              let offset = 0;
              return donutSegments.map((segment) => {
                const share =
                  summary.totalInvoiceCount === 0
                    ? 0
                    : segment.count / summary.totalInvoiceCount;
                const length = circumference * share;
                const midpoint = -90 + (offset + length / 2) / circumference * 360;
                const radians = (midpoint * Math.PI) / 180;
                const labelX = Number((100 + 63 * Math.cos(radians)).toFixed(3));
                const labelY = Number((100 + 63 * Math.sin(radians) + 3).toFixed(3));
                const currentOffset = offset;
                offset += length;

                if (segment.count === 0) return null;

                return (
                  <g key={segment.key}>
                    <circle
                      cx="100"
                      cy="100"
                      fill="none"
                      r={radius}
                      stroke={segment.color}
                      strokeDasharray={`${length} ${circumference - length}`}
                      strokeDashoffset={-currentOffset}
                      strokeWidth="24"
                      transform="rotate(-90 100 100)"
                    />
                    <text
                      dominantBaseline="middle"
                      fill="white"
                      fontSize="9"
                      fontWeight="700"
                      textAnchor="middle"
                      x={labelX}
                      y={labelY}
                    >
                      {formatPercent(share)}
                    </text>
                  </g>
                );
              });
            })()}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-10 text-center">
            <span className="text-[10px] font-medium uppercase tracking-wide text-[var(--muted)]">
              Total invoiced
            </span>
            <strong className="mt-1 break-all text-xs font-bold leading-tight text-[var(--ink)]">
              {formatKes(summary.totalAmount)}
            </strong>
          </div>
        </div>
        <ul
          aria-label="Invoice status legend"
          className="flex flex-wrap justify-center gap-x-4 gap-y-2 py-1"
        >
          {donutSegments.map((segment) => (
            <li
              className="flex items-center gap-1.5 text-xs font-medium text-[var(--muted)]"
              key={segment.key}
            >
              <span
                aria-hidden="true"
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: segment.color }}
              />
              {segment.title}
            </li>
          ))}
        </ul>
        <dl className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--surface-container)] p-3">
          {donutSegments.map((segment) => (
            <div className="min-w-0 text-center" key={segment.key}>
              <dt className="break-words text-[11px] font-medium leading-tight text-[var(--muted)]">
                {segment.amountLabel}
              </dt>
              <dd className="mt-1 break-words text-[11px] font-bold tabular-nums text-[var(--ink)]">
                {formatKes(segment.amount)}
              </dd>
            </div>
          ))}
        </dl>
      </article>

      <div
        aria-label="Invoice register summary"
        className="hidden items-center justify-between gap-4 rounded-[18px] bg-[#c5e7ff] px-5 py-3 text-[#001e2c] sm:flex"
      >
        <div className="flex min-w-0 items-center gap-3">
          <MaterialIcon name="receipt_long" size={22} />
          <div className="min-w-0">
            <p className="text-sm font-bold">Invoice register</p>
            <p className="text-xs font-medium">
              {new Intl.NumberFormat("en-KE").format(summary.totalInvoiceCount)}{" "}
              {summary.totalInvoiceCount === 1 ? "invoice" : "invoices"}
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-xs font-semibold">Total invoiced</p>
          <p className="text-base font-extrabold tabular-nums">
            {formatKes(summary.totalAmount)}
          </p>
        </div>
      </div>
    </section>
  );
}
