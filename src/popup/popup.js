/* popup.js —— 一键提取 / 复制
 * 安全要点：所有来自页面的文本只用 textContent / value 写入，绝不拼 innerHTML。
 */
'use strict';

var DC = globalThis.DoiCopier;
var CONTENT_FILES = (chrome.runtime.getManifest().content_scripts || [])[0].js.slice();

var state = { tabId: null, payload: null, record: null, prefs: null, cslStyles: [] };

function $(id) { return document.getElementById(id); }

function showMsg(text, tone) {
  var el = $('msg');
  el.textContent = text;
  el.className = 'msg' + (tone === 'err' ? ' err' : '');
  el.hidden = false;
  $('card').hidden = true;
}

var toastTimer = null;
function toast(text, tone) {
  var el = $('toast');
  el.textContent = text;
  el.className = 'toast' + (tone ? ' ' + tone : '');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.hidden = true; }, 1800);
}

async function writeClipboard(text) {
  // clipboardWrite 权限 + 用户手势
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) { /* 回退到 execCommand */ }
  var ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.left = '-9999px';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  var ok = false;
  try { ok = document.execCommand('copy'); } catch (e2) { /* 忽略 */ }
  ta.remove();
  return ok;
}

async function ensureExtractor(tabId) {
  try {
    var pong = await chrome.tabs.sendMessage(tabId, { type: 'DC_PING' });
    if (pong && pong.ok) return;
  } catch (e) { /* 白名单外站点：按需注入 */ }
  await chrome.scripting.executeScript({
    target: { tabId: tabId },
    files: CONTENT_FILES,
    world: 'ISOLATED',
    injectImmediately: true
  });
}

/* 下拉框按「通用 / 化学 / 生命科学 / 医学 / 导入的 CSL」分组；
 * 导入样式保存在 storage.local，弹窗每次打开都重新读取，无需重载扩展。 */
function fillFormats() {
  var sel = $('fmt');
  sel.textContent = '';
  var list = DC.Formats.listFormats(state.cslStyles);
  var groups = {};
  list.forEach(function (f) { (groups[f.group] = groups[f.group] || []).push(f); });
  DC.Formats.GROUPS.forEach(function (g) {
    if (!groups[g] || !groups[g].length) return;
    var og = document.createElement('optgroup');
    og.label = g;
    groups[g].forEach(function (f) {
      var o = document.createElement('option');
      o.value = f.id;
      o.textContent = f.label;
      o.title = f.hint || '';
      og.appendChild(o);
    });
    sel.appendChild(og);
  });
  var target = DC.Formats.resolve(state.prefs.format, state.cslStyles);
  sel.value = target.id;
  if (state.prefs.format !== target.id) {
    state.prefs.format = target.id;
    DC.Storage.savePrefs(state.prefs).catch(function () {});
  }
  if (!sel._bound) {
    sel._bound = true;
    sel.addEventListener('change', function () {
      state.prefs.format = sel.value;
      updatePreview();
      DC.Storage.savePrefs(state.prefs).catch(function () {});
    });
  }
}

function updatePreview() {
  if (!state.record) return;
  var id = $('fmt').value;
  var target = DC.Formats.resolve(id, state.cslStyles);
  $('preview').value = DC.Formats.render(state.record, id, {
    etAl: state.prefs.etAl, cslStyles: state.cslStyles
  });
  var bits = [];
  if (target.kind === 'csl') {
    bits.push('导入的 CSL · 子集渲染：序号固定 1，斜体/粗体等富文本忽略');
    var w = (target.style && target.style.warnings) || [];
    if (w.length) bits.push('差异：' + w.slice(0, 3).join('；'));
  } else {
    var d = DC.Formats.FORMATS.filter(function (f) { return f.id === id; })[0];
    if (d) bits.push('内置格式 · ' + d.group);
  }
  if (target.warning) bits.push(target.warning);
  var hint = $('fmtHint');
  hint.textContent = bits.join('　·　');
  hint.className = 'fmt-hint' + (target.warning ? ' warn' : '');
  hint.hidden = bits.length === 0;
}

function setText(id, value) {
  var el = $(id);
  el.textContent = value || '—';
  el.title = value || '';
}

