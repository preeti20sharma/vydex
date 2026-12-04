/** Parsing, checks and a countdown for the Security page. */
import { useEffect, useState } from 'react';

/** "a.com, b.com\nc.com" -> ["a.com", "b.com", "c.com"] (no blanks, no repeats). */
export function splitLines(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

const HOST = /^(\*\.)?([a-z0-9-]+\.)*[a-z0-9-]+(:\d{1,5})?$/i;

/** The first entry that is not a domain like example.com or *.example.com, if any. */
export function badDomain(domains: string[]): string | null {
  for (const d of domains) {
    const host = d.includes('://') ? d.split('://')[1]!.split('/')[0]! : d.split('/')[0]!;
    if (!HOST.test(host)) return d;
  }
  return null;
}

const IPV4 = /^(\d{1,3})(\.\d{1,3}){3}(\/\d{1,2})?$/;
const IPV6 = /^[0-9a-f:]+(\/\d{1,3})?$/i;

/** The first entry that is not an IP address or CIDR range, if any (the server checks fully). */
export function badIp(ips: string[]): string | null {
  for (const ip of ips) {
    if (IPV4.test(ip)) {
      const octets = ip.split('/')[0]!.split('.').map(Number);
      if (octets.every((o) => o <= 255)) continue;
      return ip;
    }
    if (ip.includes(':') && IPV6.test(ip)) continue;
    return ip;
  }
  return null;
}

/** Milliseconds left until `iso`, ticking every `everyMs`. */
export function useTimeLeft(iso: string | null | undefined, everyMs = 30_000): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [iso, everyMs]);
  if (!iso) return null;
  return Math.max(0, new Date(iso).getTime() - now);
}

/** 83_640_000 -> "23 h 14 min"; under a minute -> "less than a minute". */
export function formatTimeLeft(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return 'less than a minute';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

/** Whole days until `iso` (negative when past). */
export function daysUntil(iso: string, now = Date.now()): number {
  return Math.floor((new Date(iso).getTime() - now) / 86_400_000);
}
