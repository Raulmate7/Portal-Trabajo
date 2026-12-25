import dns from 'dns/promises';
import net from 'net';
import { isSafePublicUrl } from './urlSafety';

function parseEmbeddedIpv4FromIpv6(lowerIp: string): string | null {
  // Dotted IPv4-mapped / IPv4-compatible / NAT64: ::ffff:a.b.c.d or 64:ff9b::a.b.c.d
  const dotted = lowerIp.match(/(?:^|:)(?:ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/);
  if (dotted && net.isIPv4(dotted[1])) {
    return dotted[1];
  }
  // Hex IPv4-mapped / NAT64 normalized form: ::ffff:7f00:1 or ::ffff:6479:c412 or 64:ff9b::7f00:1
  const hexMapped = lowerIp.match(/^(?:::ffff:|0:0:0:0:0:ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    if (Number.isFinite(hi) && Number.isFinite(lo)) {
      return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    }
  }
  return null;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) {
    return true;
  }
  const [p1, p2] = parts;
  return (
    p1 === 127 ||
    p1 === 10 ||
    p1 === 0 ||
    (p1 === 172 && p2 >= 16 && p2 <= 31) ||
    (p1 === 192 && p2 === 168) ||
    (p1 === 169 && p2 === 254) ||
    (p1 === 100 && p2 >= 64 && p2 <= 127) ||
    (p1 === 198 && (p2 === 18 || p2 === 19)) ||
    p1 >= 224
  );
}

/**
 * SEC-2026-048: Bloquea IPv4 privadas/reservadas/CGNAT y sus equivalentes IPv6 mapeadas, NAT64 o multicast.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  if (!ip) return true;
  const clean = ip.trim().split('%')[0];
  if (net.isIPv4(clean)) {
    return isPrivateOrReservedIpv4(clean);
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    const embeddedV4 = parseEmbeddedIpv4FromIpv6(lower);
    if (embeddedV4) {
      return isPrivateOrReservedIpv4(embeddedV4);
    }
    if (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fe80:') ||
      lower.startsWith('fe9') ||
      lower.startsWith('fea') ||
      lower.startsWith('feb') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('ff') ||
      lower.startsWith('64:ff9b:') ||
      lower.startsWith('64:ff9b:1:') ||
      lower.startsWith('2002:') ||
      lower.startsWith('2001:0:') ||
      lower.startsWith('2001:0000:') ||
      lower.startsWith('2001:db8:') ||
      lower.startsWith('::ffff:') ||
      lower.startsWith('0:0:0:0:0:ffff:')
    ) {
      return true;
    }
    return false;
  }
  return true;
}

const DNS_LOOKUP_TIMEOUT_MS = 3000;

/**
 * SEC-044 + SEC-2026-048 + R3-M09-027: Valida sintaxis SSRF y resuelve DNS con timeout fail-closed (3 s).
 */
export async function isSafePublicUrlWithDns(rawUrl: string | null | undefined): Promise<boolean> {
  if (!isSafePublicUrl(rawUrl)) return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const host = new URL(rawUrl!.trim()).hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(host)) {
      return !isPrivateOrReservedIp(host);
    }
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('DNS_LOOKUP_TIMEOUT')), DNS_LOOKUP_TIMEOUT_MS);
    });
    const records = await Promise.race([dns.lookup(host, { all: true }), timeoutPromise]);
    if (!records || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrReservedIp(rec.address));
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
