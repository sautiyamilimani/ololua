"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { MaterialIcon } from "@/components/ui/material-icon";
import type {
  InvoiceDisplayStatus,
  InvoiceRegisterSortDirection,
  InvoiceRegisterSortKey,
} from "@/lib/meter-billings/state";

type InvoiceRegisterSearchProps = {
  maxLength: number;
  searchTerm: string;
  status?: InvoiceDisplayStatus;
  sort?: InvoiceRegisterSortKey;
  direction: InvoiceRegisterSortDirection;
  groupByCustomer: boolean;
};

function getSearchHref(
  value: string,
  status: InvoiceDisplayStatus | undefined,
  sort: InvoiceRegisterSortKey | undefined,
  direction: InvoiceRegisterSortDirection,
  groupByCustomer: boolean,
): string {
  const params = new URLSearchParams();
  const searchTerm = value.trim();

  if (searchTerm) params.set("q", searchTerm);
  if (status) params.set("status", status);
  if (sort) {
    params.set("sort", sort);
    params.set("direction", direction);
  }
  if (groupByCustomer) params.set("group", "customer");

  const query = params.toString();
  return query ? `/dashboard/invoices?${query}` : "/dashboard/invoices";
}

export function InvoiceRegisterSearch({
  maxLength,
  searchTerm,
  status,
  sort,
  direction,
  groupByCustomer,
}: InvoiceRegisterSearchProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSearchTerm = useRef(searchTerm);
  const lastSubmittedSearch = useRef(searchTerm);

  const scheduleSearch = useCallback((value: string): void => {
    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
    }

    timeoutRef.current = setTimeout(() => {
      timeoutRef.current = null;
      lastSubmittedSearch.current = value.trim();
      router.replace(getSearchHref(value, status, sort, direction, groupByCustomer), {
        scroll: false,
      });
    }, 300);
  }, [direction, groupByCustomer, router, sort, status]);

  useEffect(() => {
    if (searchTerm === lastSearchTerm.current) return;

    lastSearchTerm.current = searchTerm;
    if (searchTerm === lastSubmittedSearch.current) return;

    if (timeoutRef.current !== null) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (inputRef.current) inputRef.current.value = searchTerm;
    lastSubmittedSearch.current = searchTerm;
  }, [searchTerm]);

  useEffect(() => {
    if (timeoutRef.current !== null && inputRef.current) {
      scheduleSearch(inputRef.current.value);
    }
  }, [scheduleSearch]);

  useEffect(() => {
    return () => {
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
    };
  }, []);

  return (
    <div className="relative flex min-w-0 items-center" role="search">
      <label className="sr-only" htmlFor="invoice-search">
        Search invoices by invoice number, customer, account, or meter
      </label>
      <MaterialIcon
        className="pointer-events-none absolute left-4 text-[var(--muted)]"
        name="search"
        size={20}
      />
      <input
        autoComplete="off"
        className="m3-search-input min-h-11 min-w-0 w-full py-2.5 pl-12 pr-12 text-base outline-none placeholder:text-[var(--muted)] sm:text-sm"
        maxLength={maxLength}
        onChange={(event) => {
          if (timeoutRef.current !== null) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }
          if (event.currentTarget.value.trim() !== searchTerm) {
            scheduleSearch(event.currentTarget.value);
          }
        }}
        placeholder="Search invoice, customer, account, or meter"
        ref={inputRef}
        type="search"
        defaultValue={searchTerm}
      />
      <button
        aria-label="Clear invoice search"
        className="absolute right-2 grid size-8 place-items-center rounded-full text-[var(--muted)] transition hover:bg-[var(--surface-container-high)]"
        onClick={() => {
          if (timeoutRef.current !== null) {
            clearTimeout(timeoutRef.current);
            timeoutRef.current = null;
          }
          if (inputRef.current) inputRef.current.value = "";
          lastSubmittedSearch.current = "";
          router.replace(
            getSearchHref("", status, sort, direction, groupByCustomer),
            { scroll: false },
          );
        }}
        type="button"
      >
        <MaterialIcon name="close" size={18} />
      </button>
    </div>
  );
}
