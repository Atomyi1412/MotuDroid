const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Service } = require('../electron/service.cjs');
const palettes = require('../assets/themes.json');

test('all themes keep readable text and status colours at 4.5:1 contrast or higher', () => {
  const luminance = hex => {
    const channels = [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return channels.reduce((total, value, index) => total + value * [.2126, .7152, .0722][index], 0);
  };
  const pairs = [['text', 'surface'], ['muted', 'surface'], ['muted', 'sidebar'], ['muted', 'chrome'], ['secondary', 'chrome'], ['on-accent', 'button-bg'], ['success-text', 'success-bg'], ['error-text', 'error-bg'], ['warning-text', 'warning-bg']];
  for (const [theme, palette] of Object.entries(palettes)) for (const [foreground, background] of pairs) {
    const [low, high] = [luminance(palette[foreground]), luminance(palette[background])].sort((a, b) => a - b);
    assert.ok((high + .05) / (low + .05) >= 4.5, `${theme}: ${foreground} on ${background}`);
  }
});

test('theme choice persists, handles rapid changes and can be changed during a device task', async () => {
  const root = path.join(__dirname, '..', '.build', 'test-temp');
  await fs.mkdir(root, { recursive: true });
  const dataDir = await fs.mkdtemp(path.join(root, 'appearance-'));
  const options = { resources: path.resolve(__dirname, '..'), dataDir, downloads: dataDir };
  try {
    const service = new Service(options);
    assert.equal(service.getSettings().theme, 'light');
    await Promise.all(['green', 'dark', 'green'].map(theme => service.saveSettings({ theme })));
    assert.equal(new Service(options).getSettings().theme, 'green');
    service.busy = true;
    await service.saveSettings({ theme: 'dark' });
    await assert.rejects(service.saveSettings({ exportDir: dataDir }), /任务进行中/);
    await assert.rejects(service.saveSettings({ theme: 'invalid' }), /主题/);
    assert.equal(JSON.parse(await fs.readFile(service.settingsFile, 'utf8')).theme, 'dark');
  } finally { await fs.rm(dataDir, { recursive: true, force: true }); }
});
