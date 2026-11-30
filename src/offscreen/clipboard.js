/* 离屏文档的职责仅限剪贴板写入，不承载扩展主逻辑 */
'use strict';

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || msg.type !== 'DC_COPY') return;
  var ta = document.getElementById('text');
  ta.value = String(msg.text || '');
  ta.focus();
  ta.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* 某些平台不可用 */ }
  if (ok) { sendResponse({ ok: true }); return; }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(ta.value)
      .then(function () { sendResponse({ ok: true }); })
      .catch(function (e) { sendResponse({ ok: false, error: String(e) }); });
    return true;
  }
  sendResponse({ ok: false, error: 'document.execCommand("copy") 不可用' });
});
