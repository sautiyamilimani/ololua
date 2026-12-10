import type { ReactNode } from "react";
import { MaterialIcon } from "@/components/ui/material-icon";

export function OptionalNoteDisclosure({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <details className="group">
      <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-full px-3 text-sm font-semibold text-[var(--blue)] transition hover:bg-[var(--surface-container)] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--blue)]/20 [&::-webkit-details-marker]:hidden">
        <MaterialIcon
          className="transition-transform group-open:rotate-45"
          name="add"
          size={18}
        />
        <span className="group-open:hidden">Add note</span>
        <span className="hidden group-open:inline">Hide note</span>
      </summary>
      <div className="mt-2">{children}</div>
    </details>
  );
}
