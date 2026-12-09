/**
 * Hot-path optimizations:
 * - task detection matches whole tokens (not substrings) and stays correct
 * - cost priority actually prefers cheaper tiers, including very_low and free
 * - provider catalog is parsed once and reused for routing
 * - cost balancing does not reorder the caller's provider list
 * - health checks do not leak intervals across restarts
 */

const fs = require('fs');
const fsp = require('fs').promises;
const os = require('os');
const path = require('path');

const IntelligentModelSelector = require('../../src/intelligent-model-selector');
const DynamicConfigManager = require('../../src/config/dynamic-config-manager');
const ClaudeLLMGateway = require('../../src/server');
const ProviderRouter = require('../../src/provider-router');
const TokenManager = require('../../src/token-manager');

const PRODUCTION_REQUIREMENTS = {
  prioritizeSpeed: false,
  prioritizeCost: true,
  prioritizeQuality: true
};

describe('task detection token index', () => {
  const selector = new IntelligentModelSelector();

  test('classifies an explicit coding request as coding', () => {
    const detected = selector.detectTaskType('write a python function to sort a list');
    expect(detected.taskType).toBe('coding');
    expect(detected.confidence).toBeGreaterThan(0);
  });

  test('does not treat substrings as keywords', () => {
    // "classic" contains "class", "encode" contains "code". Those are not coding tasks.
    expect(selector.detectTaskType('I have a classic question').taskType).toBe('conversation');
    expect(selector.detectTaskType('encode this barcode').taskType).toBe('conversation');
  });

  test('still recognizes vision wording', () => {
    expect(selector.detectTaskType('I see a picture of a cat').taskType).toBe('vision');
  });

  test('counts each keyword once', () => {
    const once = selector.detectTaskType('debug this error');
    const repeated = selector.detectTaskType('debug debug this error error');
    expect(repeated.allScores.coding).toBe(once.allScores.coding);
  });

  test('still applies regexes that keywords do not cover', () => {
    expect(selector.detectTaskType('please add a unit test').taskType).toBe('coding');
    expect(selector.detectTaskType('could you').allScores.conversation).toBeGreaterThan(0);
    expect(selector.detectTaskType('what is 2 + 2').taskType).toBe('math');
  });
});

describe('cost-priority scoring', () => {
  test('very_low and free tiers beat premium models when cost is prioritized', () => {
    const selector = new IntelligentModelSelector();

    const cheap = selector.calculateModelScore('deepseek-coder', 'coding', { prioritizeCost: true });
    const low = selector.calculateModelScore('gpt-4o-mini', 'coding', { prioritizeCost: true });
    const premium = selector.calculateModelScore('o1', 'coding', { prioritizeCost: true });
    const local = selector.calculateModelScore('llama3.3', 'coding', { prioritizeCost: true });

    expect(cheap).toBeGreaterThan(low);
    expect(local).toBeGreaterThan(premium);

    // Without the cost flag the premium model still leads on base quality.
    expect(selector.calculateModelScore('o1', 'coding', {})).toBeGreaterThan(
      selector.calculateModelScore('deepseek-coder', 'coding', {})
    );
  });

  test('selectBestModel uses the production cost+quality weights', () => {
    const selector = new IntelligentModelSelector();
    const result = selector.selectBestModel(
      'write a python function to sort a list',
      '',
      ['o1', 'llama3.3', 'deepseek-coder'],
      PRODUCTION_REQUIREMENTS
    );
    expect(result.taskType).toBe('coding');
    expect(result.selectedModel).toBe('deepseek-coder');
  });

  test('penalizes expensive live catalog models when cost is prioritized', () => {
    const selector = new IntelligentModelSelector();
    selector.applyOpenRouterCapabilities([
      {
        id: 'a/mid', canonical_slug: 'a/mid', short_slug: 'mid',
        capabilities: { chat: true }, cost_per_1k_tokens: 0.012, supported_parameters: []
      },
      {
        id: 'a/pricey', canonical_slug: 'a/pricey', short_slug: 'pricey',
        capabilities: { chat: true }, cost_per_1k_tokens: 0.05, supported_parameters: []
      }
    ]);

    const mid = selector.scoreFromOpenRouter('a/mid', 'conversation', { prioritizeCost: true });
    const pricey = selector.scoreFromOpenRouter('a/pricey', 'conversation', { prioritizeCost: true });
    expect(mid).toBeGreaterThan(pricey);
    expect(selector.scoreFromOpenRouter('a/mid', 'conversation', {})).toBe(
      selector.scoreFromOpenRouter('a/pricey', 'conversation', {})
    );
  });
});

