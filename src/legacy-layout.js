/**
 * One-time copy of files from the old nested package directory.
 * A checkout that already had claude-llm-gateway/.env and a generated catalog
 * keeps those files when the package moves to the repository root.
 */

const fs = require('fs');
const path = require('path');

const PACKAGE_ROOT = path.join(__dirname, '..');

const LEGACY_FILES = [
  ['claude-llm-gateway/.env', '.env'],
  ['claude-llm-gateway/config/providers.json', 'config/providers.json'],
  ['claude-llm-gateway/config/openrouter-cache.json', 'config/openrouter-cache.json']
];

/**
 * Copy each legacy file when the new location is missing.
 * Existing root files are left untouched.
 * @param {string} [root]
 * @returns {string[]} destination paths that were created
 */
function migrateLegacyLayout(root = PACKAGE_ROOT) {
  const moved = [];
  for (const [fromRel, toRel] of LEGACY_FILES) {
    const from = path.join(root, fromRel);
    const to = path.join(root, toRel);
    if (fs.existsSync(to) || !fs.existsSync(from)) {
      continue;
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    moved.push(toRel);
  }
  if (moved.length > 0) {
    console.log(`📦 Moved legacy gateway files to the package root: ${moved.join(', ')}`);
  }
  return moved;
}

module.exports = { migrateLegacyLayout, LEGACY_FILES };
