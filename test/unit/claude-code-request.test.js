/**
 * A Claude Code turn: large max_tokens, system blocks, and a tool result.
 * OpenRouter is mocked so this runs without an API key.
 */

const request = require('supertest');
const ClaudeLLMGateway = require('../../src/server');

function gatewayWithMock(chatCompletion, streamCompletion) {
  const gateway = new ClaudeLLMGateway();
  gateway.setupMiddleware();
  gateway.setupRoutes();
  gateway.setupErrorHandling();
  gateway.providerRouter.getHealthyProviders = () => ['openrouter'];
  gateway.providerRouter.recordRequest = () => {};
  gateway.providerRouter.findProviderForModel = async () => 'openrouter';
  gateway.configManager.getConfig = async () => ({
    providers: {
      openrouter: { enabled: true, models: ['openai/gpt-4o-mini'] }
    }
  });
  gateway.openRouterClient = {
    isConfigured: () => true,
    chatCompletion,
    streamCompletion
  };
  return gateway;
}

const claudeCodeTurn = {
  model: 'claude-sonnet-4-5',
  max_tokens: 16000,
  stream: false,
  system: [
    { type: 'text', text: 'You are Claude Code. Use tools to edit the repository.' }
  ],
  tools: [
    {
      name: 'Read',
      description: 'Read a file',
      input_schema: {
        type: 'object',
        properties: { file_path: { type: 'string' } },
        required: ['file_path']
      }
    }
  ],
  messages: [
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'I will read the file.' },
        { type: 'tool_use', id: 'toolu_1', name: 'Read', input: { file_path: 'package.json' } }
      ]
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'toolu_1', content: '{"name":"claude-llm-gateway"}' },
        { type: 'text', text: 'Now summarize package.json' }
      ]
    }
  ]
};

describe('Claude Code request shape', () => {
  test('accepts a 16000 token budget', () => {
    const compat = new (require('../../src/claude-compatibility'))();
    expect(compat.validateClaudeRequest({
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 16000
    })).toEqual([]);
    expect(compat.validateClaudeRequest({
      messages: [{ role: 'user', content: 'hi' }],
      max_tokens: 200001
    }).join(' ')).toMatch(/max_tokens/);
  });

  test('forwards tools and returns a tool_use block', async () => {
    const chatCompletion = jest.fn().mockResolvedValue({
      model: 'openai/gpt-4o-mini',
      choices: [{
        finish_reason: 'tool_calls',
        message: {
          content: null,
          tool_calls: [{
            id: 'call_1',
            type: 'function',
            function: { name: 'Read', arguments: '{"file_path":"README.md"}' }
          }]
        }
      }],
      usage: { prompt_tokens: 20, completion_tokens: 8 }
    });
    const gateway = gatewayWithMock(chatCompletion);
    const response = await request(gateway.app)
      .post('/v1/messages')
      .send(claudeCodeTurn)
      .expect(200);

    const sent = chatCompletion.mock.calls[0][0];
    expect(sent.max_tokens).toBe(16000);
    expect(sent.tools[0].function.name).toBe('Read');
    expect(sent.messages[0]).toEqual({
      role: 'system',
      content: 'You are Claude Code. Use tools to edit the repository.'
    });
    const toolAt = sent.messages.findIndex(message => message.role === 'tool' && message.tool_call_id === 'toolu_1');
    const summaryAt = sent.messages.findIndex(message => message.role === 'user' && String(message.content).includes('summarize'));
    expect(toolAt).toBeGreaterThan(-1);
    expect(summaryAt).toBeGreaterThan(toolAt);
    expect(sent.messages.some(message => message.role === 'assistant' && message.tool_calls)).toBe(true);
    expect(response.body.stop_reason).toBe('tool_use');
    expect(response.body.content).toEqual([
      { type: 'tool_use', id: 'call_1', name: 'Read', input: { file_path: 'README.md' } }
    ]);
    expect(response.body.usage).toEqual({ input_tokens: 20, output_tokens: 8 });
  });

  test('streams Anthropic events for a Claude Code turn', async () => {
    async function* streamCompletion() {
      yield { content: 'Done', reasoning: '', toolCalls: [] };
      yield {
        content: '',
        reasoning: '',
        toolCalls: [{ index: 0, id: 'call_2', function: { name: 'Read', arguments: '{"file_path":"README.md"}' } }]
      };
    }
    const gateway = gatewayWithMock(jest.fn(), streamCompletion);
    const response = await request(gateway.app)
      .post('/v1/messages')
      .send({ ...claudeCodeTurn, stream: true });

    expect(response.status).toBe(200);
    expect(response.text).toMatch(/event: message_start/);
    expect(response.text).toMatch(/text_delta/);
    expect(response.text).toMatch(/"type":"tool_use"/);
    expect(response.text).toMatch(/event: message_stop/);
    expect(response.text).toMatch(/"stop_reason":"tool_use"/);
    expect(response.text).toMatch(/"input_tokens":/);
  });

  test('hides reasoning deltas unless EXPOSE_REASONING is set', async () => {
    async function* streamCompletion() {
      yield { content: 'Hi', reasoning: 'hidden chain', toolCalls: [] };
    }
    const gateway = gatewayWithMock(jest.fn(), streamCompletion);
    const response = await request(gateway.app)
      .post('/v1/messages')
      .send({ ...claudeCodeTurn, stream: true });
    expect(response.text).toMatch(/text_delta/);
    expect(response.text).not.toMatch(/thinking_delta/);
    expect(response.text).not.toMatch(/hidden chain/);
  });

  test('keeps images inside tool results and disables parallel tool calls', () => {
    const compat = new (require('../../src/claude-compatibility'))();
    const messages = compat.convertMessages([{
      role: 'user',
      content: [{
        type: 'tool_result',
        tool_use_id: 'toolu_img',
        content: [
          { type: 'text', text: 'screenshot' },
          { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'abc' } }
        ]
      }]
    }]);
    expect(messages[0].content).toEqual([
      { type: 'text', text: 'screenshot' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } }
    ]);
    const request = {
      messages: [{ role: 'user', content: 'hi' }],
      tools: [{ name: 'Read', input_schema: { type: 'object' } }],
      tool_choice: { type: 'auto', disable_parallel_tool_use: true }
    };
    expect(compat.toLLMInterface(request, 'openai', 'openai/gpt-4o-mini').parallel_tool_calls).toBe(false);
  });
});
