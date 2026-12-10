"use client";

import {
  CustomerInvitationFlow,
  type CustomerInvitationOption,
} from "@/components/auth/customer-invitation-flow";

export function CustomerInvitationControl({
  customer,
}: {
  customer: CustomerInvitationOption;
}) {
  const invitationPanelId = `customer-invitation-${customer.id}`;

  return (
    <details className="mt-3">
      <summary
        aria-controls={invitationPanelId}
        className="inline-flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg bg-teal-800 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-800"
      >
        <svg
          aria-hidden="true"
          className="size-4"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.8"
          viewBox="0 0 24 24"
        >
          <path d="M4 5h16v14H4z" />
          <path d="m4 7 8 6 8-6" />
          <path d="M18 3v4M16 5h4" />
        </svg>
        Invite customer
      </summary>
      <div
        className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4"
        id={invitationPanelId}
      >
        <CustomerInvitationFlow
          customers={[customer]}
          initialCustomerId={customer.id}
        />
      </div>
    </details>
  );
}
