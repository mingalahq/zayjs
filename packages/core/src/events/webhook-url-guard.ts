import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { ZayHttpError } from "#http/utils";

const BLOCKED_HOSTNAMES = new Set(["localhost", "metadata.google.internal"]);

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal"];

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".");

  if (parts.length !== 4) {
    return true;
  }

  const octets = parts.map((part) => Number(part));

  if (octets.some((octet) => !Number.isInteger(octet) || octet < 0 || octet > 255)) {
    return true;
  }

  const [a, b] = octets as [number, number, number, number];

  if (a === 0 || a === 10 || a === 127) {
    return true;
  }

  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }

  if (a === 169 && b === 254) {
    return true;
  }

  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }

  if (a === 192 && b === 168) {
    return true;
  }

  if (a >= 224) {
    return true;
  }

  return false;
}

function expandIpv6Groups(ip: string): number[] | null {
  const doubleColonParts = ip.split("::");

  if (doubleColonParts.length > 2) {
    return null;
  }

  const leftRaw = doubleColonParts[0] ? doubleColonParts[0].split(":").filter(Boolean) : [];
  const rightRaw =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":").filter(Boolean)
      : [];

  const missingCount = 8 - (leftRaw.length + rightRaw.length);

  if (doubleColonParts.length === 1 && leftRaw.length !== 8) {
    return null;
  }

  if (doubleColonParts.length === 2 && missingCount < 0) {
    return null;
  }

  const fullParts =
    doubleColonParts.length === 2
      ? [...leftRaw, ...Array<string>(missingCount).fill("0"), ...rightRaw]
      : leftRaw;

  if (fullParts.length !== 8) {
    return null;
  }

  const groups: number[] = [];

  for (const part of fullParts) {
    const value = Number.parseInt(part, 16);

    if (!Number.isInteger(value) || value < 0 || value > 0xffff) {
      return null;
    }

    groups.push(value);
  }

  return groups;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const mappedPrefix = "::ffff:";

  if (ip.startsWith(mappedPrefix)) {
    const tail = ip.slice(mappedPrefix.length);

    if (isIP(tail) === 4) {
      return isPrivateOrReservedIpv4(tail);
    }
  }

  const groups = expandIpv6Groups(ip);

  if (!groups) {
    return true;
  }

  const allZero = groups.every((group) => group === 0);

  if (allZero) {
    return true;
  }

  const isLoopback = groups.slice(0, 7).every((group) => group === 0) && groups[7] === 1;

  if (isLoopback) {
    return true;
  }

  const isIpv4Mapped = groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff;

  if (isIpv4Mapped) {
    const high = groups[6]!;
    const low = groups[7]!;
    const ipv4 = `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;

    return isPrivateOrReservedIpv4(ipv4);
  }

  const firstGroup = groups[0]!;

  // fc00::/7 (unique local)
  if ((firstGroup & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 (link-local)
  if ((firstGroup & 0xffc0) === 0xfe80) {
    return true;
  }

  // ff00::/8 (multicast)
  if ((firstGroup & 0xff00) === 0xff00) {
    return true;
  }

  return false;
}

function normalizeHost(hostname: string): string {
  let normalized = hostname.trim().toLowerCase();

  if (normalized.startsWith("[") && normalized.endsWith("]")) {
    normalized = normalized.slice(1, -1);
  }

  const zoneIndex = normalized.indexOf("%");

  if (zoneIndex !== -1) {
    normalized = normalized.slice(0, zoneIndex);
  }

  return normalized.replace(/\.+$/, "");
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const normalized = normalizeHost(ip);
  const ipVersion = isIP(normalized);

  if (ipVersion === 4) {
    return isPrivateOrReservedIpv4(normalized);
  }

  if (ipVersion === 6) {
    return isPrivateOrReservedIpv6(normalized);
  }

  return false;
}

export function assertSafeWebhookUrl(rawUrl: string): URL {
  let parsed: URL;

  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ZayHttpError(400, "INVALID_WEBHOOK_URL", "Invalid webhook URL");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ZayHttpError(400, "INVALID_WEBHOOK_URL", "Webhook URL must use http or https");
  }

  const hostname = normalizeHost(parsed.hostname);

  if (!hostname) {
    throw new ZayHttpError(400, "INVALID_WEBHOOK_URL", "Webhook URL must include a valid host");
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    BLOCKED_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new ZayHttpError(
      400,
      "INVALID_WEBHOOK_URL",
      "Webhook URL cannot target internal or local hostnames",
    );
  }

  if (isIP(hostname) !== 0 && isPrivateOrReservedIp(hostname)) {
    throw new ZayHttpError(
      400,
      "INVALID_WEBHOOK_URL",
      "Webhook URL cannot target private or reserved IP addresses",
    );
  }

  return parsed;
}

export async function assertSafeWebhookDestination(rawUrl: string): Promise<URL> {
  const parsed = assertSafeWebhookUrl(rawUrl);
  const hostname = normalizeHost(parsed.hostname);

  if (isIP(hostname) !== 0) {
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;

  try {
    records = await lookup(hostname, { all: true });
  } catch {
    throw new ZayHttpError(
      400,
      "INVALID_WEBHOOK_URL",
      "Webhook destination hostname could not be resolved",
    );
  }

  if (records.length === 0) {
    throw new ZayHttpError(
      400,
      "INVALID_WEBHOOK_URL",
      "Webhook destination hostname could not be resolved",
    );
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new ZayHttpError(
        400,
        "INVALID_WEBHOOK_URL",
        "Webhook destination resolves to a private or reserved IP address",
      );
    }
  }

  return parsed;
}
