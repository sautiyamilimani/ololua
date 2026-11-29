"use client";

import type { InvoiceRegisterSummary } from "@/lib/meter-billings/state";
import {
  moneyToCents,
  signedCentsToMoney,
} from "@/lib/payments/state";

type SummaryMetric = {
  key: string;
  title: string;
  count: number;
  amount: string;
  barClass: string;
};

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

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-KE").format(value);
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
  const metrics: SummaryMetric[] = [
    {
      key: "total",
      title: "Total",
      count: summary.totalInvoiceCount,
      amount: summary.totalAmount,
      barClass: "bg-sky-600",
    },
    {
      key: "paid",
      title: "Paid",
      count: summary.paidInvoiceCount,
      amount: summary.paidAmount,
      barClass: "bg-emerald-600",
    },
    {
      key: "overdue",
      title: "Overdue",
      count: summary.overdueInvoiceCount,
      amount: summary.overdueAmount,
      barClass: "bg-rose-600",
    },
    {
      key: "remaining",
      title: "Remaining",
      count: summary.remainingInvoiceCount,
      amount: summary.remainingAmount,
      barClass: "bg-amber-500",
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
        className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:hidden"
      >
        <h2
          className="mb-3 text-base font-semibold text-slate-900"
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
                const labelX = 100 + 63 * Math.cos(radians);
                const labelY = 100 + 63 * Math.sin(radians) + 3;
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
            <span className="text-[10px] font-medium uppercase tracking-wide text-slate-500">
              Total invoiced
            </span>
            <strong className="mt-1 break-all text-xs font-bold leading-tight text-slate-950">
              {formatKes(summary.totalAmount)}
            </strong>
          </div>
        </div>
        <dl className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
          {donutSegments.map((segment) => (
            <div className="min-w-0 text-center" key={segment.key}>
              <dt className="break-words text-[11px] font-medium leading-tight text-slate-500">
                {segment.amountLabel}
              </dt>
              <dd className="mt-1 break-words text-[11px] font-semibold tabular-nums text-slate-900">
                {formatKes(segment.amount)}
              </dd>
            </div>
          ))}
        </dl>
      </article>

      <header className="hidden items-end justify-between gap-2 px-1 sm:flex">
        <h2
          className="text-base font-semibold text-slate-900"
          id="invoice-summary-desktop-title"
        >
          Invoice summary
        </h2>
      </header>

      <div className="hidden gap-3 sm:grid sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => {
          const percentage =
            summary.totalInvoiceCount === 0
              ? 0
              : Math.min(
                  100,
                  (metric.count / summary.totalInvoiceCount) * 100,
                );

          return (
            <article
              aria-labelledby={`invoice-summary-${metric.key}`}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              key={metric.key}
            >
              <div className="flex items-start justify-between gap-3">
                <h3
                  className="text-sm font-semibold text-slate-700"
                  id={`invoice-summary-${metric.key}`}
                >
                  {metric.title}
                </h3>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                  {formatCount(metric.count)}{" "}
                  {metric.count === 1 ? "invoice" : "invoices"}
                </span>
              </div>

              <p className="mt-3 text-xl font-bold tracking-tight text-slate-950">
                {formatKes(metric.amount)}
              </p>

              <div
                aria-label={`${metric.title} invoice share`}
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={Math.round(percentage)}
                className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100"
                role="meter"
              >
                <div
                  className={`invoice-chart-fill h-full rounded-full ${metric.barClass}`}
                  style={{ width: `${percentage}%` }}
                />
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
