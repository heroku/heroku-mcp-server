import {
  createNameValueRule,
  CREDENTIAL_PATTERNS,
  isSensitiveName as isSensitiveFieldName,
  Scrubber,
  URL_RULE
} from '@heroku/js-blanket';

/** What a redacted value is replaced with. */
export const REDACTED = '[REDACTED]';

/**
 * The most characters kept per call. The patterns run synchronously on the stdio event loop, so an
 * unbounded `heroku logs` or `env` dump could stall the server. Text past the cap is dropped, never
 * returned unscanned; js-blanket scans a little past the cut, so a credential that crosses it is
 * replaced rather than kept in part.
 */
export const MAX_SCAN_CHARS = 10 * 1024 * 1024;

const truncatedMarker = (omitted: number): string =>
  `\n[Output truncated: ${omitted} more characters were not shown because the output was too large to scan for credentials.]`;

/** An environment variable whose last segment is `URL` or `URI` (`HEROKU_POSTGRESQL_RED_URL`, `REDIS_URI_2`). */
const ENV_URL_NAME = /^[A-Z][A-Z\d_]*_UR[IL](?:_?\d+)?$/;

/**
 * Whether a variable or parameter name looks like it holds a credential: js-blanket's
 * `isSensitiveName`, plus any upper-case environment variable whose last segment is `URL` or `URI`.
 * Add-ons set connection strings and webhooks under names such as `HEROKU_POSTGRESQL_RED_URL` and
 * `SLACK_WEBHOOK_URL`, and over-redacting config vars is cheap here because a user can reveal the
 * value. Other URL names (`web_url`, `git_url`, `callbackUrl`) are kept: a password or token inside
 * any URL is still replaced by URL_RULE and the credential patterns.
 *
 * @param name - A name such as `DATABASE_URL` or `accessToken`
 * @returns Whether a value under this name should be redacted
 */
export const isSensitiveName = (name: string): boolean => isSensitiveFieldName(name) || ENV_URL_NAME.test(name);

/**
 * `name=value`, `name: value` and JSON pairs whose name looks sensitive first, then URL parameters,
 * then credentials by their shape. The name rule replaces a whole value, so a
 * `DATABASE_URL=postgres://u:p@h` line counts once rather than once per pattern that would have
 * matched part of it.
 */
const scrubber = new Scrubber({
  patterns: [createNameValueRule({ isSensitiveName }), URL_RULE, ...CREDENTIAL_PATTERNS],
  replacement: REDACTED
});

export type RedactResult = {
  /** The text with credential-looking values replaced by {@link REDACTED}. */
  text: string;
  /** How many values were replaced. Values that already were {@link REDACTED} are not counted. */
  count: number;
};

/**
 * Replaces the values in `text` that look like credentials.
 *
 * @param text - Text to scan, such as CLI output or an error message
 * @param maxChars - How many characters to keep, at most {@link MAX_SCAN_CHARS}; the rest is dropped.
 * A fraction is rounded down, a negative number keeps nothing, and NaN keeps {@link MAX_SCAN_CHARS}.
 * @returns The redacted text and how many values were redacted
 */
export function redactText(text: string, maxChars: number = MAX_SCAN_CHARS): RedactResult {
  if (typeof text !== 'string' || text.length === 0) return { text, count: 0 };
  const maxLength = Number.isNaN(maxChars)
    ? MAX_SCAN_CHARS
    : Math.floor(Math.min(Math.max(maxChars, 0), MAX_SCAN_CHARS));
  const { text: redacted, count } = scrubber.scrubText(text, { maxLength, truncatedMarker });
  return { text: redacted, count };
}

/**
 * Redacts an error for the server's own logs (stderr), which a client or its user can capture.
 *
 * @param error - A thrown value
 * @returns Its message with credential-looking values replaced
 */
export function redactError(error: unknown): string {
  return redactText(error instanceof Error ? error.message : String(error)).text;
}

/** Nesting deeper than this is dropped, not walked. */
const MAX_DEPTH = 32;

/**
 * Applies `fn` to every string in a JSON-like value: array items and object values, at any depth.
 * Numbers, booleans and null pass through. The input is not modified.
 *
 * @param value - A tool result, or part of one
 * @param fn - Maps a string to its replacement
 * @param depth - Current nesting level
 * @returns A copy of the value with every string mapped
 */
export function mapStrings<T>(value: T, fn: (s: string) => string, depth = 0): T {
  if (typeof value === 'string') return fn(value) as T;
  if (value === null || typeof value !== 'object') return value;
  if (depth >= MAX_DEPTH) return '[Omitted: nested too deeply]' as T;
  if (Array.isArray(value)) return value.map((item) => mapStrings(item, fn, depth + 1)) as T;
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    copy[key] = mapStrings(item, fn, depth + 1);
  }

  return copy as T;
}

/**
 * Strings this short are always scanned in full, even past the budget, so a field such as
 * `type: 'text'` is never cut down to a truncation marker. A longer string seen once the budget is
 * spent is replaced by the marker without being scanned: keeping any of it would mean scanning past
 * the cut too, which js-blanket does for up to 16 KB so a credential that crosses the cut isn't kept
 * in part.
 */
const ALWAYS_SCANNED_CHARS = 256;

/** Scan state shared by the parts of one tool result. */
export type RedactionBudget = {
  /** Characters left to keep; strings past it are cut short. */
  remaining: number;
  /** Strings already scanned. A string seen again is neither scanned nor counted again. */
  seen?: Map<string, RedactResult>;
};

/**
 * Redacts every string in a JSON-like value. A string that appears more than once (the deploy tools
 * repeat their output in `content`, `message` and `data`) is scanned and counted once.
 *
 * @param value - A tool result, or part of one
 * @param budget - Scan state to share across calls for the same result
 * @returns The redacted copy and how many distinct values were redacted
 */
export function redactValue<T>(
  value: T,
  budget?: RedactionBudget
): {
  value: T;
  count: number;
} {
  let count = 0;
  const shared = budget ?? { remaining: MAX_SCAN_CHARS };
  shared.seen ??= new Map();
  const { seen } = shared;
  const redacted = mapStrings(value, (s) => {
    const known = seen.get(s);
    if (known) return known.text;
    const spent = shared.remaining <= 0;
    const scanLimit = Math.max(ALWAYS_SCANNED_CHARS, shared.remaining);
    shared.remaining -= s.length;
    const result =
      spent && s.length > ALWAYS_SCANNED_CHARS
        ? { text: truncatedMarker(s.length), count: 0 }
        : redactText(s, scanLimit);
    seen.set(s, result);
    count += result.count;
    return result.text;
  });
  return { value: redacted, count };
}
