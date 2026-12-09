const fs = require('fs');
const os = require('os');
const path = require('path');
const { migrateLegacyLayout } = require('../../src/legacy-layout');

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-layout-'));
}

describe('published quick start', () => {
  test('documents the OpenRouter key and packaged commands', () => {
    const readme = fs.readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8');
    const pkg = require('../../package.json');
    expect(readme).toMatch(/OPENROUTER_API_KEY/);
    expect(readme).toMatch(/claude-llm-gateway install/);
    expect(readme).not.toMatch(/\.\/start-daemon\.sh/);
    expect(pkg.files).toEqual(expect.arrayContaining([
      'scripts/start.sh',
      'scripts/update-config.js',
      'scripts/daemon.sh',
      '.env.example'
    ]));
  });
});

describe('migrateLegacyLayout', () => {
  test('copies a nested env file and catalog when the root copies are missing', () => {
    const root = tempRoot();
    const legacyDir = path.join(root, 'claude-llm-gateway');
    fs.mkdirSync(path.join(legacyDir, 'config'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, '.env'), 'OPENROUTER_API_KEY=from-legacy\n');
    fs.writeFileSync(path.join(legacyDir, 'config', 'providers.json'), '{"providers":{}}\n');

    const moved = migrateLegacyLayout(root);

    expect(moved).toEqual(['.env', 'config/providers.json']);
    expect(fs.readFileSync(path.join(root, '.env'), 'utf8')).toContain('from-legacy');
    expect(fs.existsSync(path.join(root, 'config', 'providers.json'))).toBe(true);
  });

  test('does not overwrite an existing root env or catalog', () => {
    const root = tempRoot();
    const legacyDir = path.join(root, 'claude-llm-gateway');
    fs.mkdirSync(path.join(legacyDir, 'config'), { recursive: true });
    fs.mkdirSync(path.join(root, 'config'), { recursive: true });
    fs.writeFileSync(path.join(legacyDir, '.env'), 'OPENROUTER_API_KEY=old\n');
    fs.writeFileSync(path.join(root, '.env'), 'OPENROUTER_API_KEY=current\n');
    fs.writeFileSync(path.join(legacyDir, 'config', 'providers.json'), '{"from":"old"}\n');
    fs.writeFileSync(path.join(root, 'config', 'providers.json'), '{"from":"current"}\n');

    expect(migrateLegacyLayout(root)).toEqual([]);
    expect(fs.readFileSync(path.join(root, '.env'), 'utf8')).toContain('current');
    expect(fs.readFileSync(path.join(root, 'config', 'providers.json'), 'utf8')).toContain('current');
  });
});
