import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface ResolvedPublicHost {
  host: string;
  address: string;
  family: 4 | 6;
}

export type PublicHostResolver = (
  rawHost: string,
) => Promise<ResolvedPublicHost>;

const IPV4_BLOCKED = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const;

function ipv4ToInt(address: string): number | null {
  if (isIP(address) !== 4) return null;
  const parts = address.split(".").map(Number);
  if (
    parts.length !== 4 ||
    parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)
  ) {
    return null;
  }
  const [a, b, c, d] = parts as [number, number, number, number];
  return (((a << 24) >>> 0) | (b << 16) | (c << 8) | d) >>> 0;
}

function inIpv4Range(
  address: string,
  network: string,
  prefix: number,
): boolean {
  const ip = ipv4ToInt(address);
  const base = ipv4ToInt(network);
  if (ip === null || base === null) return true;
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (ip & mask) === (base & mask);
}

function parseIpv6Hextets(address: string): number[] | null {
  const lower = address.toLowerCase();
  if (lower.includes(".")) {
    return null;
  }
  const halves = lower.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":").filter(Boolean) : [];
  const right = halves[1] ? halves[1].split(":").filter(Boolean) : [];
  if (halves.length === 1 && left.length !== 8) return null;
  const missing = 8 - (left.length + right.length);
  if (missing < 0) return null;
  const groups = [
    ...left,
    ...Array.from({ length: missing }, () => "0"),
    ...right,
  ];
  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(Number.parseInt(g, 16));
  }
  return nums;
}

/**
 * Checks whether an IPv4/IPv6 address is publicly routable (blocks loopback,
 * RFC1918, link-local, CGNAT, documentation, multicast, and non-GUA IPv6).
 * Shared by Next.js server modules and CLI maintenance scripts.
 */
export function isPublicIp(address: string): boolean {
  const version = isIP(address);
  if (version === 4) {
    return !IPV4_BLOCKED.some(([network, prefix]) =>
      inIpv4Range(address, network, prefix),
    );
  }
  if (version === 6) {
    const hextets = parseIpv6Hextets(address);
    if (!hextets) return false;
    const first = hextets[0]!;
    const second = hextets[1]!;
    // Restrict strictly to Global Unicast 2000::/3 (0x2000..0x3fff)
    if (first < 0x2000 || first > 0x3fff) return false;
    if (first === 0x2002) return false;
    if (first === 0x3fff && second <= 0x0fff) return false;
    if (first === 0x2001 && (second <= 0x01ff || second === 0x0db8)) {
      return false;
    }
    return true;
  }
  return false;
}

export function stripHostBrackets(rawHost: string): string {
  return rawHost.trim().replace(/^\[|\]$/g, "").replace(/\.+$/, "");
}

export function isBlockedLocalHostname(rawHost: string): boolean {
  const lower = stripHostBrackets(rawHost).toLowerCase();
  if (!lower) return true;
  return (
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal")
  );
}

/**
 * Synchronous SSRF guard for hostnames/IP literals when saving configs or
 * before opening outbound sockets. Rejects loopback, RFC1918, link-local,
 * non-GUA IPv6, and local/internal hostnames.
 */
export function assertPublicHostSync(
  rawHost: string,
  label = "目标地址",
): string {
  const bare = stripHostBrackets(rawHost);
  if (!bare) {
    throw new Error(`${label}主机名不能为空`);
  }
  if (isBlockedLocalHostname(bare)) {
    throw new Error(`拒绝连接本地或内网域名（${label}）`);
  }
  if (isIP(bare) && !isPublicIp(bare)) {
    throw new Error(`拒绝连接内网或非公网 IP 地址（${label}）`);
  }
  return bare;
}

/**
 * Resolves DNS with `all: true` and ensures every returned IP is publicly
 * routable, returning the first pinned IP + address family so callers can
 * connect directly without DNS rebinding TOCTOU.
 */
export async function assertPublicHostAndResolve(
  rawHost: string,
  options?: {
    label?: string;
    lookupFn?: typeof lookup;
  },
): Promise<ResolvedPublicHost> {
  const label = options?.label ?? "目标地址";
  const bare = assertPublicHostSync(rawHost, label);
  const ipVersion = isIP(bare);
  if (ipVersion === 4 || ipVersion === 6) {
    return { host: bare, address: bare, family: ipVersion };
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    const fn = options?.lookupFn ?? lookup;
    resolved = await fn(bare, { all: true, order: "verbatim" });
  } catch {
    throw new Error(`无法解析${label}域名`);
  }

  if (
    resolved.length === 0 ||
    resolved.some((entry) => !isPublicIp(entry.address))
  ) {
    throw new Error(`${label}解析到非公网 IP 地址，已拒绝连接`);
  }

  const first = resolved[0]!;
  return {
    host: bare,
    address: first.address,
    family: first.family === 6 ? 6 : 4,
  };
}
