import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ClientCapabilities } from '@modelcontextprotocol/sdk/types.js';

import type { McpToolResponse } from './mcp-tool-response.js';
// ESLint's object-curly-newline wants one name per line here, and Prettier would join them.
// prettier-ignore
import {
  mapStrings,
  MAX_SCAN_CHARS,
  redactError,
  redactText,
  type RedactionBudget,
  redactValue,
} from './redact.js';
import {
  describeRequest,
  isRevealTool,
  resolveTarget,
  type RevealTarget,
  SESSION_GRANT_TOOLS,
  UNRESOLVED
} from './reveal-credentials.js';

/** The environment variable that turns off tool-output redaction, as a rollback for false positives. */
export const REDACTION_KILL_SWITCH = 'HEROKU_MCP_REDACTION';

/** The environment variable that lets `revealCredentials: true` reveal without asking the user. */
export const ALLOW_REVEAL_VARIABLE = 'HEROKU_MCP_ALLOW_CREDENTIAL_REVEAL';

/** How long a consent prompt waits for an answer. The SDK's default is 60 seconds. */
export const ELICITATION_TIMEOUT_MS = 120_000;

/** How long an "Allow for 20 minutes" grant lasts. */
export const SESSION_GRANT_TTL_MS = 20 * 60_000;

export type RedactionOptions = {
  /** Redact tool output. False only through the kill switch. */
  enabled: boolean;
  /** The operator's standing consent: `revealCredentials: true` reveals with no prompt. */
  allowReveal: boolean;
  /** How long to wait for the user to answer a consent prompt. */
  elicitationTimeoutMs: number;
  /** Where the server's own log lines go. Must never be stdout, which carries the protocol. */
  log: (line: string) => void;
  /** The clock, in milliseconds, for grant expiry. Defaults to `Date.now`. */
  now?: () => number;
};

const writeToStderr = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

/**
 * Reads the redaction settings from the environment, once, at startup. Only the exact value `true`
 * enables the reveal override; any other value leaves the prompt required.
 *
 * @param env - The process environment
 * @param log - Where to write log lines
 * @returns The settings
 */
export function redactionOptionsFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  log: (line: string) => void = writeToStderr
): RedactionOptions {
  return {
    enabled: env[REDACTION_KILL_SWITCH]?.trim().toLowerCase() !== 'off',
    allowReveal: env[ALLOW_REVEAL_VARIABLE] === 'true',
    elicitationTimeoutMs: ELICITATION_TIMEOUT_MS,
    log
  };
}

/**
 * The lines to write to stderr at startup. The override and the kill switch change what a client's
 * user can rely on, so the server says so.
 *
 * @param options - The redaction settings
 * @returns Log lines
 */
export function startupNotices(options: RedactionOptions): string[] {
  if (!options.enabled) {
    return [`[Credential Redaction] OFF (${REDACTION_KILL_SWITCH}=off): tool output is NOT redacted`];
  }

  const lines = ['[Credential Redaction] ON: tool output is scrubbed for credentials (best-effort)'];
  if (options.allowReveal) {
    lines.push(
      `[Credential Redaction] ${ALLOW_REVEAL_VARIABLE}=true: revealCredentials reveals credentials without asking the user`
    );
  }

  return lines;
}

/**
 * Text for the server `instructions`, which clients pass to the model. Most clients never show
 * stderr, so this is how the override reaches the model and, through it, the user.
 *
 * @param options - The redaction settings
 * @returns The instructions, or undefined when there is nothing to add
 */
export function serverInstructions(options: RedactionOptions): string | undefined {
  if (!options.enabled || !options.allowReveal) return undefined;
  return (
    `This server was started with ${ALLOW_REVEAL_VARIABLE}=true. Setting revealCredentials: true on a tool returns ` +
    'credential values unredacted without asking the user. Set it only when the user has explicitly asked, in this ' +
    'conversation, to see unredacted credentials.'
  );
}

const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * The note added after redacted output.
 *
 * @param count - How many values were redacted
 * @param revealable - Whether the tool takes `revealCredentials`, so the model can ask for a reveal
 * @returns The footer text
 */
export const footerFor = (count: number, revealable = false): string =>
  `[${count === 1 ? '1 value that looks like a credential was' : `${count} values that look like credentials were`} redacted.` +
  `${revealable ? " Don't request a reveal unless the user asks for one." : ''}]`;

