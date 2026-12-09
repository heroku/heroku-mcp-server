import sinon from 'sinon';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { HerokuREPL } from '../repl/heroku-cli-repl.js';

/**
 * A stubbed McpServer. `registerTool` is generic, which `SinonStubbedInstance` cannot map to a
 * stub type, so it is typed as a plain stub to keep `calledOnce`, `getCall` etc. available.
 */
export type StubbedMcpServer = Omit<sinon.SinonStubbedInstance<McpServer>, 'registerTool'> & {
  registerTool: sinon.SinonStub;
};

/**
 * Helper function to set up common MCP tool mocks for testing
 * @returns Object containing the server, herokuRepl, and toolCallback for use in tests
 */
export function setupMcpToolMocks(): {
  server: StubbedMcpServer & McpServer;
  herokuRepl: sinon.SinonStubbedInstance<HerokuREPL>;
  getToolCallback: () => Function;
} {
  const server = sinon.createStubInstance(McpServer) as unknown as StubbedMcpServer & McpServer;
  const herokuRepl = sinon.createStubInstance(HerokuREPL);
  let toolCallback: Function;

  // Create a proper mock for RegisteredTool
  const mockRegisteredTool = {
    enabled: true,
    enable: sinon.stub(),
    disable: sinon.stub(),
    update: sinon.stub(),
    remove: sinon.stub(),
    handler: sinon.stub()
  };

  // Mock the server.registerTool method - callback is always the last parameter
  server.registerTool.callsFake((...args: any[]) => {
    toolCallback = args[args.length - 1];
    // Update handler to point to the callback
    mockRegisteredTool.handler = toolCallback as any;
    return mockRegisteredTool;
  });

  return {
    server,
    herokuRepl,
    getToolCallback: () => toolCallback
  };
}
