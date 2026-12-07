/* shared/update-check.js —— GitHub Release 版本检测（纯数据逻辑）
 *
 * 职责边界：
 *   - 只做版本比较、Release JSON 解析、下载链接白名单校验、缓存时效判定；
 *   - 不执行任何远程内容，不拼 HTML，不发网络请求（网络请求由 service worker 负责）；
 *   - 同一份文件可在浏览器扩展页加载，也可被 Node require 直接测试。
 *
 * 隐私：只访问固定的公开 API 地址；解析结果中的 body 仅作为纯文本展示。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  /* 仓库中文显示名为「DOI引文速取」；GitHub 仓库名只允许 ASCII，
   * 故网址 / API 使用 DOI-Citation-Snap，与安装包前缀保持一致。 */
  var REPO = 'hkmambo/DOI-Citation-Snap';
  var PRODUCT = 'DOI-Citation-Snap';
  var ASSET_NAME_RE = /^DOI-Citation-Snap_v\d+\.\d+\.\d+\.zip$/i;
  var API_URL = 'https://api.github.com/repos/' + REPO + '/releases/latest';
  var RELEASE_BASE = 'https://github.com/' + REPO + '/releases/';
  var DOWNLOAD_PREFIX = RELEASE_BASE + 'download/';
  var CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 自动检测每 6 小时最多请求一次
  var CACHE_KEY = 'update.cache';
  var IGNORED_KEY = 'update.ignored';
  var MODES = ['auto', 'manual', 'off'];
  var DEFAULT_MODE = 'auto';
  var MAX_NOTES = 1200;

  function normalizeVersion(v) {
    return String(v == null ? '' : v).trim().replace(/^v/i, '');
  }

  /* 安装包统一命名：DOI-Citation-Snap_v<版本号>.zip（tag 可带 v 前缀）。 */
  function assetName(v) { return PRODUCT + '_v' + normalizeVersion(v) + '.zip'; }

  /* 只比较 major.minor.patch 三段数字；pre-release 后缀不影响大小判断。
   * 无法解析时返回 [0,0,0]，确保不会误报「有新版本」。 */
  function versionParts(v) {
    var m = normalizeVersion(v).match(/^(\d+)\.(\d+)\.(\d+)/);
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  }

  function compareVersions(a, b) {
    var pa = versionParts(a), pb = versionParts(b);
    for (var i = 0; i < 3; i++) {
      if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
    }
    return 0;
  }

  /* 下载链接必须指向本仓库的 Release 附件，且不含查询串 / 片段。
   * 这是安全边界：API 返回的 URL 只作为数据，绝不无条件交给 UI。 */
  function safeDownloadUrl(url) {
    var s = String(url == null ? '' : url);
    if (s.indexOf(DOWNLOAD_PREFIX) !== 0) return '';
    if (/[\s?#]/.test(s)) return '';
    return s;
  }

  function parseRelease(json) {
    if (!json || typeof json !== 'object') return null;
    var tag = String(json.tag_name || '').trim();
    var version = normalizeVersion(tag);
    if (!tag || !/^\d+\.\d+\.\d+/.test(version)) return null; // 只接受稳定版本

    // 只认新命名的安装包：优先「本版本精确名」，其次同系列命名；
    // 旧包 doi-citation-copier*.zip 与任意外部 zip 一律忽略。
    var zip = null;
    var fallback = null;
    var expected = assetName(tag).toLowerCase();
    var assets = Array.isArray(json.assets) ? json.assets : [];
    for (var i = 0; i < assets.length; i++) {
      var a = assets[i] || {};
      var name = String(a.name || '');
      var url = safeDownloadUrl(a.browser_download_url);
      if (!url || !ASSET_NAME_RE.test(name)) continue;
      var entry = { name: name, url: url, size: Number(a.size) || 0 };
      if (name.toLowerCase() === expected) { zip = entry; break; }
      if (!fallback) fallback = entry;
    }
    if (!zip) zip = fallback;

    return {
      tag: tag,
      version: version,
      name: String(json.name || '').slice(0, 200),
      body: String(json.body || '').slice(0, MAX_NOTES),
      publishedAt: String(json.published_at || '').slice(0, 40),
      pageUrl: RELEASE_BASE + 'tag/' + tag,
      zip: zip
    };
  }

  function validMode(m) { return MODES.indexOf(m) !== -1; }

  /* auto：缓存过期才请求；manual：只由用户按钮触发；off：永不请求。 */
  function shouldCheck(mode, cached, now) {
    if (!validMode(mode) || mode !== 'auto') return false;
    if (!cached || !cached.checkedAt) return true;
    return (now == null ? Date.now() : now) - Number(cached.checkedAt) >= CACHE_TTL_MS;
  }

  function isNewer(release, current) {
    return !!release && compareVersions(release.version, current) > 0;
  }

  var api = {
    REPO: REPO,
    PRODUCT: PRODUCT,
    ASSET_NAME_RE: ASSET_NAME_RE,
    assetName: assetName,
    API_URL: API_URL,
    RELEASE_BASE: RELEASE_BASE,
    DOWNLOAD_PREFIX: DOWNLOAD_PREFIX,
    CACHE_TTL_MS: CACHE_TTL_MS,
    CACHE_KEY: CACHE_KEY,
    IGNORED_KEY: IGNORED_KEY,
    MODES: MODES,
    DEFAULT_MODE: DEFAULT_MODE,
    normalizeVersion: normalizeVersion,
    compareVersions: compareVersions,
    safeDownloadUrl: safeDownloadUrl,
    parseRelease: parseRelease,
    validMode: validMode,
    shouldCheck: shouldCheck,
    isNewer: isNewer
  };
  DC.UpdateCheck = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