const NOTE_PREFIX = '[Heroku MCP Server note:';
const note = (message: string): string => `${NOTE_PREFIX} ${message}]`;

/** Marks a line of tool output that imitates the footer or one of our notes, so it reads as output. */
const LOOKALIKE_PREFIX = '[tool output] ';

/**
 * Lines of tool output (log lines, rows, build output) that anyone who can write there could use to
 * pose as this server. The footer and the notes are separate content items, so a line that looks
 * like one is never ours.
 */
const LOOKALIKE_LINE = /^(?=.*(?:values? that looks? like (?:a )?credentials?|\[Heroku MCP Server note))/gim;

const neutralizeLookalikes = (value: string): string => value.replaceAll(LOOKALIKE_LINE, LOOKALIKE_PREFIX);

/**
 * Whether the client can show a form prompt. The SDK rewrites a bare `elicitation: {}` (the spec
 * before URL mode existed) to `{ form: {} }` when it parses `initialize`, so `form` covers both.
 */
const supportsFormElicitation = (capabilities: ClientCapabilities | undefined): boolean =>
  capabilities?.elicitation?.form !== undefined;

type Decision = { reveal: boolean; note: string };

/**
 * Decides, for each call that asks for a reveal, whether the user has agreed to it. The raw output
 * is already in hand when this runs; nothing here executes a command again.
 */
class RevealConsent {
  /**
   * `tool` and owning app, for "Allow for 20 minutes", mapped to when the grant expires. In memory
   * only, so it also ends with the process.
   */
  private readonly sessionGrants = new Map<string, number>();

  public constructor(
    private readonly server: McpServer,
    private readonly options: RedactionOptions
  ) {}

  private static grantKey(tool: string, app: string): string {
    return `${tool}\u0000${app}`;
  }

  private now(): number {
    return (this.options.now ?? Date.now)();
  }

  /** Whether an unexpired grant covers `tool` on `app`. An expired grant is dropped. */
  private hasGrant(tool: string, app: string): boolean {
    const key = RevealConsent.grantKey(tool, app);
    const expiresAt = this.sessionGrants.get(key);
    if (expiresAt === undefined) return false;
    if (this.now() < expiresAt) return true;
    this.sessionGrants.delete(key);
    return false;
  }

  public async decide(
    tool: string,
    args: Record<string, unknown>,
    found: number,
    signal: AbortSignal | undefined
  ): Promise<Decision> {
    const target = resolveTarget(tool, args);
    const values = plural(found, 'credential-like value');

    if (this.options.allowReveal) {
      this.logReveal(tool, args, target, found, 'override');
      return {
        reveal: true,
        note: note(`${values} shown unredacted because the server was started with ${ALLOW_REVEAL_VARIABLE}=true.`)
      };
    }

    const canGrantSession = SESSION_GRANT_TOOLS.has(tool) && target.app !== undefined;
    if (canGrantSession && this.hasGrant(tool, target.app!)) {
      this.logReveal(tool, args, target, found, 'session grant');
      return {
        reveal: true,
        note: note(
          `${values} shown unredacted under an "Allow for 20 minutes" grant the user gave for ${tool} on ${target.app}.`
        )
      };
    }

    if (!supportsFormElicitation(this.server.server.getClientCapabilities())) {
      return {
        reveal: false,
        note: note(
          'credentials stay redacted. Revealing them needs an MCP client that can ask the user to confirm, or the ' +
            `server operator enabling ${ALLOW_REVEAL_VARIABLE}.`
        )
      };
    }

    const answer = await this.ask(tool, args, target, found, canGrantSession, signal);
    if ('choice' in answer) {
      const { choice } = answer;
      if (choice === 'session') {
        this.sessionGrants.set(RevealConsent.grantKey(tool, target.app!), this.now() + SESSION_GRANT_TTL_MS);
      }

      this.logReveal(tool, args, target, found, choice === 'session' ? 'user, session grant' : 'user');
      return {
        reveal: true,
        note: note(
          choice === 'session'
            ? `${values} shown unredacted because the user approved this reveal and allowed ${tool} on ${target.app} for 20 minutes.`
            : `${values} shown unredacted because the user approved this reveal.`
        )
      };
    }

    return { reveal: false, note: note(answer.denied) };
  }

  /**
   * Prompts the user. Resolves to the choice, or to why there is no reveal when the user declined or
   * the prompt could not be answered. Only `accept` with a valid choice reveals.
   */
  private async ask(
    tool: string,
    args: Record<string, unknown>,
    target: RevealTarget,
    found: number,
    canGrantSession: boolean,
    signal: AbortSignal | undefined
  ): Promise<{ choice: 'once' | 'session' } | { denied: string }> {
    const choices = [{ const: 'once', title: 'Show once' }];
    if (canGrantSession) {
      choices.push({ const: 'session', title: 'Allow for 20 minutes' });
    }

    const message = [
      'Show unredacted credentials?',
      '',
      `Tool: ${tool}`,
      `Target: ${target.label}`,
      ...describeRequest(tool, args),
      '',
      `The output has ${plural(found, 'value')} that look like credentials. If you continue, the values go to the AI model and into the conversation transcript.`
    ].join('\n');

    try {
      const response = await this.server.server.elicitInput(
        {
          mode: 'form',
          message,
          requestedSchema: {
            type: 'object',
            properties: {
              choice: {
                type: 'string',
                title: 'Reveal',
                oneOf: choices,
                default: 'once'
              }
            },
            required: ['choice']
          }
        },
        { timeout: this.options.elicitationTimeoutMs, signal }
      );

      if (response.action === 'decline') {
        return { denied: 'the user declined to reveal credentials, so they stay redacted.' };
      }

      if (response.action === 'cancel')
        return { denied: 'the user dismissed the prompt, so credentials stay redacted.' };
      const picked = response.content?.choice;
      if (response.action === 'accept' && choices.some((option) => option.const === picked)) {
        return { choice: picked as 'once' | 'session' };
      }

      return { denied: 'the prompt did not return a valid choice, so credentials stay redacted.' };
    } catch (error) {
      this.options.log(`[Credential Redaction] reveal prompt for ${tool} failed: ${redactError(error)}`);
      return {
        denied: 'the user could not be asked to confirm (the prompt failed or timed out), so credentials stay redacted.'
      };
    }
  }

  /**
   * One line per reveal: the tool, the target, what was run (one line, redacted) and how many values,
   * never the values.
   */
  private logReveal(
    tool: string,
    args: Record<string, unknown>,
    target: RevealTarget,
    found: number,
    via: string
  ): void {
    const request = describeRequest(tool, args);
    this.options.log(
      `[Credential Redaction] revealed ${found} values: tool=${tool} target=${target.app ?? UNRESOLVED} via=${via}` +
        (request.length > 0 ? ` request=${JSON.stringify(request.join(' | '))}` : '')
    );
  }
}

type ToolCallback = (...args: any[]) => unknown;

/** How much of a model-supplied output path a note repeats. */
const MAX_NOTE_PATH_CHARS = 200;

// Whitespace, control and line-separator characters, and brackets, which could end a note early.
// eslint-disable-next-line no-control-regex
const NOTE_PATH_UNSAFE = /[\s\u0000-\u001F\u007F\u0085\u2028\u2029[\]]+/g;

/**
 * Per-tool notes for limits that scrubbing cannot cover, added to a result whatever it contains.
 *
 * @param tool - Tool name
 * @param args - The tool call's arguments
 * @returns Notes to append to the result
 */
function limitNotes(tool: string, args: Record<string, unknown>): string[] {
  if (tool === 'make_ai_inference' && typeof args.output === 'string' && args.output) {
    // The path comes from the model, so it is quoted, kept to one line and shortened before it goes
    // into a note that speaks for the server.
    const oneLine = redactText(args.output.replaceAll(NOTE_PATH_UNSAFE, ' ')).text.trim();
    const path = oneLine.length > MAX_NOTE_PATH_CHARS ? `${oneLine.slice(0, MAX_NOTE_PATH_CHARS)}...` : oneLine;
    return [
      note(
        `the response was written to the --output file ${JSON.stringify(path)} by the Heroku CLI. That file is NOT redacted.`
      )
    ];
  }

  return [];
}

const textItem = (text: string): McpToolResponse['content'][number] => ({ type: 'text', text });

/**
 * Wraps one tool handler. Whatever the handler returns or throws is scrubbed before it leaves the
 * server; only an explicit, consented `revealCredentials: true` on a reveal tool lets the raw result
 * through, and then only for that result.
 *
 * @param server - The server, for prompting the user
 * @param consent - Consent state shared by every tool
 * @param options - Redaction settings
 * @param name - Tool name
 * @param hasInput - Whether the tool takes input, which decides the callback's arguments
 * @param handler - The tool's handler
 * @returns A handler with the same signature
 */
function wrapHandler(
  consent: RevealConsent,
  options: RedactionOptions,
  name: string,
  hasInput: boolean,
  handler: ToolCallback
): ToolCallback {
  return async (...callArgs: any[]): Promise<unknown> => {
    const extra = hasInput ? callArgs[1] : callArgs[0];
    const { revealCredentials, ...args } = (hasInput ? callArgs[0] : {}) as Record<string, unknown>;
    // The handler never sees `revealCredentials`, so it cannot reach a CLI flag.
    const handlerArgs = hasInput ? [args, extra] : [extra];

    if (!options.enabled) return handler(...handlerArgs);

    let result: McpToolResponse;
    try {
      result = (await handler(...handlerArgs)) as McpToolResponse;
    } catch (error) {
      const redacted = redactText(error instanceof Error ? error.message : String(error));
      return {
        isError: true,
        content: [
          textItem(redacted.text),
          // An error is never revealed, so the footer does not mention a reveal.
          ...(redacted.count > 0 ? [textItem(footerFor(redacted.count))] : [])
        ]
      } satisfies McpToolResponse;
    }

    const clean = mapStrings(result, neutralizeLookalikes);
    const extraNotes = limitNotes(name, args).map((line) => textItem(line));

    // One budget and one set of seen strings for the whole result: the deploy tools repeat their
    // output in `content`, `message` and `data`, and a repeated string is counted once.
    const budget: RedactionBudget = { remaining: MAX_SCAN_CHARS, seen: new Map() };
    const { content, ...rest } = clean;
    const scrubbedContent = redactValue(content, budget);
    const scrubbedRest = redactValue(rest, budget);
    const found = scrubbedContent.count + scrubbedRest.count;
    // Always the scrubbed copy, even when nothing matched: output past the scan cap is cut there.
    const redacted = { ...scrubbedRest.value, content: scrubbedContent.value ?? [] };

    if (found === 0) return { ...redacted, content: [...redacted.content, ...extraNotes] };

    // An error is never revealed, whatever the request.
    const revealable = isRevealTool(name) && !result.isError;
    const footer = textItem(footerFor(found, revealable));
    if (revealCredentials === true && revealable) {
      const decision = await consent.decide(name, args, found, (extra as { signal?: AbortSignal } | undefined)?.signal);
      if (decision.reveal) {
        return { ...clean, content: [...(clean.content ?? []), ...extraNotes, textItem(decision.note)] };
      }

      return { ...redacted, content: [...redacted.content, ...extraNotes, footer, textItem(decision.note)] };
    }

    return { ...redacted, content: [...redacted.content, ...extraNotes, footer] };
  };
}

/**
 * Wraps a server so every tool registered through it has its output scrubbed for credentials, which
 * covers handlers that return `data` or extra fields and handlers that throw. Used by
 * `registerTools`, so tool files keep registering against a plain `McpServer`.
 *
 * @param server - The server to wrap
 * @param options - Redaction settings; defaults to the environment
 * @returns A server whose `registerTool` scrubs. Everything else passes through.
 */
export function withCredentialRedaction(
  server: McpServer,
  options: RedactionOptions = redactionOptionsFromEnv()
): McpServer {
  const consent = new RevealConsent(server, options);
  const registerTool = (name: string, config: { inputSchema?: unknown }, handler: ToolCallback): unknown =>
    (server.registerTool as (...a: unknown[]) => unknown).call(
      server,
      name,
      config,
      wrapHandler(consent, options, name, config.inputSchema !== undefined, handler)
    );

  return new Proxy(server, {
    get(target, property) {
      if (property === 'registerTool') return registerTool;
      const value = Reflect.get(target, property, target) as unknown;
      return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(target) : value;
    }
  });
}
