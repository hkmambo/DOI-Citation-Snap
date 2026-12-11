/* popup.js —— 一键提取 / 复制
 * 安全要点：所有来自页面的文本只用 textContent / value / dataset 写入，
 * 绝不拼 innerHTML；图标走页面内的 <symbol> 雪碧，切换状态只换 <use href>。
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
     否则桌面会被误判成手机而再次退回视口宽度。第三项兜底：部分移动外壳把
     screen.width 报成物理像素（如 1080），前两项都不命中，行内就会锁死 480px，
     与已交还 100% 的 CSS 冲突并横向溢出；此时用视口宽度再判一次。 */
  var mobile = smallScreen ||
    (coarse && window.screen && window.screen.width <= 500) ||
    (coarse && window.innerWidth <= 480);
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

/* 双平台判据：不用视口宽度媒体查询（桌面 popup 首帧视口约 190px，一旦按
 * max-width 命中就会把宽度交还窄视口而自锁），也不用 UA / 平台分支。
 * 只在「纯触屏 + 无悬停 + 视口 ≤ 469」时给 <html> 加 is-phone，CSS 用
 * html.is-phone .xxx 覆盖；桌面鼠标环境 coarse=false，480px 版式完全不动。
 * 类加在 documentElement 上，script 在 body 末尾，DOM 已就绪。 */
function syncPhoneClass() {
  var touchOnly = !!(window.matchMedia &&
    window.matchMedia('(pointer: coarse) and (hover: none)').matches);
  var on = touchOnly && window.innerWidth <= 469;
  document.documentElement.classList.toggle('is-phone', on);
  return on;
}
syncPhoneClass();

var DC = globalThis.DoiCopier;
var I = DC.I18n;
/* 清单结构被调整（content_scripts 为空、或首项没有 js 数组）时回退为空数组，
 * 由 ensureExtractor 给出明确错误，而不是在脚本顶层抛 TypeError 使弹窗整页空白。 */
var CONTENT_FILES = (function () {
  var scripts = chrome.runtime.getManifest().content_scripts;
  var first = scripts && scripts[0];
  return first && Array.isArray(first.js) ? first.js.slice() : [];
})();

var state = { tabId: null, payload: null, record: null, prefs: null, cslStyles: [] };

/* 8 个字段：key（data-key）→ 标签的 i18n 键。标签文本由 data-i18n 静态写入，
 * 这份映射只用来拼「复制 <字段名>」的 aria-label 与提示。 */
var FIELDS = {
  doi: 'doi',
  title: 'titleLabel',
  authors: 'authorsLabel',
  journal: 'journalLabel',
  year: 'yearLabel',
  volume: 'volumeLabel',
  issue: 'issueLabel',
  pages: 'pagesLabel'
};
var FIELD_ID = {
  doi: 'doi', title: 'fTitle', authors: 'fAuthors', journal: 'fJournal',
  year: 'fYear', volume: 'fVolume', issue: 'fIssue', pages: 'fPages'
};

/* 10-model.js 的 score() 以中文给出档位名（未识别/完整/可用/部分/片段），
 * 这里只做界面层映射，不改提炼逻辑。 */
var TIER_KEY = {
  '完整': 'tierFull', '可用': 'tierUsable', '部分': 'tierPartial',
  '片段': 'tierFragment', '未识别': 'tierNone'
};

function $(id) { return document.getElementById(id); }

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
  if (!CONTENT_FILES.length) throw new Error('清单缺少 content_scripts[0].js，无法注入解析脚本');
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

/* ---------- 图标：页面里的 <symbol> 雪碧 ---------- */
var SVG_NS = 'http://www.w3.org/2000/svg';
function icon(name) {
  var svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ic');
  svg.setAttribute('aria-hidden', 'true');
  var use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.appendChild(use);
  return svg;
}

/* ---------- 可拖拽只读框：自动高度 ----------
 * 默认高度 = scrollHeight；用户拖过 resize 手柄后打 data-user-resized 标记，
 * 之后不再回弹。内容变了（切格式 / 切语言 / Crossref 补全）时走 ensureFit：
 * 装得下就保留用户高度，装不下就放弃标记重新贴合全文 —— 既不裁字也不留死白。
 */
