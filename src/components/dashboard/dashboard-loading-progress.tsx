"use client";

import { useEffect, useRef } from "react";

export function DashboardLoadingProgress() {
  const indicatorRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const indicator = indicatorRef.current;
    if (!indicator) return;

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      indicator.style.width = "100%";
      indicator.style.transform = "translateX(0)";
      return;
    }

    const animation = indicator.animate(
      [
        { transform: "translateX(320%)" },
        { transform: "translateX(-110%)" },
      ],
      {
        duration: 1100,
        easing: "cubic-bezier(.4, 0, .2, 1)",
        iterations: Infinity,
      },
    );
    return () => animation.cancel();
  }, []);

  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        top: 0,
        right: 0,
        left: 0,
        zIndex: 120,
        height: 6,
        overflow: "hidden",
        backgroundColor: "var(--surface-container)",
      }}
    >
      <span
        ref={indicatorRef}
        style={{
          display: "block",
          width: "34%",
          height: "100%",
          borderRadius: "9999px",
          backgroundColor: "var(--blue)",
          transform: "translateX(320%)",
        }}
      />
    </div>
  );
}
