import { expect } from 'chai';
import sinon from 'sinon';
import { setupMcpToolMocks } from './mcp-tool-mocks.spechelper.js';
import { McpToolResponse } from './mcp-tool-response.js';

describe('setupMcpToolMocks', () => {
  afterEach(() => {
    sinon.restore();
  });

  describe('mock configuration', () => {
    it('should return proper mock structure', () => {
      const mocks = setupMcpToolMocks();

      expect(mocks).to.have.property('server');
      expect(mocks).to.have.property('herokuRepl');
      expect(mocks).to.have.property('getToolCallback');
      expect(mocks.getToolCallback).to.be.a('function');
    });
  });

  describe('callback capture', () => {
    it('should capture the callback from registerTool(name, config, callback)', () => {
      const mocks = setupMcpToolMocks();
      const testCallback = async (): Promise<McpToolResponse> => ({
        content: [{ type: 'text', text: 'test' }]
      });

      mocks.server.registerTool(
        'test_tool',
        {
          title: 'Test tool',
          description: 'Test description',
          inputSchema: {},
          annotations: { readOnlyHint: true }
        },
        testCallback
      );

      expect(mocks.getToolCallback()).to.equal(testCallback);
    });
  });
});
