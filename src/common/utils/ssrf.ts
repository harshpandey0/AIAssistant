import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { BadRequestError, ForbiddenError } from '../errors/AppError.js';

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return (
    ((parts[0] ?? 0) << 24) |
    ((parts[1] ?? 0) << 16) |
    ((parts[2] ?? 0) << 8) |
    (parts[3] ?? 0)
  ) >>> 0;
}

function isPrivateIPv4(ip: string): boolean {
  const num = ipv4ToInt(ip);
  const ranges: Array<[number, number]> = [
    [ipv4ToInt('0.0.0.0'), ipv4ToInt('0.255.255.255')], // Current network
    [ipv4ToInt('10.0.0.0'), ipv4ToInt('10.255.255.255')], // RFC1918
    [ipv4ToInt('100.64.0.0'), ipv4ToInt('100.127.255.255')], // Carrier-grade NAT
    [ipv4ToInt('127.0.0.0'), ipv4ToInt('127.255.255.255')], // Loopback
    [ipv4ToInt('169.254.0.0'), ipv4ToInt('169.254.255.255')], // Link-local & cloud metadata
    [ipv4ToInt('172.16.0.0'), ipv4ToInt('172.31.255.255')], // RFC1918
    [ipv4ToInt('192.168.0.0'), ipv4ToInt('192.168.255.255')], // RFC1918
    [ipv4ToInt('224.0.0.0'), ipv4ToInt('239.255.255.255')], // Multicast
    [ipv4ToInt('240.0.0.0'), ipv4ToInt('255.255.255.255')], // Reserved
  ];
  return ranges.some(([start, end]) => num >= start && num <= end);
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  // IPv4-mapped IPv6 address (e.g., ::ffff:127.0.0.1)
  if (normalized.startsWith('::ffff:')) {
    const ipv4Part = normalized.slice(7);
    if (net.isIPv4(ipv4Part)) {
      return isPrivateIPv4(ipv4Part);
    }
  }
  // Unique local fc00::/7 or link-local fe80::/10
  return (
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    normalized.startsWith('fe80') ||
    normalized.startsWith('ff')
  );
}

export function isPrivateIpAddress(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata',
  'kubernetes.default',
  'kubernetes.default.svc',
]);

/**
 * Validates a remote HTTP/HTTPS URL to mitigate SSRF attacks.
 * Rejects non-HTTP(S) schemes, credentials in URL, and private/loopback/metadata targets
 * unless `allowPrivateUrls` is explicitly true.
 */
export async function validateRemoteUrl(
  rawUrl: string,
  options: { allowPrivateUrls?: boolean; resolveDns?: boolean } = {},
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BadRequestError(`Invalid URL: ${rawUrl}`, 'INVALID_URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new ForbiddenError(
      `Unsupported URL protocol "${parsed.protocol}". Only http and https are allowed.`,
      'SSRF_BLOCKED',
    );
  }

  if (parsed.username || parsed.password) {
    throw new ForbiddenError('Credentials in URL are not allowed', 'SSRF_BLOCKED');
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');

  if (!options.allowPrivateUrls) {
    if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
      throw new ForbiddenError(
        `Access to internal hostname "${hostname}" is blocked`,
        'SSRF_BLOCKED',
      );
    }

    if (net.isIP(hostname) && isPrivateIpAddress(hostname)) {
      throw new ForbiddenError(
        `Access to private/reserved IP address "${hostname}" is blocked`,
        'SSRF_BLOCKED',
      );
    }

    if (options.resolveDns !== false && !net.isIP(hostname)) {
      try {
        const records = await dns.lookup(hostname, { all: true });
        for (const record of records) {
          if (isPrivateIpAddress(record.address)) {
            throw new ForbiddenError(
              `Hostname "${hostname}" resolves to a private/reserved IP address`,
              'SSRF_BLOCKED',
            );
          }
        }
      } catch (err) {
        if (err instanceof ForbiddenError) throw err;
        throw new BadRequestError(
          `Unable to resolve hostname "${hostname}"`,
          'DNS_RESOLUTION_FAILED',
        );
      }
    }
  }

  return parsed;
}

const DANGEROUS_ARGS_PATTERN = /[;&|`$<>]/;
const DANGEROUS_EVAL_FLAGS = new Set(['-e', '--eval', '-p', '--print', '-c']);

/**
 * Validates an MCP stdio command and arguments against an allowlist and dangerous patterns.
 */
export function validateStdioCommand(
  command: string,
  args: string[] = [],
  allowedCommands: string[] = [],
): { command: string; args: string[] } {
  const trimmed = command.trim();
  if (!trimmed) {
    throw new BadRequestError('MCP stdio command cannot be empty', 'INVALID_STDIO_COMMAND');
  }

  // Reject path traversal or shell metacharacters in executable name
  if (trimmed.includes('..') || DANGEROUS_ARGS_PATTERN.test(trimmed)) {
    throw new ForbiddenError('MCP stdio command contains forbidden characters', 'STDIO_COMMAND_BLOCKED');
  }

  const baseName = path.basename(trimmed);
  if (allowedCommands.length > 0 && !allowedCommands.includes(baseName)) {
    throw new ForbiddenError(
      `MCP stdio command "${baseName}" is not in the allowed command list`,
      'STDIO_COMMAND_BLOCKED',
      { allowedCommands },
    );
  }

  // Reject inline code-execution flags such as `node -e "..."` or `python -c "..."`
  for (const arg of args) {
    if (DANGEROUS_EVAL_FLAGS.has(arg)) {
      throw new ForbiddenError(
        `MCP stdio argument "${arg}" is blocked for security reasons`,
        'STDIO_COMMAND_BLOCKED',
      );
    }
  }

  return { command: trimmed, args };
}
