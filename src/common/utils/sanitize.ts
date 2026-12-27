const SENSITIVE_KEY_PATTERN =
  /api[-_]?key|secret|password|token|authorization|credential|cookie|private[-_]?key/i;

/**
 * Recursively strips control characters from strings to keep logs and persisted fields clean.
 */
export function sanitizeString(input: string, maxLength?: number): string {
  // Remove null bytes and unsafe ASCII control chars (keep \n, \r, \t)
  // eslint-disable-next-line no-control-regex
  const cleaned = input.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
  return maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

/**
 * Returns a copy of an object with sensitive keys redacted for safe logging or API output.
 */
export function redactSensitiveObject(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveObject(item, depth + 1));
  }
  if (typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = redactSensitiveObject(val, depth + 1);
      }
    }
    return result;
  }
  return value;
}

/**
 * Validates that a string is a valid 24-hex MongoDB ObjectId.
 */
export function isValidObjectId(value: string): boolean {
  return /^[0-9a-fA-F]{24}$/.test(value);
}

/**
 * Strips any MongoDB operator keys (`$` or `.`) from plain objects to guard against NoSQL injection.
 */
export function stripMongoOperators<T>(input: T): T {
  if (input === null || input === undefined || typeof input !== 'object') {
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => stripMongoOperators(item)) as unknown as T;
  }
  const output: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('.')) continue;
    output[key] = stripMongoOperators(val);
  }
  return output as T;
}
