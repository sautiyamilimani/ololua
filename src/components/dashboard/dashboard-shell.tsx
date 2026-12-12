"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { MaterialIcon, type MaterialIconName } from "@/components/ui/material-icon";

type DashboardShellProps = {
  children: ReactNode;
  fullName: string;
  email: string;
  canManageStaffAccounts: boolean;
  canReadCustomers: boolean;
  canRecordPayments: boolean;
  canReadMeters: boolean;
  canAccessMeterReadings: boolean;
  hasPersonalCustomerAccount: boolean;
  bottomNavVariant: "admin" | "officer" | "customer";
};

function getDashboardPageTitle(
  pathname: string,
  bottomNavVariant: DashboardShellProps["bottomNavVariant"],
): string {
  if (pathname === "/dashboard") {
    return bottomNavVariant === "customer" ? "Customer portal" : "Dashboard";
  }

  const titles: Record<string, string> = {
    "/dashboard/account": "My account",
    "/dashboard/accounts/customers": "Customers",
    "/dashboard/accounts/customers/new": "Add customer",
    "/dashboard/accounts/customers/trashed": "Trashed customers",
    "/dashboard/accounts/operators": "Operators",
    "/dashboard/accounts/users": "Operators",
    "/dashboard/billings": "Payments",
    "/dashboard/invoices": "Invoices",
    "/dashboard/meter-readings": "Meter readings",
    "/dashboard/meters": "Meters",
    "/dashboard/meters/new": "Add meter",
    "/dashboard/my-customer-account": "My customer account",
    "/dashboard/settings": "Billing and SMS settings",
    "/dashboard/usage": "Usage",
  };
  const exactTitle = titles[pathname];
  if (exactTitle) return exactTitle;

  if (pathname.startsWith("/dashboard/accounts/customers/")) {
    const segments = pathname.split("/").filter(Boolean);
    if (segments[4] === "meter-accounts" && segments[5] === "new") {
      return "Add service account";
    }
    if (segments[4] === "meter-accounts" && segments[5]) {
      return "Customer service account";
    }
    if (segments.length === 4) return "Customer details";
  }

  if (pathname.startsWith("/dashboard/accounts/users/")) {
    return "Staff account details";
  }
  if (pathname.startsWith("/dashboard/meters/")) {
    return "Meter details";
  }

  return "Dashboard";
}

