import { isIP } from "node:net";

export function parseDarajaCallbackAllowedIps(
  value: string | undefined,
): ReadonlySet<string> | null {
  if (!value) return null;

  const addresses = value.split(",").map((address) => address.trim());
  if (addresses.length === 0 || addresses.some((address) => isIP(address) === 0)) {
    return null;
  }

  return new Set(addresses);
}

export function getDarajaCallbackSourceIp(request: Request): string | null {
  const address = request.headers
    .get("x-forwarded-for")
    ?.split(",", 1)[0]
    ?.trim();

  return address && isIP(address) !== 0 ? address : null;
}
