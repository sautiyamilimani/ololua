"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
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
};

function getSearchHref(
  value: string,
  status: InvoiceDisplayStatus | undefined,
  sort: InvoiceRegisterSortKey | undefined,
  direction: InvoiceRegisterSortDirection,
): string {
  const params = new URLSearchParams();
  const searchTerm = value.trim();

  if (searchTerm) params.set("q", searchTerm);
  if (status) params.set("status", status);
  if (sort) {
    params.set("sort", sort);
    params.set("direction", direction);
  }

  const query = params.toString();
  return query ? `/dashboard/invoices?${query}` : "/dashboard/invoices";
}

export function InvoiceRegisterSearch({
  maxLength,
  searchTerm,
  status,
  sort,
  direction,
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
      router.replace(getSearchHref(value, status, sort, direction), {
        scroll: false,
      });
    }, 300);
  }, [direction, router, sort, status]);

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
    <div className="flex min-w-0 items-center" role="search">
      <label className="sr-only" htmlFor="invoice-search">
        Search invoices by invoice number, customer, account, or meter
      </label>
      <input
        autoComplete="off"
        className="min-h-11 min-w-0 w-full rounded-lg border border-slate-300 px-4 py-2.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-teal-700 focus:outline-none focus:ring-2 focus:ring-teal-700/20 sm:text-sm"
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
    </div>
  );
}
