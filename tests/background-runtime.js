/* tests/background-runtime.js —— 在 Node + vm 里模拟 MV3 service worker 上下文
 *
 * 为什么需要它：run-tests.js 只 require 共享模块做纯逻辑验证，无法发现
 * 「后台顶层缺少全局别名」「并发创建离屏文档」「菜单文案硬编码」这类只在
 * 真实后台上下文才暴露的问题（v1.3.1 的 DC is not defined 就是这样漏检的）。
 *
 * 覆盖：右键菜单跟随界面语言、语言变化即时重建菜单、并发复制只创建一次
 * 离屏文档、清单缺 content_scripts 时后台仍能启动。
 * 全程不联网：chrome API 与 fetch 都是 stub。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));

let pass = 0;
let fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name); }
}

function makeChrome(opts) {
  const listeners = { message: [], installed: [], command: [], menu: [], changed: [] };
  const ev = (k) => ({ addListener: (fn) => listeners[k].push(fn) });
  const menus = [];
  const stats = { createDocCalls: 0, contextsCalls: 0 };
  const chrome = {
    runtime: {
      getManifest: () => opts.manifest || manifest,
      getURL: (p) => 'chrome-extension://test/' + p,
      onMessage: ev('message'),
      onInstalled: ev('installed'),
      getContexts: async () => {
        stats.contextsCalls++;
        return stats.createDocCalls > 0 ? [{ contextType: 'OFFSCREEN_DOCUMENT' }] : [];
      },
      sendMessage: async () => ({ ok: true })
    },
    i18n: { getUILanguage: () => opts.uiLanguage || 'zh-CN' },
    tabs: {
      sendMessage: async (id, msg) => (msg.type === 'DC_PING'
        ? { ok: true }
        : { ok: true, payload: { copies: { doi: '10.1000/test', citation: 'Test citation' } } }),
      query: async () => [{ id: 1 }]
    },
    scripting: { executeScript: async () => [] },
    storage: {
      sync: {
        get: async () => ({ prefs: opts.prefs || { language: 'auto', updateCheck: 'off' } }),
        set: async () => {}
      },
      local: { get: async () => ({}), set: async () => {}, remove: async () => {} },
      onChanged: ev('changed')
    },
    offscreen: {
      createDocument: async () => {
        stats.createDocCalls++;
        await new Promise((r) => setTimeout(r, 40)); // 放大竞态窗口
      }
    },
    commands: { onCommand: ev('command') },
    contextMenus: {
      removeAll: (cb) => { menus.length = 0; if (cb) cb(); },
      create: (item) => { menus.push(item); },
      onClicked: ev('menu')
    },
    action: { setBadgeText: () => {}, setBadgeBackgroundColor: () => {} },
    permissions: { contains: async () => false, request: async () => true }
  };
  return { chrome, listeners, menus, stats };
}

function loadWorker(env) {
  const ctx = {
    chrome: env.chrome,
    console: { warn: () => {}, log: () => {}, error: () => {} },
    setTimeout, clearTimeout, Date, JSON, Promise, URL, TextEncoder, TextDecoder,
    fetch: async () => { throw new Error('后台运行时用例不应联网'); }
  };
  ctx.globalThis = ctx;
  ctx.self = ctx;
  ctx.importScripts = function (...files) {
    files.forEach((f) => vm.runInContext(
      fs.readFileSync(path.join(ROOT, 'src', 'background', f), 'utf8'),
      ctx, { filename: f }
    ));
  };
  vm.createContext(ctx);
  vm.runInContext(
    fs.readFileSync(path.join(ROOT, 'src', 'background', 'service-worker.js'), 'utf8'),
    ctx, { filename: 'service-worker.js' }
  );
  return ctx;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  console.log('\n── 后台运行时（Node + vm 模拟 MV3 service worker）');

  // 1. 中文系统安装 → 菜单中文
  let env = makeChrome({ uiLanguage: 'zh-CN' });
  loadWorker(env);
  env.listeners.installed.forEach((fn) => fn({ reason: 'install' }));
  await sleep(40);
  ok(env.menus.length === 2 && env.menus[0].title === '复制本页论文 DOI',
    '中文系统安装后右键菜单为中文（' + (env.menus[0] && env.menus[0].title) + '）');

  // 2. 手动英文偏好 → 菜单英文
  env = makeChrome({ uiLanguage: 'zh-CN', prefs: { language: 'en', updateCheck: 'off' } });
  loadWorker(env);
  env.listeners.installed.forEach((fn) => fn({ reason: 'install' }));
  await sleep(40);
  ok(env.menus[0] && env.menus[0].title === 'Copy paper DOI (this page)',
    '手动英文偏好下菜单为英文（' + (env.menus[0] && env.menus[0].title) + '）');

  // 3. 跟随系统 + 非中文系统 → 英文
  env = makeChrome({ uiLanguage: 'ja-JP' });
  loadWorker(env);
  env.listeners.installed.forEach((fn) => fn({ reason: 'install' }));
  await sleep(40);
  ok(env.menus[0] && env.menus[0].title === 'Copy paper DOI (this page)',
    '非中文系统语言（ja-JP）回退英文菜单');

  // 4. 语言偏好变化 → 立即重建菜单
  env = makeChrome({ uiLanguage: 'zh-CN' });
  loadWorker(env);
  env.listeners.installed.forEach((fn) => fn({ reason: 'install' }));
  await sleep(40);
  env.chrome.storage.sync.get = async () => ({ prefs: { language: 'en', updateCheck: 'off' } });
  env.listeners.changed.forEach((fn) =>
    fn({ prefs: { oldValue: { language: 'auto' }, newValue: { language: 'en' } } }, 'sync'));
  await sleep(40);
  ok(env.menus[0] && env.menus[0].title === 'Copy paper DOI (this page)',
    'storage 语言变化后菜单即时切英文');

  // 5. 非语言字段变化不重建菜单（避免无谓 removeAll）
  const beforeTitles = env.menus.map((m) => m.title).join('|');
  env.listeners.changed.forEach((fn) =>
    fn({ prefs: { oldValue: { language: 'en' }, newValue: { language: 'en' } } }, 'sync'));
  await sleep(30);
  ok(env.menus.map((m) => m.title).join('|') === beforeTitles, '语言未变化时不重建菜单');

  // 6. 并发复制 → 只创建一次离屏文档
  env = makeChrome({ uiLanguage: 'zh-CN' });
  loadWorker(env);
  env.listeners.command.forEach((fn) => fn('copy-doi'));
  env.listeners.command.forEach((fn) => fn('copy-doi'));
  await sleep(300);
  ok(env.stats.createDocCalls === 1,
    '并发两次复制只调用一次 createDocument（实际 ' + env.stats.createDocCalls + ' 次）');

  // 7. 清单缺 content_scripts → 后台仍能启动，且给出明确错误
  const broken = JSON.parse(JSON.stringify(manifest));
  broken.content_scripts = [];
  let loadError = null;
  let ctx = null;
  env = makeChrome({ uiLanguage: 'zh-CN', manifest: broken });
  try { ctx = loadWorker(env); } catch (e) { loadError = e; }
  ok(!loadError, '清单缺 content_scripts 时后台顶层不抛错');
  const len = ctx ? vm.runInContext('CONTENT_FILES.length', ctx) : -1;
  ok(len === 0, '清单缺 content_scripts 时 CONTENT_FILES 回退为空数组');
  let injectError = '';
  if (ctx) {
    await vm.runInContext(
      'ensureExtractor(1).then(function () { return ""; }, function (e) { return String(e && e.message || e); })',
      ctx
    ).then((msg) => { injectError = msg; });
  }
  ok(/清单缺少 content_scripts\[0\]\.js/.test(injectError),
    '注入前给出可读错误而不是 TypeError（' + injectError + '）');

  console.log('\n后台运行时验证：通过 ' + pass + ' / 失败 ' + fail);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERROR: ' + (e && e.stack || e));
  process.exit(2);
});
