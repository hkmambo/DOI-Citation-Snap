/* service-worker.js —— MV3 事件驱动后台
 * 无持久后台页；只在 install / 命令 / 右键 / 消息事件中被唤醒。
 * 不使用 importScripts 加载远程代码，也不把主要逻辑放在 offscreen 文档中。
 */
'use strict';

// 本地共享模块（MV3 service worker 允许 importScripts 加载打包内的脚本，禁止远程）
importScripts('../shared/storage.js', '../shared/update-check.js', '../shared/i18n.js', '../shared/theme.js');

// 共享模块通过 importScripts 挂到 globalThis.DoiCopier；后台逻辑统一用 DC 别名。
// 必须位于 importScripts 之后：脚本执行前该命名空间还不存在（v1.3.1 曾因缺这行报 DC is not defined）。
var DC = globalThis.DoiCopier;

// 直接复用 manifest 中声明式 content_scripts 的 js 顺序，避免两处清单漂移。
// 清单结构被调整（content_scripts 为空、或首项没有 js 数组）时回退为空数组，
// 由 ensureExtractor 给出明确错误，而不是在后台顶层抛 TypeError 导致整个 SW 起不来。
var CONTENT_FILES = (function () {
  var scripts = chrome.runtime.getManifest().content_scripts;
  var first = scripts && scripts[0];
  return first && Array.isArray(first.js) ? first.js.slice() : [];
})();

var OFFSCREEN_URL = 'src/offscreen/clipboard.html';
var CROSSREF_ORIGIN = 'https://api.crossref.org/*';

/* ---------- 注入与提取 ---------- */
async function ensureExtractor(tabId) {
  if (!CONTENT_FILES.length) throw new Error('清单缺少 content_scripts[0].js，无法注入解析脚本');
  try {
    var pong = await chrome.tabs.sendMessage(tabId, { type: 'DC_PING' });
    if (pong && pong.ok) return;
  } catch (e) { /* 尚未注入 */ }
  // activeTab（用户手势）或 host_permissions 提供临时/持久的注入权限
  await chrome.scripting.executeScript({
    target: { tabId: tabId },
    files: CONTENT_FILES,
    world: 'ISOLATED',
    injectImmediately: true
  });
}

async function getPayload(tabId) {
  await ensureExtractor(tabId);
  var res = await chrome.tabs.sendMessage(tabId, { type: 'DC_EXTRACT' });
  if (!res || !res.ok) throw new Error((res && res.error) || '页面未返回解析结果');
  return res.payload;
}

/* ---------- 剪贴板：离屏文档（兼容 Chrome 116+；Chrome 157+ 可直接在 SW 调用 navigator.clipboard.writeText） ---------- */
// 并发保护：快捷键连按或右键连点会让两次调用都通过 getContexts 检查，
// 第二次 createDocument 会抛 "Only a single offscreen document may be created."。
// 用模块级 Promise 锁让并发调用共享同一次创建，创建结束（无论成败）立即释放。
var offscreenCreating = null;

function clearOffscreenLock() { offscreenCreating = null; }

async function ensureOffscreen() {
  var url = chrome.runtime.getURL(OFFSCREEN_URL);
  var contexts = await chrome.runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
    documentUrls: [url]
  });
  if (contexts && contexts.length) return;
  if (!offscreenCreating) {
    offscreenCreating = chrome.offscreen.createDocument({
      url: OFFSCREEN_URL,
      reasons: ['CLIPBOARD'],
      justification: '在快捷键或右键菜单触发时，把 DOI / 引文文本写入系统剪贴板'
    }).catch(function (e) {
      // 锁失效或浏览器侧已存在同文档时，把这条视为成功；后续 sendMessage 会验证可用性
      if (/single offscreen document/i.test(String((e && e.message) || e))) return;
      throw e;
    }).then(clearOffscreenLock, function (e) { clearOffscreenLock(); throw e; });
  }
  return offscreenCreating;
}

async function copyText(text) {
  await ensureOffscreen();
  return chrome.runtime.sendMessage({ type: 'DC_COPY', text: text });
}

function setBadge(tabId, text) {
  try {
    chrome.action.setBadgeText({ tabId: tabId, text: text });
    chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: text === '!' ? '#D93025' : '#1A73E8' });
  } catch (e) { /* 徽章属于增强反馈，失败不影响复制 */ }
}

