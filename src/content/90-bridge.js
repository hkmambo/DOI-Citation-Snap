/* 90-bridge.js —— 内容脚本入口（ISOLATED world）
 * 只做三件事：响应消息、返回解析结果、上报徽章状态。
 * 不修改页面 DOM、不注入 MAIN world、不执行页面代码。
 */
(function (root) {
  'use strict';
  // 声明式注入 + scripting.executeScript 兜底注入可能同时发生，需幂等保护
  if (root.__citationSnapBridge) return;
  var DC = root.DoiCopier;
  if (!DC || !DC.Extractor || !DC.Readers || !DC.Storage) return;
  root.__citationSnapBridge = true;

  function safeSend(msg) {
    try {
      chrome.runtime.sendMessage(msg, function () {
        // 避免扩展重载时产生未处理的 lastError
        void (chrome.runtime && chrome.runtime.lastError);
      });
    } catch (e) { /* 扩展上下文已失效 */ }
  }

  function runExtract() {
    // 快捷键 / 右键菜单路径也要能渲染导入的 CSL，因此同步读取本地样式表
    return Promise.all([DC.Storage.loadConfig(), DC.Storage.loadCslStyles()])
      .then(function (both) {
        var cfg = both[0];
        var cslStyles = both[1];
        var host = (location.hostname || '').toLowerCase();
        var rule = DC.SiteRules.pickRule(host, cfg.rules);
        var snap = DC.Readers.snapshot(document, rule, { url: location.href });
        var result = DC.Extractor.extract(snap, {
          prefs: cfg.prefs, rules: cfg.rules, rule: rule, host: host
        });
        return {
          result: result,
          prefs: cfg.prefs,
          copies: {
            doi: result.data.doi || '',
            citation: DC.Formats.render(result.data, cfg.prefs.format, {
              etAl: cfg.prefs.etAl, cslStyles: cslStyles
            })
          }
        };
      });
  }

  chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'DC_PING') {
      sendResponse({ ok: true, version: DC.version });
      return;
    }
    if (msg.type === 'DC_EXTRACT') {
      runExtract()
        .then(function (payload) { sendResponse({ ok: true, payload: payload }); })
        .catch(function (e) { sendResponse({ ok: false, error: String((e && e.message) || e) }); });
      return true; // 异步 sendResponse
    }
  });

  // 自动识别：在白名单站点 document_idle 后跑一次，仅用于给工具栏加徽章
  DC.Storage.loadConfig().then(function (cfg) {
    if (cfg.prefs.autoBadge === false) return;
    var host = (location.hostname || '').toLowerCase();
    var rule = DC.SiteRules.pickRule(host, cfg.rules);
    var snap = DC.Readers.snapshot(document, rule, { url: location.href });
    var result = DC.Extractor.extract(snap, { prefs: cfg.prefs, rules: cfg.rules, rule: rule, host: host });
    safeSend({ type: 'DC_BADGE', doi: result.data.doi || '', found: !!result.data.doi });
  }).catch(function () { /* 徽章失败不影响主流程 */ });
})(typeof globalThis !== 'undefined' ? globalThis : this);
