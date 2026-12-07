/* popup.js —— 一键提取 / 复制
 * 安全要点：所有来自页面的文本只用 textContent / value 写入，绝不拼 innerHTML。
 */
'use strict';

/* 桌面 action popup 的首帧视口可能只有约 190px，部分 Chromium 版本会在
 * CSS 布局之后才取样 body 尺寸来定宽。这里用行内样式再锁一次：CSS 负责首帧，
 * 行内样式负责兜底且优先级最高。宽度判据只用输入方式与物理屏幕，不看视口宽度，
 * 避免「窄视口 → 交还 100% → 锁死」的自锁。触屏设备交还浏览器外壳给定的宽度。
 */
(function lockPopupWidth() {
  var coarse = !!(window.matchMedia &&
    window.matchMedia('(pointer: coarse) and (hover: none)').matches);
  var smallScreen = !!(window.screen && window.screen.width > 0 &&
    window.screen.width <= 500 && window.innerWidth <= 500);
  /* 触屏笔记本 / Windows 平板也会报 coarse，但物理屏幕很大；只认小屏设备，
     否则桌面会被误判成手机而再次退回视口宽度。 */
  var mobile = smallScreen || (coarse && window.screen && window.screen.width <= 500);
  var width = mobile ? '100%' : '480px';
  var minimum = mobile ? '0' : '480px';
  var maximum = mobile ? '100%' : '480px';
  var root = document.documentElement;
  root.style.width = width;
  root.style.minWidth = minimum;
  root.style.maxWidth = maximum;
  if (document.body) {
    document.body.style.width = width;
    document.body.style.minWidth = minimum;
    document.body.style.maxWidth = maximum;
  }
})();

var DC = globalThis.DoiCopier;
var I = DC.I18n;
var CONTENT_FILES = (chrome.runtime.getManifest().content_scripts || [])[0].js.slice();

var state = { tabId: null, payload: null, record: null, prefs: null, cslStyles: [] };

function $(id) { return document.getElementById(id); }
function applyLanguage() {
  var locale = I.resolve(state.prefs && state.prefs.language, navigator);
  I.setLocale(locale);
  I.applyStatic(document, locale);
  if (state.record) updatePreview();
}

function applyTheme() {
  DC.Theme.applyTheme(document, state.prefs && state.prefs.theme);
}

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
    og.label = I.groupLabel(g);
    groups[g].forEach(function (f) {
      var o = document.createElement('option');
      o.value = f.id;
      o.textContent = I.formatLabel(f.label);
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
    bits.push(I.t('cslHint'));
    var w = (target.style && target.style.warnings) || [];
    if (w.length) bits.push(I.t('diff', { items: w.slice(0, 3).join('；') }));
  } else {
    var d = DC.Formats.FORMATS.filter(function (f) { return f.id === id; })[0];
    if (d) bits.push(I.t('builtinFormat', { group: d.group }));
  }
  if (target.warning) bits.push(I.warningText(target.warning));
  var hint = $('fmtHint');
  hint.textContent = bits.join('　·　');
  hint.className = 'fmt-hint' + (target.warning ? ' warn' : '');
  hint.hidden = bits.length === 0;
}

/* ---------- 新版本提示（v1.2.0） ----------
 * 两步流程：先询问「是否下载」，用户确认后才出现真正的下载按钮。
 * 下载由原生 <a> 触发浏览器行为；扩展不读取下载内容、不执行任何文件。
 */
function hideUpdate() { $('updatePanel').hidden = true; }

function renderUpdate(r, manual) {
  if (!r) return;
  if (r.ok && r.hasUpdate && r.latest) {
    var rel = r.latest;
    $('updateVersion').textContent = rel.tag;
    $('updateCurrent').textContent = I.t('currentVersion', { version: r.current });
    $('updateAsk').textContent = I.t('updateAsk');
    $('updateNotes').textContent = rel.body || I.t('noReleaseNotes');
    $('linkRelease').href = rel.pageUrl;
    if (rel.zip) {
      $('linkDownload').href = rel.zip.url;
      $('linkDownload').download = rel.zip.name;
      $('linkDownload').textContent = I.t('downloadZip') + ' · ' + rel.zip.name;
      $('linkDownload').hidden = false;
    } else {
      $('linkDownload').removeAttribute('download');
      $('linkDownload').hidden = true;
    }
    $('updateStep1').hidden = false;
    $('updateStep2').hidden = true;
    $('updatePanel').hidden = false;
    return;
  }
  hideUpdate();
  if (manual) toast(r.ok ? I.t('upToDate') : (r.error || I.t('checkFailed')), r.ok ? 'ok' : 'err');
}