async function copyFromTab(tabId, kind) {
  // 「每次使用前」的非打扰路径：快捷键 / 右键复制时顺带刷新缓存，
  // 只在后台写 storage.local，不弹提示；下次打开弹窗即可看到结果。
  // 检测与复制并行启动，不占用用户等待；复制完成后再给它最多 5 秒收尾窗口，
  // 避免 MV3 service worker 在事件结束后立即闲置回收、把未完成的 fetch 掐断。
  var bgCheck = backgroundCheck().catch(function () {});
  var payload = await getPayload(tabId);
  var text = kind === 'doi' ? payload.copies.doi : payload.copies.citation;
  if (!text) { setBadge(tabId, '!'); return; }
  try {
    var r = await copyText(text);
    setBadge(tabId, r && r.ok ? '✓' : '!');
  } catch (e) {
    setBadge(tabId, '!');
    return;
  }
  setTimeout(function () {
    try { chrome.action.setBadgeText({ tabId: tabId, text: '' }); } catch (e2) {}
  }, 1800);
  await withTimeout(bgCheck, 5000);
}

/* 给后台附带任务一段存活窗口：只等最多 ms 毫秒，不阻塞已经完成的复制流程。 */
function withTimeout(promise, ms) {
  return new Promise(function (resolve) {
    var settled = false;
    var timer = setTimeout(function () { if (!settled) { settled = true; resolve(); } }, ms);
    function done() { if (!settled) { settled = true; clearTimeout(timer); resolve(); } }
    Promise.resolve(promise).then(done, done);
  });
}

/* ---------- 可选：Crossref 元数据补全（仅在用户开启并授予可选主机权限后） ---------- */
async function enrichFromCrossref(doi) {
  var granted = await chrome.permissions.contains({ origins: [CROSSREF_ORIGIN] });
  if (!granted) throw new Error('Crossref 主机权限尚未授予');
  var res = await fetch('https://api.crossref.org/works/' + encodeURIComponent(doi), {
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) throw new Error('Crossref HTTP ' + res.status);
  var json = await res.json();
  var m = json.message || {};
  var fields = {};
  if (m.title && m.title[0]) fields.title = m.title[0];
  if (Array.isArray(m.author)) {
    fields.authors = m.author.map(function (a) {
      return [a.family, a.given].filter(Boolean).join(', ');
    }).filter(Boolean);
  }
  if (m['container-title'] && m['container-title'][0]) fields.journal = m['container-title'][0];
  var dp = m.issued && m.issued['date-parts'] && m.issued['date-parts'][0];
  if (dp && dp[0]) fields.year = String(dp[0]);
  if (m.volume) fields.volume = String(m.volume);
  if (m.issue) fields.issue = String(m.issue);
  if (m.page) fields.pages = String(m.page).replace(/-/g, '–');
  if (m.DOI) fields.doi = String(m.DOI);
  if (m.URL) fields.url = String(m.URL);
  return fields;
}

/* ---------- 新版本检测（v1.2.0） ----------
 * 只读取固定的公开 GitHub API；不发送页面内容 / DOI / 身份信息。
 * 下载链接由 UI 用原生 <a> 触发浏览器下载，扩展不申请 downloads 权限，
 * 也不下载或执行任何脚本。
 */
async function checkUpdate(force) {
  var U = DC.UpdateCheck;
  var current = chrome.runtime.getManifest().version;
  var ignored = await DC.Storage.readIgnoredVersions();
  var cached = await DC.Storage.readUpdateCache();

  var items = await chrome.storage.sync.get('prefs');
  var mode = (items && items.prefs && U.validMode(items.prefs.updateCheck))
    ? items.prefs.updateCheck : U.DEFAULT_MODE;

  function result(release, fromCache) {
    return {
      ok: true, cached: !!fromCache, mode: mode, current: current,
      latest: release || null,
      hasUpdate: !!(release && U.isNewer(release, current) && ignored.indexOf(release.version) === -1)
    };
  }

  if (!force && !U.shouldCheck(mode, cached)) return result(cached && cached.release, true);

  try {
    var res = await fetch(U.API_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'CitationSnap/' + current },
      cache: 'no-store'
    });
    if (!res.ok) throw new Error('GitHub HTTP ' + res.status);
    var release = U.parseRelease(await res.json());
    if (!release) throw new Error('Release 数据格式不正确');
    await DC.Storage.writeUpdateCache({ checkedAt: Date.now(), release: release, error: '' });
    return result(release, false);
  } catch (e) {
    var r = result(cached && cached.release, true);
    r.ok = false;
    r.error = '检查更新失败：' + ((e && e.message) || e);
    return r;
  }
}

