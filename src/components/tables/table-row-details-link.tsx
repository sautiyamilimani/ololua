import Link from "next/link";
import { MaterialIcon } from "@/components/ui/material-icon";

export function TableRowDetailsLink({
  href,
  label,
}: {
  href: string;
  label: string;
}) {
  return (
    <Link
      aria-label={label}
      className="native-press inline-flex size-10 items-center justify-center rounded-full bg-[var(--surface-container)] text-[var(--ink)] transition hover:bg-[var(--surface-container-high)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--blue)]"
      href={href}
      title={label}
    >
      <MaterialIcon name="info" size={20} />
    </Link>
  );
}
