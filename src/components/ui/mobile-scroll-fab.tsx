"use client";

import { useEffect, useState, type ReactNode } from "react";

export function MobileScrollFab({
  children,
  label,
  breakpoint = "sm",
}: {
  children: ReactNode;
  label: string;
  breakpoint?: "sm" | "md" | "lg";
}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    let previousY = window.scrollY;
    let frame = 0;

    const updateVisibility = () => {
      frame = 0;
      const currentY = Math.max(0, window.scrollY);
      const difference = currentY - previousY;

      if (currentY < 24) {
        setVisible(true);
      } else if (difference > 12) {
        setVisible(false);
      } else if (difference < -12) {
        setVisible(true);
      }

      previousY = currentY;
    };

    const handleScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateVisibility);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", handleScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const breakpointClass = {
    sm: "sm:hidden",
    md: "md:hidden",
    lg: "lg:hidden",
  }[breakpoint];

  return (
    <div
      aria-label={label}
      className={`fixed right-4 z-40 ${breakpointClass} ${
        visible
          ? "translate-y-0 opacity-100"
          : "pointer-events-none translate-y-24 scale-95 opacity-0"
      }`}
      style={{
        bottom: "calc(5.25rem + env(safe-area-inset-bottom))",
        transition:
          "transform 260ms cubic-bezier(.22,1,.36,1), opacity 180ms ease",
      }}
    >
      {children}
    </div>
  );
}