async function runUpdateCheck(force, manual) {
  try {
    renderUpdate(await chrome.runtime.sendMessage({ type: 'DC_CHECK_UPDATE', force: !!force }), manual);
  } catch (e) {
    if (manual) toast(I.t('updateCheckFail', { msg: (e && e.message) || e }), 'err');
  }
}

function setText(id, value) {
  var el = $(id);
  el.textContent = value || '';
  el.title = value || '';
  el.classList.toggle('is-empty', !value);
}

function render() {
  var payload = state.payload;
  var r = payload.result.data;
  state.record = r;

  $('doi').textContent = r.doi || '';
  $('doi').title = r.doi || '';
  $('doi').classList.toggle('is-empty', !r.doi);
  setText('fTitle', r.title);
  setText('fAuthors', r.authors.length
    ? r.authors.slice(0, 6).join('; ') + (r.authors.length > 6 ? (I.getLocale() === 'zh' ? ' 等' : ' et al.') : '')
    : '');
  setText('fJournal', r.journal);
  setText('fYear', r.year);
  setText('fVolume', r.volume);
  setText('fIssue', r.issue);
  setText('fPages', r.pages);

  var c = payload.result.confidence;
  var bits = [
    I.t('confidence', { label: c.label, value: c.value.toFixed(2) }),
    I.t('ruleLabel', { rule: payload.result.ruleId || I.t('generic') }),
    I.t('layers', { layers: (payload.result.layerHits || []).join(' → ') })
  ];
  var ev = $('evidence');
  ev.textContent = bits.join('　·　') + (c.value < 0.60 ? '　' + I.t('verifyWarn') : '');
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
    applyTheme();
    applyLanguage();
    state.cslStyles = await DC.Storage.loadCslStyles();
    fillFormats();

    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    var tab = tabs && tabs[0];
    if (!tab || tab.id == null) throw new Error(I.getLocale() === 'zh' ? '无法定位当前标签页' : 'Cannot locate the active tab');
    state.tabId = tab.id;

    await ensureExtractor(tab.id);
    var resp = await chrome.tabs.sendMessage(tab.id, { type: 'DC_EXTRACT' });
    if (!resp || !resp.ok) throw new Error((resp && resp.error) || (I.getLocale() === 'zh' ? '解析失败' : 'Extraction failed'));
    state.payload = resp.payload;
    render();

    // 自动检测：每次打开弹窗触发，后台按 6 小时缓存节流，失败静默
    if (state.prefs.updateCheck === 'auto') runUpdateCheck(false, false);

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
    showMsg(I.t('readFail', { msg: (e && e.message) || e }), 'err');
  }
}

$('btnCopyDoi').addEventListener('click', async function () {
  if (!state.record || !state.record.doi) return;
  var ok = await writeClipboard(state.record.doi);
  toast(ok ? I.t('copyDoiOk') : I.t('copyFail'), ok ? 'ok' : 'err');
});

$('btnCopyCitation').addEventListener('click', async function () {
  var text = $('preview').value;
  if (!text) return;
  var ok = await writeClipboard(text);
  toast(ok ? I.t('copyCitationOk') : I.t('copyFail'), ok ? 'ok' : 'err');
});

$('btnOptions').addEventListener('click', function () { chrome.runtime.openOptionsPage(); });

$('btnCheckUpdate').addEventListener('click', function () { runUpdateCheck(true, true); });

$('btnUpdateYes').addEventListener('click', function () {
  $('updateStep1').hidden = true;
  $('updateStep2').hidden = false;
});

$('btnUpdateNo').addEventListener('click', async function () {
  var v = $('updateVersion').textContent;
  try { await chrome.runtime.sendMessage({ type: 'DC_IGNORE_VERSION', version: v }); }
  catch (e) { /* 忽略失败不影响本次关闭提示 */ }
  hideUpdate();
  toast(I.t('ignoredVersion', { v: v }));
});

$('btnUpdateCancel').addEventListener('click', function () {
  $('updateStep2').hidden = true;
  $('updateStep1').hidden = false;
});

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
  var before = I.getLocale();
  applyTheme();
  applyLanguage();
  if (before !== I.getLocale()) fillFormats();
  var sel = $('fmt');
  if (sel && sel.value !== state.prefs.format) {
    sel.value = state.prefs.format;
    updatePreview();
  }
});

init();