describe('provider catalog cache', () => {
  let tmpFile;
  let readSpy;

  beforeEach(() => {
    tmpFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-')), 'providers.json');
    readSpy = jest.spyOn(fsp, 'readFile');
  });

  afterEach(() => {
    readSpy.mockRestore();
  });

  function writeCatalog(models) {
    fs.writeFileSync(tmpFile, JSON.stringify({
      generated_at: new Date().toISOString(),
      providers: {
        openai: { enabled: true, models }
      }
    }));
  }

  test('re-reads when the file changes and skips disk when it does not', async () => {
    writeCatalog(['gpt-4o']);
    const mgr = new DynamicConfigManager({ openRouterSyncEnabled: false });
    mgr.configPath = tmpFile;

    const first = await mgr.loadConfig();
    const readsAfterFirst = readSpy.mock.calls.length;
    expect(first.providers.openai.models).toEqual(['gpt-4o']);

    const second = await mgr.loadConfig();
    expect(second.providers.openai.models).toEqual(['gpt-4o']);
    expect(readSpy.mock.calls.length).toBe(readsAfterFirst);

    writeCatalog(['gpt-4o', 'gpt-4o-mini', 'extra-model-to-change-size']);
    const third = await mgr.loadConfig();
    expect(third.providers.openai.models).toContain('gpt-4o-mini');
    expect(readSpy.mock.calls.length).toBeGreaterThan(readsAfterFirst);
  });

  test('saveConfig refreshes the memory cache', async () => {
    writeCatalog(['old']);
    const mgr = new DynamicConfigManager({ openRouterSyncEnabled: false });
    mgr.configPath = tmpFile;
    await mgr.loadConfig();
    const readsAfterLoad = readSpy.mock.calls.length;

    await mgr.saveConfig({
      openai: { enabled: true, models: ['from-save'] }
    });
    const loaded = await mgr.loadConfig();
    expect(loaded.providers.openai.models).toEqual(['from-save']);
    expect(readSpy.mock.calls.length).toBe(readsAfterLoad);
  });

  test('message routing reads the catalog once and keeps provider order', async () => {
    fs.writeFileSync(tmpFile, JSON.stringify({
      generated_at: new Date().toISOString(),
      providers: {
        openai: { enabled: true, models: ['openai/gpt-4o', 'shared'] },
        deepseek: { enabled: true, models: ['deepseek/deepseek-chat', 'shared'] }
      }
    }));
    const gateway = new ClaudeLLMGateway();
    gateway.configManager.configPath = tmpFile;

    const models = await gateway.getAvailableModels(['deepseek', 'openai']);
    const sharedOwner = await gateway.findProviderForModel('shared', ['deepseek', 'openai']);
    const gptOwner = await gateway.findProviderForModel('openai/gpt-4o', ['deepseek', 'openai']);

    expect(models).toEqual(['deepseek/deepseek-chat', 'shared', 'openai/gpt-4o']);
    expect(sharedOwner).toBe('deepseek');
    expect(gptOwner).toBe('openai');
    expect(readSpy).toHaveBeenCalledTimes(1);
  });
});

describe('token estimate', () => {
  test('keeps the character-ratio formula for mixed text', () => {
    const manager = new TokenManager();
    const chinese = '你'.repeat(100);
    const text = `${'a'.repeat(10000)}${chinese}`;
    expect(manager.estimateInputTokens(text)).toBe(2567);
    expect(manager.estimateInputTokens('')).toBe(0);
    expect(manager.estimateInputTokens(null)).toBe(0);
  });
});

describe('provider router hot path', () => {
  test('cost balancing does not mutate the caller list', async () => {
    const router = new ProviderRouter();
    await router.initialize({
      'mock-openai': { enabled: true, priority: 1, models: ['gpt-4'], cost_per_1k_tokens: 0.03 },
      'mock-google': { enabled: true, priority: 2, models: ['gemini-pro'], cost_per_1k_tokens: 0.001 },
      'mock-ollama': { enabled: true, priority: 3, models: ['llama2'], cost_per_1k_tokens: 0 }
    });
    const providers = ['mock-openai', 'mock-google', 'mock-ollama'];
    const selected = router.costOptimizedBalance(providers);
    expect(selected).toBe('mock-ollama');
    expect(providers).toEqual(['mock-openai', 'mock-google', 'mock-ollama']);
  });

  test('exact catalog membership wins over name heuristics', async () => {
    const router = new ProviderRouter();
    await router.initialize({
      'mock-google': { enabled: true, priority: 1, models: ['gpt-4'], cost_per_1k_tokens: 0.01 }
    });
    router.setProviderHealth('mock-google', true);
    await expect(router.selectProvider({ model: 'gpt-4' })).resolves.toBe('mock-google');
  });

  test('an in-place disable moves the model to the next owner', async () => {
    const router = new ProviderRouter();
    const openai = { enabled: true, priority: 1, models: ['gpt-4'], cost_per_1k_tokens: 0.03 };
    const google = { enabled: true, priority: 2, models: ['gpt-4'], cost_per_1k_tokens: 0.001 };
    await router.initialize({
      'mock-openai': openai,
      'mock-google': google
    });
    router.setProviderHealth('mock-openai', true);
    router.setProviderHealth('mock-google', true);

    await expect(router.selectProvider({ model: 'gpt-4' })).resolves.toBe('mock-openai');
    openai.enabled = false;
    await expect(router.selectProvider({ model: 'gpt-4' })).resolves.toBe('mock-google');
  });

  test('restarting health checks replaces the previous timer', async () => {
    jest.useFakeTimers();
    const router = new ProviderRouter();
    router.providerConfig = new Map([['a', { enabled: true, models: [] }]]);
    router.openRouterClient = { isConfigured: () => true };
    const spy = jest.spyOn(router, 'performHealthCheck').mockResolvedValue();
    try {
      await router.startHealthChecks();
      await router.startHealthChecks();
      expect(spy).toHaveBeenCalledTimes(2);
      jest.advanceTimersByTime(30000);
      expect(spy).toHaveBeenCalledTimes(3);
      router.stopHealthChecks();
      jest.advanceTimersByTime(60000);
      expect(spy).toHaveBeenCalledTimes(3);
    } finally {
      if (typeof router.stopHealthChecks === 'function') router.stopHealthChecks();
      jest.clearAllTimers();
      jest.useRealTimers();
      spy.mockRestore();
    }
  });
});