function render() {
  var payload = state.payload;
  var r = payload.result.data;
  state.record = r;

  $('doi').textContent = r.doi || '未识别';
  $('doi').title = r.doi || '';
  setText('fTitle', r.title);
  setText('fAuthors', r.authors.length
    ? r.authors.slice(0, 6).join('; ') + (r.authors.length > 6 ? ' 等' : '')
    : '');
  setText('fJournal', r.journal);
  setText('fYear', r.year);
  setText('fVolume', r.volume);
  setText('fIssue', r.issue);
  setText('fPages', r.pages);

  var c = payload.result.confidence;
  var bits = [
    '置信度 ' + c.label + ' (' + c.value.toFixed(2) + ')',
    '规则 ' + (payload.result.ruleId || '通用'),
    '命中层 ' + (payload.result.layerHits || []).join(' → ')
  ];
  var ev = $('evidence');
  ev.textContent = bits.join('　·　') + (c.value < 0.60 ? '　⚠ 建议人工核对' : '');
  ev.className = 'evidence' + (c.value < 0.60 ? ' warn' : '');

  $('host').textContent = payload.result.host || '';
  $('linkDoi').hidden = !r.doi;
  $('btnCopyDoi').disabled = !r.doi;

  $('msg').hidden = true;
  $('card').hidden = false;
  updatePreview();
}

async function init() {
  try {
    var cfg = await DC.Storage.loadConfig();
    state.prefs = cfg.prefs;
    state.cslStyles = await DC.Storage.loadCslStyles();
    fillFormats();

    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    var tab = tabs && tabs[0];
    if (!tab || tab.id == null) throw new Error('无法定位当前标签页');
    state.tabId = tab.id;

    await ensureExtractor(tab.id);
    var resp = await chrome.tabs.sendMessage(tab.id, { type: 'DC_EXTRACT' });
    if (!resp || !resp.ok) throw new Error((resp && resp.error) || '解析失败');
    state.payload = resp.payload;
    render();

    // 可选：Crossref 只补缺失字段；发送的是 DOI，不包含页面正文或浏览记录
    if (state.prefs.crossref && state.record.doi) {
      try {
        var en = await chrome.runtime.sendMessage({ type: 'DC_ENRICH', doi: state.record.doi });
        if (en && en.ok) {
          DC.Extractor.mergeMissing(state.record, en.fields, 'crossref');
          render();
        }
      } catch (e) { /* 补全失败不影响页面解析结果 */ }
    }
  } catch (e) {
    showMsg('读取失败：' + ((e && e.message) || e) +
      '\n\n若页面不在白名单内，请确认已点击扩展图标（activeTab 需用户手势）；\n也可在设置中添加该站点的规则。', 'err');
  }
}

$('btnCopyDoi').addEventListener('click', async function () {
  if (!state.record || !state.record.doi) return;
  var ok = await writeClipboard(state.record.doi);
  toast(ok ? 'DOI 已复制' : '复制失败，请手动选择文本', ok ? 'ok' : 'err');
});

$('btnCopyCitation').addEventListener('click', async function () {
  var text = $('preview').value;
  if (!text) return;
  var ok = await writeClipboard(text);
  toast(ok ? '引文已复制' : '复制失败，请手动选择文本', ok ? 'ok' : 'err');
});

$('btnOptions').addEventListener('click', function () { chrome.runtime.openOptionsPage(); });

$('linkDoi').addEventListener('click', function (e) {
  e.preventDefault();
  if (state.record && state.record.doi) {
    chrome.tabs.create({ url: 'https://doi.org/' + state.record.doi });
  }
});

chrome.storage.onChanged.addListener(function (changes, area) {
  // 设置页导入 / 删除 CSL 后立即刷新下拉框，无需重开弹窗
  if (area === 'local' && changes[DC.Storage.STYLE_KEY]) {
    DC.Storage.loadCslStyles().then(function (styles) {
      state.cslStyles = styles;
      fillFormats();
      updatePreview();
    }).catch(function () {});
    return;
  }
  if (area !== 'sync' || !changes.prefs || !changes.prefs.newValue) return;
  state.prefs = changes.prefs.newValue;
  var sel = $('fmt');
  if (sel && sel.value !== state.prefs.format) {
    sel.value = state.prefs.format;
    updatePreview();
  }
});

init();
