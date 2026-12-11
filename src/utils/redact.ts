import { CREDENTIAL_PATTERNS } from '@heroku/js-blanket';

/**
 * What a redacted value is replaced with. js-blanket's Cookie patterns match anything in the
 * `[A-Z]{1,32}` form, so a value already replaced by this marker is matched and replaced again by
 * the same marker. That is harmless to the text, but it must not be counted, which `redactText`
 * takes care of.
 */
export const REDACTED = '[REDACTED]';

/**
 * The most characters scanned per call. The patterns run synchronously on the stdio event loop
 * (roughly twenty passes over the text), so an unbounded `heroku logs` or `env` dump could stall the
 * server. Text past the cap is dropped, never returned unscanned.
 */
export const MAX_SCAN_CHARS = 10 * 1024 * 1024;

const truncatedMarker = (omitted: number): string =>
  `\n[Output truncated: ${omitted} more characters were not shown because the output was too large to scan for credentials.]`;

/**
 * Words that make an env-style variable name sensitive. Over-redacting is cheap here because a user
 * can reveal the value, so this is a substring match (`MAX_TOKENS` is redacted too).
 */
const SENSITIVE_NAME = /SECRET|TOKEN|PASS|CREDENTIAL|KEY|_URL$|^URL$/;

/**
 * `NAME=value` and `NAME: value` lines, as printed by `env`, `heroku config` and `.env` files, which
 * js-blanket's patterns do not cover. Anchored to the start of a line, so it costs one pass over the
 * text. The name must be upper case, as env vars are, so a log line such as `max_tokens=5` survives.
 * Whether the name is sensitive is decided in the callback, which keeps the regex simple and bounded.
 */
const ENV_LINE = /^([ \t]{0,32}(?:export[ \t]{1,8})?([A-Z][A-Z0-9_]{0,127})[ \t]{0,64}[=:][ \t]{0,64})([^\r\n]+)/gm;

/**
 * Query and form parameters whose name has a segment from heroku-fetch's `redactUrl` list that
 * js-blanket's patterns leave alone (`access_token=` and the like are covered by those). Matched by
 * whole `_`/`-`/`.`-separated segment, so `?code=` and `?sso_token=` are redacted but `?hotpath=` is
 * not.
 */
const QUERY_PARAM =
  /([?&;](?:[\w.-]{0,32}[_.-])?(?:code|key|auth|sso|assertion|saml|nonce|otp)(?:[_.-][\w.-]{0,32})?=)([^&\s"'<>#]+)/gi;

/** `[REDACTED]`, optionally as the value of a `name=` pair. */
const ONLY_MARKERS = /(?:[\w.-]{1,64}=)?\[REDACTED\]/g;

export type RedactResult = {
  /** The text with credential-looking values replaced by {@link REDACTED}. */
  text: string;
  /** How many values were replaced. Values that already were {@link REDACTED} are not counted. */
  count: number;
};

/**
 * Replaces the values in `text` that look like credentials. The count comes from our own replace
 * callbacks, not from js-blanket, which reports no counts.
 *
 * @param text - Text to scan, such as CLI output or an error message
 * @param maxChars - How many characters to scan; the rest is dropped
 * @returns The redacted text and how many values were redacted
 */
export function redactText(text: string, maxChars: number = MAX_SCAN_CHARS): RedactResult {
  if (typeof text !== 'string' || text.length === 0) return { text, count: 0 };

  let count = 0;
  let omitted = 0;
  let scanned = text;
  if (scanned.length > maxChars) {
    omitted = scanned.length - maxChars;
    scanned = scanned.slice(0, Math.max(0, maxChars));
  }

  const replace = (matched: string): string => {
    // A match made only of markers (`sid=[REDACTED]`) is output we already scrubbed. Leave it and don't count it.
    if (matched === REDACTED || matched.replaceAll(ONLY_MARKERS, '').replaceAll(/[\s;,]+/g, '') === '') return matched;
    count++;
    return REDACTED;
  };

  // The env-line pattern goes first: it replaces a whole value, so a `DATABASE_URL=postgres://u:p@h`
  // line counts once rather than once per pattern that would have matched part of it.
  scanned = scanned.replace(ENV_LINE, (line: string, prefix: string, name: string, value: string) =>
    SENSITIVE_NAME.test(name) ? prefix + replace(value) : line
  );
  for (const pattern of CREDENTIAL_PATTERNS) {
    scanned = scanned.replace(pattern, replace);
  }

  scanned = scanned.replace(QUERY_PARAM, (_match: string, prefix: string, value: string) => prefix + replace(value));

  return { text: omitted > 0 ? scanned + truncatedMarker(omitted) : scanned, count };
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
 * Redacts every string in a JSON-like value.
 *
 * @param value - A tool result, or part of one
 * @param budget - Characters left to scan across the whole value; strings past it are dropped
 * @returns The redacted copy and how many values were redacted
 */
export function redactValue<T>(
  value: T,
  budget?: { remaining: number }
): {
  value: T;
  count: number;
} {
  let count = 0;
  const shared = budget ?? { remaining: MAX_SCAN_CHARS };
  const redacted = mapStrings(value, (s) => {
    const scanLimit = Math.max(0, shared.remaining);
    shared.remaining -= s.length;
    const result = redactText(s, scanLimit);
    count += result.count;
    return result.text;
  });
  return { value: redacted, count };
}
