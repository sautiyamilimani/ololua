import { DashboardLoadingProgress } from "@/components/dashboard/dashboard-loading-progress";

export default function DashboardLoading() {
  return (
    <div aria-label="Loading page" className="space-y-6" role="status">
      <DashboardLoadingProgress />
      <span className="sr-only">Loading page</span>
      <div aria-hidden="true" className="animate-pulse space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div className="h-8 w-40 rounded-lg bg-[var(--surface-container-high)] sm:w-56" />
          <div className="h-10 w-24 rounded-full bg-[var(--surface-container)]" />
        </div>

        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          {[0, 1, 2, 3].map((item) => (
            <div
              className="space-y-3 rounded-2xl bg-[var(--surface-container-low)] p-4"
              key={item}
            >
              <div className="h-3 w-24 rounded bg-[var(--surface-container-high)]" />
              <div className="h-7 w-32 max-w-full rounded bg-[var(--surface-container)]" />
            </div>
          ))}
        </div>

        <div className="h-12 rounded-xl bg-[var(--surface-container)]" />

        <div className="space-y-3 rounded-2xl bg-[var(--surface-container-low)] p-4">
          <div className="flex items-center justify-between gap-4 border-b border-[var(--line)] pb-4">
            <div className="h-5 w-40 rounded bg-[var(--surface-container-high)]" />
            <div className="h-9 w-24 rounded-lg bg-[var(--surface-container)]" />
          </div>
          {[0, 1, 2, 3].map((item) => (
            <div
              className="flex min-h-14 items-center gap-3 border-b border-[var(--line)]/70 py-3 last:border-0"
              key={item}
            >
              <div className="size-9 shrink-0 rounded-full bg-[var(--surface-container)]" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-2/5 rounded bg-[var(--surface-container-high)]" />
                <div className="h-3 w-3/5 rounded bg-[var(--surface-container)]" />
              </div>
              <div className="hidden h-8 w-20 rounded-full bg-[var(--surface-container)] sm:block" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
