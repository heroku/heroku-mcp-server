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

/** Name segments that make a name sensitive wherever they appear: `SECRET_KEY_BASE`, `DB_PASSWORD_OLD`. */
const SENSITIVE_SEGMENTS = new Set([
  'APIKEY',
  'CREDENTIAL',
  'CREDENTIALS',
  'KEY',
  'KEYS',
  'PASSPHRASE',
  'PASSWD',
  'PASSWORD',
  'SECRET',
  'SECRETS',
  'TOKEN'
]);

/**
 * Segments that make a name sensitive only as its last segment: `DB_PASS` and `SENTRY_DSN` are
 * redacted, `PASS_THROUGH` and `SESSION_TIMEOUT` are not.
 */
const SENSITIVE_LAST_SEGMENTS = new Set([
  'AUTH',
  'COOKIE',
  'DSN',
  'PASS',
  'PW',
  'PWD',
  'SALT',
  'SESSION',
  'URI',
  'URL'
]);

/**
 * Segments that, right after a sensitive one, name something about the secret rather than the secret
 * itself: `KEY_COUNT`, `TOKEN_TTL`, `AWS_ACCESS_KEY_ID`.
 */
const QUALIFIER_SEGMENTS = new Set([
  'COUNT',
  'DIR',
  'DISABLED',
  'ENABLED',
  'EXPIRES',
  'EXPIRY',
  'FILE',
  'FORMAT',
  'HEADER',
  'ID',
  'IDS',
  'LEN',
  'LENGTH',
  'LIMIT',
  'NAME',
  'PATH',
  'PREFIX',
  'SIZE',
  'TIMEOUT',
  'TTL',
  'TYPE',
  'VERSION'
]);

/**
 * Whether a variable or parameter name looks like it holds a credential. Names are split into
 * segments (`_`, `.`, `-` and camelCase boundaries, including the end of an acronym as in `AWSKey`),
 * so `MAX_TOKENS`, `PASSENGERS` and `KEYSPACE` survive while `apiKey`, `x-api-key` and
 * `client_secret` are redacted. Trailing digits are dropped from each segment, so `TOKEN2` and
 * `DATABASE_URL_2` count as `TOKEN` and `DATABASE_URL`. Over-redacting is cheap here because a user
 * can reveal the value, so ties go to redacting (`DEFAULT_URL` is redacted).
 *
 * @param name - A name such as `DATABASE_URL` or `accessToken`
 * @returns Whether a value under this name should be redacted
 */
export function isSensitiveName(name: string): boolean {
  const segments = name
    .replaceAll(/([A-Z]+)([A-Z][a-z])/g, '$1_$2')
    .replaceAll(/([a-z\d])([A-Z])/g, '$1_$2')
    .toUpperCase()
    .split(/[_.-]+/)
    .map((segment) => segment.replace(/\d+$/, ''))
    .filter(Boolean);
  const last = segments.length - 1;
  return segments.some((segment, index) => {
    if (index === last && SENSITIVE_LAST_SEGMENTS.has(segment)) {
      // A bare `PWD` is the shell's working directory.
      return !(segments.length === 1 && (segment === 'PWD' || segment === 'PW'));
    }

    if (!SENSITIVE_SEGMENTS.has(segment)) return false;
    if (index < last && QUALIFIER_SEGMENTS.has(segments[index + 1])) return false;
    // A public key is not a secret.
    return !(segment.startsWith('KEY') && segments[index - 1] === 'PUBLIC');
  });
}

/**
 * The start of a PEM private key. A value that starts with one is left to js-blanket's PEM pattern,
 * which redacts the body and END line across newlines; a line-based pattern would redact only the
 * BEGIN line and let the body through.
 */
const PEM_HEADER = /["']?-----BEGIN (?:[A-Z\d]+ ){0,4}PRIVATE KEY(?: BLOCK)?-----/y;

const startsWithPrivateKey = (text: string, at: number): boolean => {
  PEM_HEADER.lastIndex = at;
  return PEM_HEADER.test(text);
};

/**
 * `NAME=value` and `NAME: value` lines, as printed by `env`, `heroku config` and `.env` files, which
 * js-blanket's patterns do not cover. Anchored to the start of a line, so it costs one pass over the
 * text. The name must be upper case, as env vars are, so a log line such as `max_tokens=5` survives.
 * Whether the name is sensitive is decided in the callback, which keeps the regex simple and bounded.
 */
const ENV_LINE = /^([ \t]{0,32}(?:export[ \t]{1,8})?([A-Z][A-Z0-9_]{0,127})[ \t]{0,64}[=:][ \t]{0,64})([^\r\n]+)/gm;

/**
 * `name: value` lines in any case, at the start of a line or after a log prefix that ends in `]:`:
 * YAML and prose (`password: ...`, `apiKey: ...`) and prefixed log lines
 * (`app[web.1]: DB_PASSWORD: ...`). `ENV_LINE` covers the upper-case and `=` forms at the start of a
 * line, and `INLINE_PAIR` covers `=` anywhere. The prefix is bounded, so the scan stays linear.
 */
const COLON_LINE =
  /^([ \t]{0,32}(?:[^\r\n]{0,256}?\]:[ \t]{1,8})?([A-Za-z][\w.-]{0,63})[ \t]{0,8}:[ \t]{0,64})([^\r\n]+)/gm;