function backgroundCheck() {
  // 失败静默（由调用方 catch）；模式为 off / manual 时不发任何请求。
  // 返回 Promise：调用方可决定给它多少收尾时间。
  return chrome.storage.sync.get('prefs').then(function (items) {
    if (items && items.prefs && items.prefs.updateCheck === 'auto') return checkUpdate(false);
  });
}

/* ---------- 右键菜单（文案跟随界面语言） ---------- */
var MENU_ITEMS = [
  { id: 'dc-copy-doi', key: 'menuCopyDoi' },
  { id: 'dc-copy-citation', key: 'menuCopyCitation' }
];

/* service worker 没有页面上下文：跟随系统时用浏览器 UI 语言代替 navigator.languages，
 * 手动语言偏好优先。文案查共享语言包，不在这里硬编码。 */
function menuLocale(prefsLanguage) {
  return DC.I18n.resolve(prefsLanguage, { language: chrome.i18n.getUILanguage() });
}

function buildContextMenus(locale) {
  chrome.contextMenus.removeAll(function () {
    MENU_ITEMS.forEach(function (item) {
      chrome.contextMenus.create({
        id: item.id,
        title: DC.I18n.translate(locale, item.key),
        contexts: ['page']
      });
    });
  });
}

async function syncContextMenus() {
  var locale;
  try {
    var items = await chrome.storage.sync.get('prefs');
    locale = menuLocale(items && items.prefs && items.prefs.language);
  } catch (e) {
    locale = menuLocale('auto');
  }
  buildContextMenus(locale);
}

/* ---------- 事件注册 ---------- */
chrome.runtime.onInstalled.addListener(function () {
  syncContextMenus().catch(function (e) { console.warn('[CitationSnap] menu sync failed:', e); });
});

// 设置页切换界面语言后，右键菜单立即跟着变（storage 事件会唤醒 service worker）
chrome.storage.onChanged.addListener(function (changes, area) {
  if (area !== 'sync' || !changes.prefs) return;
  var before = changes.prefs.oldValue ? changes.prefs.oldValue.language : undefined;
  var after = changes.prefs.newValue ? changes.prefs.newValue.language : undefined;
  if (before === after) return;
  syncContextMenus().catch(function (e) { console.warn('[CitationSnap] menu sync failed:', e); });
});

chrome.commands.onCommand.addListener(function (command) {
  var kind = command === 'copy-doi' ? 'doi' : (command === 'copy-citation' ? 'citation' : null);
  if (!kind) return;
  chrome.tabs.query({ active: true, currentWindow: true }).then(function (tabs) {
    if (tabs && tabs[0]) return copyFromTab(tabs[0].id, kind);
  }).catch(function (e) { console.warn('[CitationSnap] command failed:', e); });
});

chrome.contextMenus.onClicked.addListener(function (info, tab) {
  if (!tab || tab.id == null) return;
  var kind = info.menuItemId === 'dc-copy-doi' ? 'doi' : 'citation';
  copyFromTab(tab.id, kind).catch(function (e) { console.warn('[CitationSnap] menu failed:', e); });
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'DC_BADGE') {
    var tabId = sender && sender.tab && sender.tab.id;
    if (tabId != null) setBadge(tabId, msg.found ? 'DOI' : '');
    return;
  }
  if (msg.type === 'DC_ENRICH') {
    enrichFromCrossref(msg.doi)
      .then(function (fields) { sendResponse({ ok: true, fields: fields }); })
      .catch(function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); });
    return true; // 异步 sendResponse
  }
  if (msg.type === 'DC_CHECK_UPDATE') {
    checkUpdate(!!msg.force)
      .then(sendResponse)
      .catch(function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); });
    return true;
  }
  if (msg.type === 'DC_IGNORE_VERSION') {
    DC.Storage.addIgnoredVersion(msg.version)
      .then(function (list) { sendResponse({ ok: true, ignored: list }); })
      .catch(function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); });
    return true;
  }
  if (msg.type === 'DC_CLEAR_IGNORED') {
    DC.Storage.clearIgnoredVersions()
      .then(function () { return checkUpdate(false); })
      .then(sendResponse)
      .catch(function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); });
    return true;
  }
});
