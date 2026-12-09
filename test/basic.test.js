const request = require('supertest');
const ClaudeLLMGateway = require('../src/server');

describe('Claude LLM Gateway', () => {
  let app;
  let server;

  beforeAll(async () => {
    // Build a gateway instance without listening.
    const gateway = new ClaudeLLMGateway();
    
    // Skip live provider discovery and install a mock provider.
    gateway.providers = new Map([
      ['mock', { enabled: true, priority: 1, models: ['test-model'] }]
    ]);
    
    // Install middleware and routes.
    gateway.setupMiddleware();
    gateway.setupRoutes();
    gateway.setupErrorHandling();
    
    app = gateway.app;
  });

  afterAll(async () => {
    if (server) {
      server.close();
    }
  });

  describe('GET /', () => {
    it('should return gateway info', async () => {
      const response = await request(app)
        .get('/')
        .expect(200);

      expect(response.body).toHaveProperty('name');
      expect(response.body).toHaveProperty('version');
      expect(response.body).toHaveProperty('endpoints');
      expect(response.body.name).toBe('Claude LLM Gateway');
    });
  });

  describe('GET /health', () => {
    it('should return health status', async () => {
      const response = await request(app)
        .get('/health')
        .expect(200);

      expect(response.body).toHaveProperty('status');
      expect(response.body).toHaveProperty('timestamp');
      expect(response.body).toHaveProperty('providers');
      expect(response.body.status).toBe('healthy');
    });
  });

  describe('GET /providers', () => {
    it('should return provider status', async () => {
      const response = await request(app)
        .get('/providers')
        .expect(200);

      expect(response.body).toHaveProperty('providers');
      expect(response.body).toHaveProperty('summary');
    });
  });

  describe('POST /v1/messages', () => {
    it('should validate request format', async () => {
      const invalidRequest = {
        model: 'claude-3-sonnet'
        // messages is required
      };

      const response = await request(app)
        .post('/v1/messages')
        .send(invalidRequest)
        .expect(400);

      expect(response.body).toHaveProperty('error');
      expect(response.body.error.type).toBe('invalid_request_error');
    });

    it('should accept valid request format', async () => {
      const validRequest = {
        model: 'claude-3-sonnet',
        messages: [
          { role: 'user', content: 'Hello' }
        ],
        max_tokens: 100
      };

      // No live model is configured, so the call may fail after validation.
      const response = await request(app)
        .post('/v1/messages')
        .send(validRequest);

      // A provider error is acceptable. A validation error is not.
      expect(response.status).not.toBe(400);
    });
  });

  describe('POST /v1/chat/completions', () => {
    it('should accept chat completion format', async () => {
      const chatRequest = {
        model: 'gpt-3.5-turbo',
        messages: [
          { role: 'user', content: 'Hello' }
        ]
      };

      const response = await request(app)
        .post('/v1/chat/completions')
        .send(chatRequest);

      // Same as above: format is valid, so this must not be a 400.
      expect(response.status).not.toBe(400);
    });
  });

  describe('Error handling', () => {
    it('should handle 404 for unknown endpoints', async () => {
      const response = await request(app)
        .get('/unknown-endpoint')
        .expect(404);

      expect(response.body).toHaveProperty('error');
      expect(response.body.error.type).toBe('not_found');
    });
  });
});