/**
 * The `name=` of a `name=value` pair anywhere in a line, in any case: logfmt (`password=...`),
 * prefixed log lines (`app[web.1]: SECRET_KEY=...`), CLI flags (`--token=...`) and query strings.
 * The lookbehind starts a name only at a word boundary, which keeps the scan linear. The value is
 * found by {@link inlineValue}, and only for names that look sensitive.
 */
const INLINE_PAIR = /(?<![\w.-])-{0,2}([A-Za-z][\w.-]{0,63})[ \t]{0,8}=[ \t]{0,8}/g;

/**
 * Value forms, matched at the value's start. A quoted value runs to its closing quote or, when there
 * is none (a truncated log line), to the end of the line. An unquoted value runs to whitespace or a
 * quote, so `Xy7;Qz9&mK` is taken whole; in a query string it also stops at `&`, which separates
 * parameters there. None has a length cap: each consumes what it scans, so the scan stays linear.
 */
const DOUBLE_QUOTED_VALUE = /"([^"\r\n]*)"?/y;
const SINGLE_QUOTED_VALUE = /'([^'\r\n]*)'?/y;
const BARE_VALUE = /([^\s"']+)/y;
const QUERY_VALUE = /([^\s"'&]+)/y;

/**
 * Finds the value of a `name=value` pair.
 *
 * @param text - The text being scanned
 * @param start - Where the value starts, right after `name=`
 * @param inQuery - Whether the pair follows `?` or `&`
 * @returns Where the value starts and ends, and where the pair ends (past a closing quote), or
 *          undefined when the value is empty
 */
function inlineValue(
  text: string,
  start: number,
  inQuery: boolean
): { end: number; valueEnd: number; valueStart: number } | undefined {
  const quoted = text[start] === '"' || text[start] === "'";
  let pattern = inQuery ? QUERY_VALUE : BARE_VALUE;
  if (quoted) pattern = text[start] === '"' ? DOUBLE_QUOTED_VALUE : SINGLE_QUOTED_VALUE;
  pattern.lastIndex = start;
  const match = pattern.exec(text);
  if (!match?.[1]) return undefined;
  const valueStart = quoted ? start + 1 : start;
  return { end: pattern.lastIndex, valueEnd: valueStart + match[1].length, valueStart };
}

/**
 * Replaces the values of the `name=value` pairs in `text` whose name looks sensitive. Pairs with
 * other names are left as they are, and the scan resumes right after their `=`, so a sensitive pair
 * that follows in the same run (`?state=1&client_secret=...`) is still found.
 *
 * @param text - The text to scan
 * @param replace - Maps a value to its replacement
 * @returns The text with sensitive values replaced
 */
function replaceInlinePairs(text: string, replace: (value: string) => string): string {
  let out = '';
  let copied = 0;
  INLINE_PAIR.lastIndex = 0;
  for (let match = INLINE_PAIR.exec(text); match !== null; match = INLINE_PAIR.exec(text)) {
    const start = INLINE_PAIR.lastIndex;
    if (!isSensitiveName(match[1]) || startsWithPrivateKey(text, start)) continue;
    const previous = text[match.index - 1];
    const value = inlineValue(text, start, previous === '?' || previous === '&');
    if (!value) continue;
    out +=
      text.slice(copied, value.valueStart) +
      replace(text.slice(value.valueStart, value.valueEnd)) +
      text.slice(value.valueEnd, value.end);
    copied = value.end;
    INLINE_PAIR.lastIndex = value.end;
  }

  return copied === 0 ? text : out + text.slice(copied);
}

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

  // The name-based patterns go first: they replace a whole value, so a `DATABASE_URL=postgres://u:p@h`
  // line counts once rather than once per pattern that would have matched part of it.
  scanned = scanned.replace(
    ENV_LINE,
    (line: string, prefix: string, name: string, value: string, offset: number, whole: string) =>
      isSensitiveName(name) && !startsWithPrivateKey(whole, offset + prefix.length) ? prefix + replace(value) : line
  );
  scanned = scanned.replace(
    COLON_LINE,
    (line: string, prefix: string, name: string, value: string, offset: number, whole: string) =>
      isSensitiveName(name) && !startsWithPrivateKey(whole, offset + prefix.length) ? prefix + replace(value) : line
  );
  scanned = replaceInlinePairs(scanned, replace);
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
 * Strings this short are always scanned in full, even past the budget, so a field such as
 * `type: 'text'` is never cut down to a truncation marker.
 */
const ALWAYS_SCANNED_CHARS = 256;

/** Scan state shared by the parts of one tool result. */
export type RedactionBudget = {
  /** Characters left to scan; strings past it are cut short. */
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
    const scanLimit = Math.max(ALWAYS_SCANNED_CHARS, shared.remaining);
    shared.remaining -= s.length;
    const result = redactText(s, scanLimit);
    seen.set(s, result);
    count += result.count;
    return result.text;
  });
  return { value: redacted, count };
}
