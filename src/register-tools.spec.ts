/**
 * Clients decide how to approve a tool call from its MCP annotations, so these tests lock down
 * what `tools/list` advertises for every registered tool. They mirror `@heroku/mcp-core`'s
 * `tool-annotations.test.ts` and mcp-portal's `wireContract.test.ts`, and read the hints off the
 * wire rather than the table, so a tool registered without `toolMetadata` fails here.
 */
import { expect } from 'chai';
import sinon from 'sinon';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';

import { HerokuREPL } from './repl/heroku-cli-repl.js';
import { registerTools } from './register-tools.js';
import { REVEAL_CREDENTIALS_DESCRIPTION, REVEAL_TOOLS } from './utils/reveal-credentials.js';
import { CONFIRMATION_COPY, TOOL_ANNOTATIONS, type ToolName } from './utils/tool-annotations.js';

const AI_TOOLS = ['list_ai_available_models', 'provision_ai_model', 'make_ai_inference'];

// Can delete a resource or data, interrupt or overwrite one, run arbitrary code or SQL, or incur charges.
const DESTRUCTIVE_TOOLS = [
  'rename_app',
  'maintenance_on',
  'maintenance_off',
  'create_addon',
  'pg_psql',
  'pg_outliers_reset',
  'pg_kill',
  'pg_upgrade',
  'ps_scale',
  'ps_restart',
  'pipelines_promote',
  'deploy_to_heroku',
  'deploy_one_off_dyno',
  'provision_ai_model',
  'make_ai_inference'
];

// Mutating but not destructive.
const ADDITIVE_TOOLS = ['create_app', 'pipelines_create'];

const listTools = async (includeAiTools: boolean): Promise<Tool[]> => {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerTools(server, sinon.createStubInstance(HerokuREPL), { includeAiTools });
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    return (await client.listTools()).tools;
  } finally {
    await client.close();
    await server.close();
  }
};

