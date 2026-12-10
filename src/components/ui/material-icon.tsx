import type { CSSProperties } from "react";

export type MaterialIconName =
  | "account_circle"
  | "add"
  | "arrow_back"
  | "arrow_forward"
  | "check_circle"
  | "close"
  | "dashboard"
  | "delete"
  | "download"
  | "edit"
  | "expand_more"
  | "filter_list"
  | "group"
  | "info"
  | "location_on"
  | "logout"
  | "manage_accounts"
  | "menu"
  | "monitoring"
  | "more_vert"
  | "payments"
  | "person"
  | "receipt_long"
  | "refresh"
  | "search"
  | "settings"
  | "speed"
  | "tune"
  | "warning"
  | "water_drop";

export function MaterialIcon({
  name,
  size = 20,
  className = "",
}: {
  name: MaterialIconName;
  size?: number;
  className?: string;
}) {
  const image = `url("/icons/material/${name}.svg")`;
  const style: CSSProperties = {
    height: size,
    width: size,
    maskImage: image,
    WebkitMaskImage: image,
  };

  return (
    <span
      aria-hidden="true"
      className={`material-symbol ${className}`}
      style={style}
    />
  );
}
