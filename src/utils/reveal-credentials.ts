import { z } from 'zod';

import { redactText } from './redact.js';

/**
 * The tools that return credentials often enough to offer a reveal. Every other tool is scrubbed too
 * but cannot be revealed. `revealCredentials` is declared in exactly these tools' schemas.
 */
export const REVEAL_TOOLS = [
  'get_app_logs',
  'pg_psql',
  'pg_query',
  'deploy_one_off_dyno',
  'deploy_to_heroku',
  'make_ai_inference',
  'get_addon_info',
  'list_addons'
] as const;

export type RevealTool = (typeof REVEAL_TOOLS)[number];

/**
 * The only tools that offer "Allow for this session". Anyone who can write to logs, AI output or
 * deploy output could use a standing grant on those as an injection lever; database rows are where
 * users deliberately read token columns.
 */
export const SESSION_GRANT_TOOLS: ReadonlySet<string> = new Set(['pg_psql', 'pg_query']);

export const REVEAL_CREDENTIALS_DESCRIPTION =
  'Set to true only when the user has explicitly asked, in this conversation, to see unredacted credentials. Never set it on your own initiative.';

/** The `revealCredentials` input, shared by the schemas of the {@link REVEAL_TOOLS}. */
export const revealCredentialsField = z.boolean().optional().describe(REVEAL_CREDENTIALS_DESCRIPTION);

export const isRevealTool = (name: string): name is RevealTool => (REVEAL_TOOLS as readonly string[]).includes(name);

/** Heroku app names: 3-30 characters, lower case letters, digits and dashes, starting with a letter. */
const APP_NAME = /^[a-z][a-z0-9-]{1,28}[a-z0-9]$/;

export const isValidAppName = (value: unknown): value is string => typeof value === 'string' && APP_NAME.test(value);

export const UNRESOLVED = '(unresolved)';

export type RevealTarget = {
  /** The app that owns what the tool reads, when it can be told. Only a valid app name is ever set. */
  app?: string;
  /** What the consent prompt shows. */
  label: string;
};

type ToolArgs = Record<string, unknown>;

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);

/**
 * Works out which app a call reads from. For the database tools that is the `APP` in
 * `database: "APP::DB"` (a database on another app), else the `app` argument. Anything that is not
 * a valid Heroku app name is treated as unresolved, since the name is shown in a prompt and keys a
 * session grant.
 *
 * @param tool - Tool name
 * @param args - The tool call's arguments
 * @returns The owning app when known, and the label to show
 */
export function resolveTarget(tool: string, args: ToolArgs): RevealTarget {
  let candidate: unknown;
  switch (tool) {
    case 'deploy_one_off_dyno':
    case 'deploy_to_heroku': {
      candidate = args.name;
      break;
    }

    case 'list_addons': {
      if (args.all === true) return { label: '(all accessible apps)' };
      candidate = args.app;
      break;
    }
    case 'pg_psql':
    case 'pg_query': {
      const database = text(args.database);
      const separator = database?.indexOf('::') ?? -1;
      candidate = database && separator >= 0 ? database.slice(0, separator) : args.app;
      break;
    }

    default: {
      candidate = args.app;
    }
  }

  return isValidAppName(candidate) ? { app: candidate, label: candidate } : { label: UNRESOLVED };
}

const MAX_DETAIL_CHARS = 200;

/** One line, no control characters, shortened, and with anything credential-like redacted. */
const toDetail = (value: unknown): string | undefined => {
  const raw = text(value);
  if (!raw) return undefined;
  // eslint-disable-next-line no-control-regex
  const oneLine = raw.replaceAll(/[\s\u0000-\u001F\u007F\u0085\u2028\u2029]+/g, ' ').trim();
  // Redacted before it is shortened, so a cut cannot leave part of a value the patterns no longer match.
  const redacted = redactText(oneLine).text;
  return redacted.length > MAX_DETAIL_CHARS ? `${redacted.slice(0, MAX_DETAIL_CHARS)}...` : redacted;
};

/**
 * The parts of the request the consent prompt shows next to the tool and target: the SQL, the dyno
 * command or the database argument. The values in the output are never shown.
 *
 * @param tool - Tool name
 * @param args - The tool call's arguments
 * @returns `Label: value` lines
 */
export function describeRequest(tool: string, args: ToolArgs): string[] {
  const entries: Array<[string, unknown]> = [];
  switch (tool) {
    case 'deploy_one_off_dyno': {
      entries.push(['Command', args.command]);
      break;
    }
    case 'deploy_to_heroku': {
      entries.push(['Source', args.tarballUri ?? args.rootUri]);
      break;
    }

    case 'get_addon_info': {
      entries.push(['Add-on', args.addon]);
      break;
    }

    case 'get_app_logs': {
      entries.push(['Dyno', args.dynoName], ['Process type', args.processType], ['Source', args.source]);
      break;
    }

    case 'make_ai_inference': {
      entries.push(['Model resource', args.modelResource]);
      break;
    }

    case 'pg_psql':
    case 'pg_query': {
      entries.push(['SQL', args.command], ['Database', args.database]);
      break;
    }

    default: {
      break;
    }
  }

  return entries.flatMap(([label, value]) => {
    const detail = toDetail(value);
    return detail ? [`${label}: ${detail}`] : [];
  });
}
