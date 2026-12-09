#!/usr/bin/env node

const path = require('path');
require('../src/legacy-layout').migrateLegacyLayout();
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const DynamicConfigManager = require('../src/config/dynamic-config-manager');

async function updateConfiguration() {
  console.log('Refreshing provider configuration...');
  
  const configManager = new DynamicConfigManager();
  
  try {
    const shouldUpdate = await configManager.shouldUpdateConfig();
    
    if (!shouldUpdate) {
      console.log('The saved catalog is still fresh');
      const config = await configManager.loadConfig();
      if (config) {
        displayConfigSummary(config);
      }
      return;
    }
    
    console.log('Discovering providers...');
    await configManager.discoverProviders();
    
    displayConfigSummary(await configManager.loadConfig());
    
  } catch (error) {
    console.error('Configuration update failed:', error);
    process.exit(1);
  }
}

function displayConfigSummary(config) {
  if (!config) {
    console.log('Could not load the configuration');
    return;
  }

  console.log('\nConfiguration summary:');
  console.log(`Generated: ${config.generated_at}`);
  if (config.llm_interface_version) {
    console.log(`LLM interface version: ${config.llm_interface_version}`);
  }
  console.log(`Providers: ${config.total_providers}`);
  console.log(`Enabled: ${config.enabled_providers}`);
  
  const enabledProviders = Object.entries(config.providers)
    .filter(([name, conf]) => conf.enabled)
    .sort((a, b) => (a[1].priority || 10) - (b[1].priority || 10));

  const localProviders = enabledProviders.filter(([name, conf]) => conf.local);
  const remoteProviders = enabledProviders.filter(([name, conf]) => !conf.local);
  
  console.log('\nEnabled providers:');
  
  if (remoteProviders.length > 0) {
    console.log('\nRemote:');
    remoteProviders.forEach(([name, conf]) => {
      const modelCount = conf.models?.length || 0;
      const cost = conf.cost_per_1k_tokens || 0;
      const priority = conf.priority || 10;
      console.log(`  • ${name}: ${modelCount} models, priority ${priority}, $${cost}/1k tokens`);
    });
  }
  
  if (localProviders.length > 0) {
    console.log('\nLocal:');
    localProviders.forEach(([name, conf]) => {
      const modelCount = conf.models?.length || 0;
      const priority = conf.priority || 10;
      console.log(`  • ${name}: ${modelCount} models, priority ${priority}, free`);
    });
  }

  const disabledProviders = Object.entries(config.providers)
    .filter(([name, conf]) => !conf.enabled);
  
  if (disabledProviders.length > 0) {
    console.log('\nDisabled providers:');
    disabledProviders.forEach(([name, conf]) => {
      const reason = conf.requires_api_key ? 'missing API key' : 'service unavailable';
      console.log(`  • ${name}: ${reason}`);
    });
  }

  console.log('\nNotes:');
  console.log('  - Set the environment variables in .env.example to enable more providers');
  console.log('  - Completions use OPENROUTER_API_KEY');
  console.log('  - Local providers such as Ollama need their own process running');
}

if (require.main === module) {
  updateConfiguration();
}

module.exports = updateConfiguration;
