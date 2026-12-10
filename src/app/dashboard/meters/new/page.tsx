import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { MeterCreateForm } from "@/components/meters/meter-form";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { getActiveSession } from "@/lib/auth/session";
import {
  METER_MANAGE_PERMISSION,
  userHasPermission,
} from "@/lib/auth/permissions";
import {
  isValidSessionToken,
  SESSION_COOKIE_NAME,
} from "@/lib/auth/session-token";

export const instant = false;

export const metadata: Metadata = {
  title: "Add meter | Ololua Water Services",
};

export default async function NewMeterPage() {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!isValidSessionToken(token)) redirect("/sign-in");
  const session = await getActiveSession(token);
  if (!session) redirect("/sign-in");
  if (
    session.user.accountType !== "staff" ||
    !(await userHasPermission(session.user.id, METER_MANAGE_PERMISSION))
  ) {
    return (
      <section className="app-card p-6">
        <h1 className="sr-only text-2xl font-bold text-[var(--ink)] lg:not-sr-only">Add meter</h1>
        <p className="mt-3 text-sm text-slate-600">
          You do not have permission to manage meters.
        </p>
      </section>
    );
  }

  return (
    <section className="mx-auto w-full max-w-xl space-y-6">
      <Breadcrumbs
        items={[
          { label: "Dashboard", href: "/dashboard" },
          { label: "Meters", href: "/dashboard/meters" },
          { label: "Add meter" },
        ]}
      />
      <div className="rounded-[18px] bg-[var(--surface-container-low)] p-6 shadow-[var(--shadow-soft)] sm:p-8">
        <header className="mb-6">
          <p className="mb-2 text-sm font-semibold text-[var(--blue)]">Assets</p>
          <h1 className="sr-only text-2xl font-bold text-[var(--ink)] lg:not-sr-only">Add meter</h1>
          <p className="mt-2 text-sm text-[var(--muted)]">
            Create a physical meter record. It starts as active.
          </p>
        </header>
        <MeterCreateForm />
      </div>
    </section>
  );
}
