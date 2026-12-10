"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { MaterialIcon } from "@/components/ui/material-icon";
import { MobileScrollFab } from "@/components/ui/mobile-scroll-fab";

export function ResponsiveCreatePanel({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [smallScreen, setSmallScreen] = useState(false);
  const panelId = useId();
  const titleId = useId();
  const contentId = useId();
  const panelRef = useRef<HTMLElement>(null);
  const actionLabel = title.startsWith("Create ")
    ? `Add ${title.slice("Create ".length)}`
    : title;

  useEffect(() => {
    const mediaQuery = window.matchMedia("(max-width: 1023px)");
    const updateViewport = () => setSmallScreen(mediaQuery.matches);
    updateViewport();
    mediaQuery.addEventListener("change", updateViewport);
    return () => mediaQuery.removeEventListener("change", updateViewport);
  }, []);

  useEffect(() => {
    if (!open || !smallScreen) return;

    const panel = panelRef.current;
    if (!panel) return;

    const previousFocus = document.activeElement;
    const focusableElements = () =>
      Array.from(
        panel.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
    focusableElements()[0]?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }

      if (event.key !== "Tab") return;
      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) {
        event.preventDefault();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [open, smallScreen]);

  return (
    <>
      <MobileScrollFab breakpoint="lg" label={actionLabel}>
        <button
          aria-controls={panelId}
          aria-expanded={open}
          aria-label={actionLabel}
          className="native-press flex min-h-14 items-center gap-2 rounded-full bg-[var(--blue)] px-5 text-sm font-bold text-white shadow-[var(--shadow-fab)]"
          onClick={() => setOpen(true)}
          type="button"
        >
          <MaterialIcon name="add" size={22} />
          <span>{actionLabel}</span>
        </button>
      </MobileScrollFab>

      {open && (
        <button
          aria-label={`Close ${title.toLowerCase()} form`}
          className="fixed inset-0 z-50 bg-[var(--deep)]/40 backdrop-blur-sm lg:hidden"
          onClick={() => setOpen(false)}
          type="button"
        />
      )}

      <section
        aria-labelledby={titleId}
        aria-modal={open && smallScreen ? true : undefined}
        className={
          open
            ? "fixed inset-x-0 bottom-0 z-[60] max-h-[90dvh] overflow-y-auto rounded-t-[24px] bg-[var(--surface-container-low)] p-5 pb-[calc(2rem+env(safe-area-inset-bottom))] shadow-[0_-16px_48px_-28px_rgba(16,35,46,.42)] lg:relative lg:inset-auto lg:z-auto lg:max-h-none lg:overflow-visible lg:rounded-[18px] lg:p-5 lg:shadow-[var(--shadow-soft)]"
            : "hidden rounded-[18px] bg-[var(--surface-container-low)] p-5 shadow-[var(--shadow-soft)] lg:block"
        }
        id={panelId}
        ref={panelRef}
        role={open && smallScreen ? "dialog" : "region"}
      >
        {open && smallScreen && (
          <span
            aria-hidden="true"
            className="mx-auto mb-4 block h-1.5 w-10 rounded-full bg-[var(--surface-container-high)]"
          />
        )}
        <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2
              className="text-lg font-bold tracking-[-0.02em] text-[var(--ink)]"
              id={titleId}
            >
              {title}
            </h2>
            {open && (
              <p className="mt-1 max-w-2xl text-sm leading-6 text-[var(--muted)]">
                {description}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              aria-controls={contentId}
              aria-expanded={open}
              className="native-press hidden min-h-10 items-center gap-2 rounded-full bg-[#c5e7ff] px-4 text-sm font-bold text-[#001e2c] transition hover:brightness-95 lg:inline-flex"
              onClick={() => setOpen((current) => !current)}
              type="button"
            >
              <MaterialIcon name={open ? "close" : "add"} size={18} />
              {open ? "Close" : actionLabel}
            </button>
            <button
              aria-label={`Close ${title.toLowerCase()} form`}
              className="native-press flex size-10 shrink-0 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)] lg:hidden"
              onClick={() => setOpen(false)}
              type="button"
            >
              <MaterialIcon name="close" size={20} />
            </button>
          </div>
        </div>
        <div className={open ? "lg:pt-2" : "hidden"} id={contentId}>
          {children}
        </div>
      </section>
    </>
  );
}
