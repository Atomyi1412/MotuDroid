import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
const server = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, watch: null }, appType: 'custom' });
try {
  const { UpdateDialog } = await server.ssrLoadModule('/src/UpdateDialog.tsx');
  const release = { version: '1.3.0', mandatory: false, publishedAtUtc: '2026-11-05T08:00:00Z', releaseNotes: ['<script>untrusted()</script>'] };
  const render = (phase, extra = {}) => renderToStaticMarkup(createElement(UpdateDialog, { state: { phase, release, message: 'fixture message', ...extra }, blocked: false, onDismiss() {}, onDownload() {}, onInstall() {}, onCheck() {}, onCancel() {}, onNotes() {} }));
  const available = render('available');
  for (const text of ['跳过此版本','稍后提醒','更新','v1.3.0','发布时间','查看完整更新说明']) assert.ok(available.includes(text), text);
  assert.ok(!available.includes('<script>')); assert.ok(available.includes('&lt;script&gt;'));
  assert.ok(!render('available', {release:{...release, mandatory:true}}).includes('跳过此版本'));
  const downloading = render('downloading', {downloaded:10,total:20,percent:50});
  assert.ok(downloading.includes('50%')); assert.ok(downloading.includes('取消下载'));
  assert.equal(downloading.split('fixture message').length - 1, 1);
  assert.equal(render('failed').split('fixture message').length - 1, 1);
  assert.ok(render('current',{release:undefined}).includes('fixture message'));
  console.log('Update dialog render checks passed: actions, escaped notes, mandatory skip, progress, single status/error.');
} finally { await server.close(); }