describe('registered tools', () => {
  let tools: Tool[];

  before(async () => {
    tools = await listTools(true);
  });

  afterEach(() => {
    sinon.restore();
  });

  it('registers one tool per annotation entry', () => {
    expect(tools.map(({ name }) => name)).to.have.members(Object.keys(TOOL_ANNOTATIONS));
  });

  it('leaves the AI tools out when @heroku/plugin-ai is not installed', async () => {
    const names = (await listTools(false)).map(({ name }) => name);
    for (const name of AI_TOOLS) expect(names, name).to.not.include(name);
    expect(names).to.have.lengthOf(tools.length - AI_TOOLS.length);
  });

  it('gives every tool a valid name, a title and both boolean safety hints', () => {
    for (const { name, title, annotations } of tools) {
      expect(name, name).to.match(/^[a-z][a-z0-9_]{0,63}$/);
      expect(title, `${name} title`).to.match(/\S/);
      expect(annotations?.title, `${name} annotations.title`).to.equal(title);
      expect(annotations?.readOnlyHint, `${name} readOnlyHint`).to.be.a('boolean');
      expect(annotations?.destructiveHint, `${name} destructiveHint`).to.be.a('boolean');
    }
  });

  // Catches a tool registered with another tool's metadata, which the hint checks miss when the
  // two rows have the same hints.
  it("advertises each tool's own table row", () => {
    for (const { name, title, annotations } of tools) {
      const row = TOOL_ANNOTATIONS[name as ToolName];
      expect(row, name).to.exist;
      expect(title, name).to.equal(row.title);
      expect(annotations, name).to.deep.equal(row);
    }
  });

  it('never marks a read-only tool destructive', () => {
    for (const { name, annotations } of tools) {
      if (annotations?.readOnlyHint) expect(annotations.destructiveHint, name).to.equal(false);
    }
  });

  it('marks exactly the dangerous tools destructive', () => {
    const destructive = tools.filter(({ annotations }) => annotations?.destructiveHint).map(({ name }) => name);
    expect(destructive).to.have.members(DESTRUCTIVE_TOOLS);
  });

  it('marks every other tool read-only except the additive writes', () => {
    const mutating = tools.filter(({ annotations }) => !annotations?.readOnlyHint).map(({ name }) => name);
    expect(mutating).to.have.members([...DESTRUCTIVE_TOOLS, ...ADDITIVE_TOOLS]);
  });

  // Clients that ignore the hint, or have auto-approved the tool, only see the description.
  it('tells the model to confirm with the user in every destructive tool description', () => {
    for (const { name, description, annotations } of tools) {
      if (annotations?.destructiveHint) expect(description, name).to.include(CONFIRMATION_COPY);
      else expect(description, name).to.not.include(CONFIRMATION_COPY);
    }
  });

  it('gives every tool a distinct title', () => {
    const titles = tools.map(({ title }) => title);
    expect(new Set(titles).size).to.equal(titles.length);
  });

  describe('revealCredentials', () => {
    const propertiesOf = (tool: Tool): Record<string, { type?: string; description?: string }> =>
      (tool.inputSchema.properties ?? {}) as Record<string, { type?: string; description?: string }>;

    it('is an optional boolean on exactly the reveal tools, with the documented description', () => {
      const withField = tools.filter((tool) => 'revealCredentials' in propertiesOf(tool)).map(({ name }) => name);
      expect(withField).to.have.members([...REVEAL_TOOLS]);
      for (const tool of tools.filter(({ name }) => (REVEAL_TOOLS as readonly string[]).includes(name))) {
        expect(propertiesOf(tool).revealCredentials.type, tool.name).to.equal('boolean');
        expect(propertiesOf(tool).revealCredentials.description, tool.name).to.equal(REVEAL_CREDENTIALS_DESCRIPTION);
        expect(tool.inputSchema.required ?? [], tool.name).to.not.include('revealCredentials');
      }
    });

    it('is accepted by the strict schemas, which reject unknown keys', async () => {
      const server = new McpServer({ name: 'test', version: '0.0.0' });
      const repl = sinon.createStubInstance(HerokuREPL);
      repl.executeCommand.resolves('ok');
      registerTools(server, repl, { includeAiTools: true });
      const client = new Client({ name: 'test-client', version: '0.0.0' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      try {
        const result = await client.callTool({
          name: 'pg_psql',
          arguments: { app: 'my-app', command: 'select 1', revealCredentials: true }
        });
        expect(JSON.stringify(result)).to.not.include('Invalid arguments');
        const strict = await client.callTool({
          name: 'pg_psql',
          arguments: { app: 'my-app', command: 'select 1', bogus: true }
        });
        expect(JSON.stringify(strict)).to.match(/bogus|nrecognized|nknown/);
      } finally {
        await client.close();
        await server.close();
      }
    });
  });

  describe('scrubbing through registerTools', () => {
    it('scrubs a credential in a real tool result and never sends revealCredentials to the CLI', async () => {
      const token = ['HR', 'KU-', 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d'].join('');
      const server = new McpServer({ name: 'test', version: '0.0.0' });
      const repl = sinon.createStubInstance(HerokuREPL);
      repl.executeCommand.resolves(`2026-01-01 app[web.1]: token ${token}`);
      registerTools(server, repl, { includeAiTools: false });
      const client = new Client({ name: 'test-client', version: '0.0.0' });
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      try {
        const result = await client.callTool({
          name: 'get_app_logs',
          arguments: { app: 'my-app', revealCredentials: true }
        });
        const text = JSON.stringify(result);
        expect(text).to.not.include(token);
        expect(text).to.include('[REDACTED]');
        for (const call of repl.executeCommand.getCalls()) {
          expect(String(call.args[0])).to.not.match(/reveal/i);
        }
      } finally {
        await client.close();
        await server.close();
      }
    });
  });
});
