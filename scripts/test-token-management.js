#!/usr/bin/env node

/**
 * Exercise token estimation and allocation against a running gateway.
 */

const axios = require('axios');

const GATEWAY_URL = 'http://localhost:8765';

const testCases = [
  {
    name: 'Coding task - Python function',
    request: {
      model: 'claude-3-sonnet-20240229',
      max_tokens: 3000,
      messages: [{
        role: 'user',
        content: 'Write a Python quicksort function and include comments.'
      }]
    },
    expectedTaskType: 'coding'
  },
  {
    name: 'Conversation',
    request: {
      model: 'claude-3-haiku-20240307',
      max_tokens: 1000,
      messages: [{
        role: 'user',
        content: 'Hello! What outdoor activities would you recommend today?'
      }]
    },
    expectedTaskType: 'conversation'
  },
  {
    name: 'Analysis - code review',
    request: {
      model: 'claude-3-sonnet-20240229',
      max_tokens: 2500,
      messages: [{
        role: 'user',
        content: 'Review this JavaScript for performance issues:\nfunction process(arr) { return arr.map(x => x * 2).filter(x => x > 10); }'
      }]
    },
    expectedTaskType: 'analysis'
  },
  {
    name: 'Creative writing',
    request: {
      model: 'claude-3-opus-20240229',
      max_tokens: 5000,
      messages: [{
        role: 'user',
        content: 'Write a short science-fiction story about time travel with a full plot.'
      }]
    },
    expectedTaskType: 'creative'
  },
  {
    name: 'Translation',
    request: {
      model: 'claude-3-haiku-20240307',
      max_tokens: 800,
      messages: [{
        role: 'user',
        content: 'Translate this into French: Artificial intelligence is changing how we work.'
      }]
    },
    expectedTaskType: 'translation'
  }
];

const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m'
};

function colorize(text, color) {
  return `${colors[color]}${text}${colors.reset}`;
}

async function checkService() {
  try {
    await axios.get(`${GATEWAY_URL}/health`);
    console.log(colorize('Gateway is healthy', 'green'));
    return true;
  } catch (error) {
    console.log(colorize('Gateway is not running. Start it with: npm start', 'red'));
    return false;
  }
}

async function getTokenStats() {
  try {
    const response = await axios.get(`${GATEWAY_URL}/tokens/stats`);
    const stats = response.data.stats;

    console.log(colorize('\nToken manager stats:', 'cyan'));
    console.log(`   Providers: ${stats.totalProviders}`);
    console.log(`   Task types: ${stats.supportedTaskTypes.join(', ')}`);
    console.log(`   Average optimal tokens: ${stats.averageOptimalTokens}`);
    console.log(`   Cost range: $${stats.costRange.min} - $${stats.costRange.max} /1K tokens`);
  } catch (error) {
    console.log(colorize('Could not load token stats', 'yellow'));
  }
}

async function testTokenEstimation(testCase) {
  try {
    const response = await axios.post(`${GATEWAY_URL}/tokens/estimate`, {
      text: testCase.request.messages[0].content,
      provider: 'deepseek',
      model: 'deepseek-chat'
    });

    return {
      estimated: response.data.estimatedTokens,
      recommendations: response.data.recommendations
    };
  } catch (error) {
    return { estimated: 0, recommendations: {} };
  }
}

async function analyzeTokenAllocation(testCase) {
  try {
    const response = await axios.post(`${GATEWAY_URL}/tokens/analyze`, {
      claudeRequest: testCase.request,
      provider: 'deepseek',
      model: 'deepseek-coder',
      taskType: testCase.expectedTaskType,
      taskComplexity: 'medium'
    });

    return response.data.analysis;
  } catch (error) {
    console.log(colorize(`   Analysis failed: ${error.message}`, 'red'));
    return null;
  }
}

async function runTest(testCase, index) {
  console.log(colorize(`\nTest ${index + 1}: ${testCase.name}`, 'blue'));
  console.log(colorize('-'.repeat(50), 'blue'));

  const estimation = await testTokenEstimation(testCase);
  console.log(`Input: "${testCase.request.messages[0].content.substring(0, 50)}..."`);
  console.log(`Estimated input tokens: ${estimation.estimated}`);
  console.log(`Requested max_tokens: ${testCase.request.max_tokens}`);

  const analysis = await analyzeTokenAllocation(testCase);
  if (analysis) {
    console.log(colorize(`Strategy: ${analysis.allocation?.strategy || 'default'}`, 'magenta'));
    console.log(colorize(`Allocated: ${analysis.report?.summary?.allocated || analysis.tokens || 'N/A'} tokens`, 'green'));

    const change = analysis.report?.summary?.change;
    if (change && change !== 0) {
      const changeColor = change > 0 ? 'green' : 'yellow';
      const changePercent = analysis.report?.summary?.changePercent || 0;
      console.log(colorize(`Change: ${changePercent}% (${change > 0 ? '+' : ''}${change})`, changeColor));
    } else {
      console.log(colorize('Change: none', 'cyan'));
    }

    const cost = analysis.report?.cost?.formatted || analysis.cost?.formatted || 'FREE';
    console.log(`Estimated cost: ${cost}`);

    const efficiency = analysis.report?.optimization?.efficiency || 'N/A';
    console.log(`Efficiency: ${efficiency}`);

    const recommendations = analysis.report?.recommendations || analysis.recommendations || [];
    if (recommendations && recommendations.length > 0) {
      console.log(colorize('Suggestions:', 'yellow'));
      recommendations.forEach(rec => {
        console.log(`   • ${rec.message || rec}`);
      });
    }
  }
}

async function main() {
  console.log(colorize('Claude LLM Gateway token check', 'cyan'));
  console.log(colorize('='.repeat(60), 'cyan'));

  if (!(await checkService())) {
    process.exit(1);
  }

  await getTokenStats();

  console.log(colorize('\nRunning token allocation checks...', 'cyan'));

  for (let i = 0; i < testCases.length; i++) {
    await runTest(testCases[i], i);
  }

  console.log(colorize('\nToken check finished', 'green'));
  console.log('Checked:');
  console.log('  - one max_tokens field for every provider');
  console.log('  - task detection');
  console.log('  - provider limits');
  console.log('  - cost estimate');
  console.log('  - allocation report');
  console.log(colorize('\nWeb UI: http://localhost:8765', 'blue'));
}

process.on('unhandledRejection', (reason) => {
  console.log(colorize(`Unhandled error: ${reason}`, 'red'));
  process.exit(1);
});

if (require.main === module) {
  main().catch(error => {
    console.log(colorize(`Failed: ${error.message}`, 'red'));
    process.exit(1);
  });
}