export function DashboardShell({
  children,
  fullName,
  email,
  canManageStaffAccounts,
  canReadCustomers,
  canRecordPayments,
  canReadMeters,
  canAccessMeterReadings,
  hasPersonalCustomerAccount,
  bottomNavVariant,
}: DashboardShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desktopNavigationOpen, setDesktopNavigationOpen] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const pageTitle = getDashboardPageTitle(pathname, bottomNavVariant);

  async function signOut(): Promise<void> {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch("/api/auth/session", {
        method: "DELETE",
        cache: "no-store",
        credentials: "same-origin",
        headers: { "X-CSRF-Protection": "1" },
      });
    } finally {
      router.replace("/sign-in");
    }
  }

  const bottomItems: { label: string; href: string; icon: MaterialIconName }[] =
    bottomNavVariant === "admin"
      ? [
          { label: "Dashboard", href: "/dashboard", icon: "dashboard" },
          { label: "Invoices", href: "/dashboard/invoices", icon: "receipt_long" },
          { label: "Payments", href: "/dashboard/billings", icon: "payments" },
          { label: "Customers", href: "/dashboard/accounts/customers", icon: "group" },
        ]
      : bottomNavVariant === "officer"
        ? [
            { label: "Dashboard", href: "/dashboard", icon: "dashboard" },
            { label: "Readings", href: "/dashboard/meter-readings", icon: "monitoring" },
            { label: "Customers", href: "/dashboard/accounts/customers", icon: "group" },
            { label: "Meters", href: "/dashboard/meters", icon: "speed" },
          ]
        : [
            { label: "Dashboard", href: "/dashboard", icon: "dashboard" },
            { label: "Payments", href: "/dashboard/billings", icon: "payments" },
            { label: "Usage", href: "/dashboard/usage", icon: "monitoring" },
            { label: "Profile", href: "/change-password", icon: "person" },
          ];

  return (
    <div className="min-h-[100dvh] bg-[var(--paper)]">
      {drawerOpen && (
        <button
          aria-label="Close navigation"
          className="fixed inset-x-0 bottom-0 top-16 z-30 bg-[var(--deep)]/30 backdrop-blur-sm lg:inset-0 lg:hidden"
          onClick={() => setDrawerOpen(false)}
          type="button"
        />
      )}

      <aside
        className={`fixed bottom-0 left-0 top-16 z-40 flex w-72 flex-col bg-[var(--surface-container-low)] shadow-[20px_0_50px_-35px_rgba(16,35,46,.24)] transition-transform lg:inset-y-0 lg:shadow-none ${
          drawerOpen ? "translate-x-0" : "-translate-x-full"
        } ${desktopNavigationOpen ? "lg:translate-x-0" : "lg:-translate-x-full"}`}
        id="dashboard-navigation"
      >
        <div className="flex h-20 items-center gap-3 px-6">
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-xl bg-[#c5e7ff] text-[#001e2c]"
          >
            <MaterialIcon name="water_drop" size={22} />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold text-[var(--ink)]">
              OLOLOA WATER SERVICES
            </p>
            <p className="truncate text-xs text-[var(--muted)]">MIS</p>
          </div>
        </div>

        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-2">
          <ul className="space-y-1">
            <li>
              <Link
                aria-current={pathname === "/dashboard" ? "page" : undefined}
                className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-sm font-semibold transition ${
                  pathname === "/dashboard"
                    ? "bg-[#c5e7ff] text-[#001e2c]"
                    : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                }`}
                href="/dashboard"
                onClick={() => setDrawerOpen(false)}
              >
                <MaterialIcon name="dashboard" />
                Dashboard
              </Link>
            </li>
            {canReadMeters && (
              <li>
                <Link
                  aria-current={pathname.startsWith("/dashboard/meters") ? "page" : undefined}
                  className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-sm font-semibold transition ${
                    pathname.startsWith("/dashboard/meters")
                      ? "bg-[#c5e7ff] text-[#001e2c]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                  }`}
                  href="/dashboard/meters"
                  onClick={() => setDrawerOpen(false)}
                >
                  <MaterialIcon name="speed" />
                  Meters
                </Link>
              </li>
            )}
            {canAccessMeterReadings && (
              <li>
                <Link
                  aria-current={pathname.startsWith("/dashboard/meter-readings") ? "page" : undefined}
                  className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-sm font-semibold transition ${
                    pathname.startsWith("/dashboard/meter-readings")
                      ? "bg-[#c5e7ff] text-[#001e2c]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                  }`}
                  href="/dashboard/meter-readings"
                  onClick={() => setDrawerOpen(false)}
                >
                  <MaterialIcon name="monitoring" />
                  Meter readings
                </Link>
              </li>
            )}
            {(canRecordPayments || canManageStaffAccounts) && (
              <li>
                <Link
                  aria-current={pathname.startsWith("/dashboard/invoices") ? "page" : undefined}
                  className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-sm font-semibold transition ${
                    pathname.startsWith("/dashboard/invoices")
                      ? "bg-[#c5e7ff] text-[#001e2c]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                  }`}
                  href="/dashboard/invoices"
                  onClick={() => setDrawerOpen(false)}
                >
                  <MaterialIcon name="receipt_long" />
                  Invoices
                </Link>
              </li>
            )}
            {(canManageStaffAccounts || bottomNavVariant === "customer") && (
              <li>
                <Link
                  aria-current={pathname.startsWith("/dashboard/billings") ? "page" : undefined}
                  className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-sm font-semibold transition ${
                    pathname.startsWith("/dashboard/billings")
                      ? "bg-[#c5e7ff] text-[#001e2c]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                  }`}
                  href="/dashboard/billings"
                  onClick={() => setDrawerOpen(false)}
                >
                  <MaterialIcon name="payments" />
                  Payments
                </Link>
              </li>
            )}
            <li>
              <details className="group" open={pathname.startsWith("/dashboard/accounts")}>
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between rounded-full px-4 text-sm font-semibold text-[var(--muted)] transition hover:bg-[var(--surface-container)] hover:text-[var(--ink)]">
                  <span className="flex items-center gap-3">
                    <MaterialIcon name="group" />
                    Accounts
                  </span>
                  <MaterialIcon className="transition group-open:rotate-180" name="expand_more" size={18} />
                </summary>
                <ul className="mt-1 space-y-1 pl-3">
                  {hasPersonalCustomerAccount && (
                    <li>
                      <Link
                        className="flex min-h-10 items-center gap-2.5 rounded-full px-4 text-sm font-medium text-[var(--muted)] transition hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                        href="/dashboard/my-customer-account"
                        onClick={() => setDrawerOpen(false)}
                      >
                        <MaterialIcon name="person" size={18} />
                        My customer account
                      </Link>
                    </li>
                  )}
                  {canReadCustomers && (
                    <li>
                      <Link
                        aria-current={
                          pathname === "/dashboard/accounts/customers" ||
                          pathname.startsWith("/dashboard/accounts/customers/")
                            ? "page"
                            : undefined
                        }
                        className={`flex min-h-10 items-center gap-2.5 rounded-full px-4 text-sm font-medium transition ${
                          pathname === "/dashboard/accounts/customers" ||
                          pathname.startsWith("/dashboard/accounts/customers/")
                            ? "bg-[#c5e7ff] text-[#001e2c]"
                            : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                        }`}
                        href="/dashboard/accounts/customers"
                        onClick={() => setDrawerOpen(false)}
                      >
                        <MaterialIcon name="group" size={18} />
                        Customers
                      </Link>
                    </li>
                  )}
                  {canManageStaffAccounts && (
                    <>
                      <li>
                        <Link
                          className={`flex min-h-10 items-center gap-2.5 rounded-full px-4 text-sm font-medium transition ${
                            pathname.startsWith("/dashboard/accounts/operators") ||
                            pathname.startsWith("/dashboard/accounts/users")
                              ? "bg-[#c5e7ff] text-[#001e2c]"
                              : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                          }`}
                          aria-current={
                            pathname.startsWith("/dashboard/accounts/operators") ||
                            pathname.startsWith("/dashboard/accounts/users")
                              ? "page"
                              : undefined
                          }
                          href="/dashboard/accounts/operators"
                          onClick={() => setDrawerOpen(false)}
                        >
                          <MaterialIcon name="manage_accounts" size={18} />
                          Operators
                        </Link>
                      </li>
                    </>
                  )}
                </ul>
              </details>
            </li>
            {canManageStaffAccounts && (
              <li>
                <Link
                  aria-current={pathname.startsWith("/dashboard/settings") ? "page" : undefined}
                  className={`flex min-h-12 items-center gap-3 rounded-full px-4 text-sm font-semibold transition ${
                    pathname.startsWith("/dashboard/settings")
                      ? "bg-[#c5e7ff] text-[#001e2c]"
                      : "text-[var(--muted)] hover:bg-[var(--surface-container)] hover:text-[var(--ink)]"
                  }`}
                  href="/dashboard/settings"
                  onClick={() => setDrawerOpen(false)}
                >
                  <MaterialIcon name="settings" />
                  Settings
                </Link>
              </li>
            )}
          </ul>
        </nav>

        <div className="p-4">
          <Link
            className="mb-3 flex min-h-16 items-center gap-3 rounded-2xl px-2 transition hover:bg-[var(--surface-container)]"
            href="/dashboard/account"
            onClick={() => setDrawerOpen(false)}
          >
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#c5e7ff] text-sm font-bold text-[#001e2c]"
            >
              {fullName
                .split(/\s+/u)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase())
                .join("") || "U"}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-[var(--ink)]">
                {fullName}
              </span>
              <span className="mt-0.5 block truncate text-xs text-[var(--muted)]">
                {email}
              </span>
            </span>
          </Link>
          <button
            aria-busy={signingOut}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[var(--surface-container)] px-4 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-container-high)] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={signingOut}
            onClick={() => void signOut()}
            type="button"
          >
            <MaterialIcon
              className={signingOut ? "animate-spin" : ""}
              name={signingOut ? "refresh" : "logout"}
              size={18}
            />
            {signingOut ? "Signing out..." : "Sign out"}
          </button>
        </div>
      </aside>

      <div className={`min-w-0 transition-[padding] duration-300 ${desktopNavigationOpen ? "lg:pl-72" : "lg:pl-0"}`}>
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 bg-[var(--paper)]/95 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-xl sm:px-6 lg:hidden">
          <div className="flex min-w-0 items-center">
          <button
            aria-controls="dashboard-navigation"
            aria-expanded={drawerOpen}
            aria-label={drawerOpen ? "Close navigation" : "Open navigation"}
            className="native-press mr-3 flex size-11 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)] lg:hidden"
            onClick={() => setDrawerOpen((isOpen) => !isOpen)}
            type="button"
          >
            <MaterialIcon name={drawerOpen ? "close" : "menu"} />
          </button>
            <span className="min-w-0 truncate text-base font-bold tracking-[-0.02em] text-[var(--ink)] lg:text-lg">
              {pageTitle}
            </span>
          </div>
          <Link
            aria-label={`Open account for ${fullName}`}
            className="flex min-h-10 shrink-0 items-center gap-2 rounded-full bg-[var(--surface-container)] py-1 pl-1 pr-3 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-container-high)]"
            href="/dashboard/account"
          >
            <span className="grid size-8 place-items-center rounded-full bg-[#c5e7ff] text-xs font-bold text-[#001e2c]">
              {fullName
                .split(/\s+/u)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase())
                .join("") || "U"}
            </span>
            <span className="hidden max-w-36 truncate sm:inline">{fullName}</span>
          </Link>
        </header>
        <header className="sticky top-0 z-20 hidden h-14 items-center justify-between gap-3 bg-[var(--paper)]/95 px-6 backdrop-blur-xl lg:flex">
          <div className="flex min-w-0 items-center gap-3">
            <button
              aria-controls="dashboard-navigation"
              aria-expanded={desktopNavigationOpen}
              aria-label={desktopNavigationOpen ? "Collapse navigation" : "Expand navigation"}
              className="native-press flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)]"
              onClick={() => setDesktopNavigationOpen((isOpen) => !isOpen)}
              type="button"
            >
              <MaterialIcon name="menu" />
            </button>
            <span className="text-sm font-bold text-[var(--ink)]">
              Ololua MIS
            </span>
          </div>
          <Link
            aria-label={`Open account for ${fullName}`}
            className="flex min-h-10 shrink-0 items-center gap-2 rounded-full bg-[var(--surface-container)] py-1 pl-1 pr-3 text-sm font-semibold text-[var(--ink)] transition hover:bg-[var(--surface-container-high)]"
            href="/dashboard/account"
          >
            <span className="grid size-8 place-items-center rounded-full bg-[#c5e7ff] text-xs font-bold text-[#001e2c]">
              {fullName
                .split(/\s+/u)
                .filter(Boolean)
                .slice(0, 2)
                .map((part) => part[0]?.toUpperCase())
                .join("") || "U"}
            </span>
            <span className="max-w-40 truncate">{fullName}</span>
          </Link>
        </header>
        <main className="mx-auto min-h-[calc(100dvh-4rem)] w-full max-w-[1560px] overflow-x-clip p-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:p-6 sm:pb-24 lg:p-8 lg:pb-8">
          {children}
        </main>
      </div>
      <nav
        aria-label="Primary mobile navigation"
        className={`inset-x-0 bottom-0 z-20 bg-[var(--surface-container-low)] px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_-20px_rgba(16,35,46,.3)] backdrop-blur-xl lg:hidden ${
          drawerOpen ? "hidden" : "fixed"
        }`}
      >
        <ul className="grid grid-cols-4">
          {bottomItems.map((item) => {
            const active =
              item.href === "/dashboard"
                ? pathname === "/dashboard"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <li key={item.href}>
                <Link
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl px-1 py-2 text-[11px] font-semibold transition ${
                    active
                      ? "text-[#001e2c]"
                      : "text-[var(--muted)] hover:text-[var(--ink)]"
                  }`}
                  href={item.href}
                  onClick={() => setDrawerOpen(false)}
                >
                  <span
                    className={`flex h-8 items-center justify-center rounded-full px-4 transition ${
                      active ? "bg-[#c5e7ff]" : ""
                    }`}
                  >
                    <MaterialIcon name={item.icon} size={20} />
                  </span>
                  <span className="max-w-full truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