function autosize(el) {
  if (el.dataset.userResized === '1') return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
}
function allTextareas() {
  return Array.prototype.slice.call(document.querySelectorAll('.ta-auto'));
}
function autosizeAll() {
  /* 卡片还 hidden 时元素没有布局盒，scrollHeight 恒为 0，会把高度算成 0 */
  if ($('card').hidden) return;
  allTextareas().forEach(autosize);
}
function ensureFit(el) {
  if (!el) return;
  if (el.dataset.userResized === '1') {
    if (el.scrollHeight <= el.clientHeight) return;
    delete el.dataset.userResized;
  }
  autosize(el);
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
  var pv = $('preview');
  pv.value = DC.Formats.render(state.record, id, {
    etAl: state.prefs.etAl, cslStyles: state.cslStyles
  });
  $('btnCopyCitation').disabled = !pv.value;

  var bits = [];
  /* 内置格式不再报「内置格式 · 通用」这类说明性文字：用户不需要知道格式来自哪一组，
     只有导入的 CSL（子集渲染 / 差异）与真正的字段告警才需要一行提示。 */
  if (target.kind === 'csl') {
    bits.push(I.t('cslHint'));
    var w = (target.style && target.style.warnings) || [];
    if (w.length) bits.push(I.t('diff', { items: w.slice(0, 3).join('；') }));
  }
  if (target.warning) bits.push(I.warningText(target.warning));
  var hint = $('fmtHint');
  hint.textContent = bits.join('　·　');
  hint.className = 'fmt-hint' + (target.warning ? ' warn' : '');
  hint.hidden = bits.length === 0;

  /* 换格式 = 换内容：引文槽重新贴合新全文 */
  ensureFit(pv);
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

/* ---------- 置信度：四档 ----------
 * 颜色按 10-model.js 的同一套阈值（0.85 / 0.60 / 0.30，左闭右开）；
 * 「片段」(有字段但 < 0.30) 与「未识别」同为中性灰，但档位名仍照实显示。 */
function tierOf(value, hasAny) {
  if (!hasAny) return 'N';
  if (value >= 0.85) return 'H';
  if (value >= 0.60) return 'M';
  if (value >= 0.30) return 'L';
  return 'N';
}
function tierColor(t) {
  return t === 'H' ? 'var(--moss)' : t === 'M' ? 'var(--ochre)' : t === 'L' ? 'var(--crimson)' : 'var(--ink-faint)';
}
function tierWash(t) {
  return t === 'H' ? 'var(--moss-wash)' : t === 'M' ? 'var(--ochre-wash)' : t === 'L' ? 'var(--crimson-wash)' : 'var(--surface-sunk)';
}
function tierName(label) {
  var k = TIER_KEY[label];
  return k ? I.t(k) : label;
}

/* 置信度面板：结构与文案完全由 DOM API 组装，不拼 HTML 字符串 */
function buildPanel() {
  var panel = $('confPanel');
  panel.textContent = '';
  if (!state.payload) return;
  var r = state.payload.result;
  var c = r.confidence;
  var tier = tierOf(c.value, !!(state.record && (state.record.doi || state.record.title)));

  var head = document.createElement('div');
  head.className = 'panel-head';
  var num = document.createElement('span');
  num.className = 'panel-val';
  num.textContent = c.value.toFixed(2);
  var dot = document.createElement('span');
  dot.className = 'panel-dot';
  dot.setAttribute('aria-hidden', 'true');
  var tierEl = document.createElement('span');
  tierEl.className = 'panel-tier';
  if (tier === 'L' || tier === 'N') tierEl.appendChild(icon('warn'));
  var txt = document.createElement('span');
  txt.textContent = tierName(c.label);
  tierEl.appendChild(txt);
  if (tier === 'L' || tier === 'N') {
    var warnSr = document.createElement('span');
    warnSr.className = 'sr';
    warnSr.textContent = I.t('manualCheck');
    tierEl.appendChild(warnSr);
  }
  head.appendChild(num);
  head.appendChild(dot);
  head.appendChild(tierEl);
  panel.appendChild(head);

  panel.appendChild(kvRow(I.t('ruleKey'), r.ruleId || I.t('generic')));
  panel.appendChild(kvRow(I.t('layersKey'), (r.layerHits || []).join(' → ') || '—'));
}

function kvRow(k, v) {
  var g = document.createElement('div');
  g.className = 'panel-kv';
  var kk = document.createElement('span');
  kk.className = 'panel-k';
  kk.textContent = k;
  var vv = document.createElement('span');
  vv.className = 'panel-v';
  vv.textContent = v;
  g.appendChild(kk);
  g.appendChild(vv);
  return g;
}

function panelOpen() { return $('light').getAttribute('aria-expanded') === 'true'; }

function openPanel() {
  buildPanel();
  $('confPanel').hidden = false;
  $('light').setAttribute('aria-expanded', 'true');
}

function closePanel() {
  $('confPanel').hidden = true;
  $('confPanel').textContent = '';
  $('light').setAttribute('aria-expanded', 'false');
}

/* ---------- 文案：静态走 applyStatic，动态（含页面数值）在这里刷新 ---------- */
function refreshAria() {
  var btns = document.querySelectorAll('#rows [data-copy]');
  for (var i = 0; i < btns.length; i++) {
    var key = btns[i].dataset.key;
    if (FIELDS[key]) btns[i].setAttribute('aria-label', I.t('copyField', { label: I.t(FIELDS[key]) }));
  }
  /* 页脚两颗图标只隔 2px，提示挂在图标组上，文案换语言时要一起换 */
  var acts = document.querySelector('.ft-actions');
  if (acts) {
    acts.setAttribute('data-tip-doi', I.t('openDoi'));
    acts.setAttribute('data-tip-check', I.t('checkUpdate'));
  }
  $('btnOptions').setAttribute('data-tip', I.t('settings'));
  $('btnCopyCitation').setAttribute('data-tip', I.t('copyField', { label: I.t('citationSection') }));

  if (!state.payload) return;
  var c = state.payload.result.confidence;
  var tier = tierName(c.label);
  var vars = { value: c.value.toFixed(2), tier: tier };
  $('light').setAttribute('aria-label', I.t('lightOpen', vars));
  $('light').setAttribute('data-tip', I.t('tipConfidence', vars));
  if (panelOpen()) buildPanel();
}

function applyLanguage() {
  var locale = I.resolve(state.prefs && state.prefs.language, navigator);
  I.setLocale(locale);
  I.applyStatic(document, locale);
  refreshAria();
  /* 语言会改标签宽度（en 的合并行标签列为 50px），先重判窄屏类再重绘 */
  syncPhoneClass();
  /* 语言会影响作者后缀（等 / et al.）与标签宽度，重绘一次并重新贴合高度 */
  if (state.payload) render();
}

/* ---------- 8 个字段 ---------- */
function authorsText(r) {
  if (!r.authors || !r.authors.length) return '';
  var tail = r.authors.length > 6 ? (I.getLocale() === 'zh' ? ' 等' : ' et al.') : '';
  return r.authors.slice(0, 6).join('; ') + tail;
}

/* 值一律写 value / textContent，空值给占位符与弱化色 */
function setField(key, value) {
  var el = $(FIELD_ID[key]);
  if (el) {
    if (el.tagName === 'TEXTAREA') {
      el.value = value || '';
      el.placeholder = '—';
    } else {
      el.textContent = value || '—';
    }
    el.classList.toggle('val--empty', !value);
  }
  var btn = document.querySelector('#rows [data-copy][data-key="' + key + '"]');
  if (btn) {
    btn.dataset.value = value || '';
    btn.disabled = !value;
  }
}

function render() {
  var payload = state.payload;
  var r = payload.result.data;
  state.record = r;

  /* 先让卡片可见：hidden 容器里的 textarea 没有布局盒，量不到真实高度 */
  $('msg').hidden = true;
  $('card').hidden = false;

  setField('doi', r.doi || '');
  setField('title', r.title || '');
  setField('authors', authorsText(r));
  setField('journal', r.journal || '');
  setField('year', r.year || '');
  setField('volume', r.volume || '');
  setField('issue', r.issue || '');
  setField('pages', r.pages || '');

  var c = payload.result.confidence;
  var tier = tierOf(c.value, !!(r.doi || r.title));
  var app = $('app');
  app.style.setProperty('--tier', tierColor(tier));
  app.style.setProperty('--tier-wash', tierWash(tier));

  /* 置信度的一句话摘要：视觉上已收进面板，这里保留给读屏 */
  var bits = [
    I.t('confidence', { label: tierName(c.label), value: c.value.toFixed(2) }),
    I.t('ruleLabel', { rule: payload.result.ruleId || I.t('generic') }),
    I.t('layers', { layers: (payload.result.layerHits || []).join(' → ') })
  ];
  $('evidence').textContent = bits.join('　·　') +
    (c.value < 0.60 ? '　' + I.t('verifyWarn') : '');

  $('host').textContent = payload.result.host || '';
  $('linkDoi').hidden = !r.doi;

  updatePreview();
  autosizeAll();
  refreshAria();
  if (panelOpen()) buildPanel();
}

async function init() {
  try {
    var cfg = await DC.Storage.loadConfig();
    state.prefs = cfg.prefs;
    applyTheme();
    applyLanguage();
    state.cslStyles = await DC.Storage.loadCslStyles();
    fillFormats();
    $('ver').textContent = 'v' + chrome.runtime.getManifest().version;

    var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    var tab = tabs && tabs[0];
    if (!tab || tab.id == null) throw new Error(I.getLocale() === 'zh' ? '无法定位当前标签页' : 'Cannot locate the active tab');
    state.tabId = tab.id;

    await ensureExtractor(tab.id);
    var resp = await chrome.tabs.sendMessage(tab.id, { type: 'DC_EXTRACT' });
    if (!resp || !resp.ok) throw new Error((resp && resp.error) || (I.getLocale() === 'zh' ? '解析失败' : 'Extraction failed'));
    state.payload = resp.payload;
    render();

    /* 字体就绪后再贴合一次，避免字体回退把行高算短 */
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(autosizeAll).catch(function () {});
    }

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

/* ---------- 复制：图标闪一下 + 轻提示 ---------- */
function flash(btn, ok) {
  if (!btn || btn.dataset.busy) return;
  var use = btn.querySelector('use');
  btn.dataset.busy = '1';
  btn.dataset.state = ok ? 'done' : 'fail';
  if (use) use.setAttribute('href', ok ? '#i-done' : '#i-fail');
  setTimeout(function () {
    if (use) use.setAttribute('href', '#i-copy');
    delete btn.dataset.state;
    delete btn.dataset.busy;
  }, 800);
}

async function copyWith(text, btn, okText) {
  if (!text) return;
  var ok = await writeClipboard(text);
  flash(btn, ok);
  toast(ok ? okText : I.t('copyFail'), ok ? 'ok' : 'err');
}

/* 8 个字段行共用一个委托监听：按钮的当前值存在 dataset.value 上 */
$('rows').addEventListener('click', function (e) {
  var btn = e.target.closest && e.target.closest('[data-copy]');
  if (!btn || btn.disabled) return;
  var label = I.t(FIELDS[btn.dataset.key] || 'doi');
  copyWith(btn.dataset.value || '', btn, I.t('copyFieldOk', { label: label }));
});

$('btnCopyCitation').addEventListener('click', function () {
  copyWith($('preview').value, this, I.t('copyCitationOk'));
});

/* ---------- 置信度灯：展开 / 收起，ESC 关闭 ---------- */
$('light').addEventListener('click', function () {
  if (panelOpen()) closePanel(); else openPanel();
});

document.addEventListener('keydown', function (e) {
  if (e.key === 'Escape' && panelOpen()) closePanel();
});

/* mousedown 期间挂 .is-dragging：矮框上只靠 :hover，指针一出框手柄就消失 */
var dragTa = null;
document.addEventListener('mousedown', function (e) {
  var t = e.target;
  if (t && t.tagName === 'TEXTAREA' && t.classList.contains('ta-auto')) {
    t.classList.add('is-dragging');
    dragTa = { el: t, h: t.offsetHeight };
  } else {
    dragTa = null;
  }
});

function endDrag() {
  if (!dragTa) return;
  var el = dragTa.el;
  el.classList.remove('is-dragging');
  if (Math.abs(el.offsetHeight - dragTa.h) > 1) el.dataset.userResized = '1';
  dragTa = null;
}
document.addEventListener('mouseup', endDrag);
window.addEventListener('pointerup', endDrag);

/* 视口变化（旋转 / 分屏 / 外壳宽度变化）：先重判窄屏类让 CSS 重新布局，
 * 再重贴合只读框高度。autosize() 内有 data-user-resized 保护，用户拖过的
 * 框不会回弹；#card 还 hidden 时 autosizeAll() 会直接返回。 */
window.addEventListener('resize', function () {
  syncPhoneClass();
  autosizeAll();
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
