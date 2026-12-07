/* options.js —— 偏好设置 + 站点规则增删改导入导出
 * 规则只作为本地 JSON 数据存储；扩展不会从任何远程地址下载可执行配置。
 */
'use strict';

var DC = globalThis.DoiCopier;
var I = DC.I18n;
var state = { cfg: null, cslStyles: [], editingId: null };

/* 用于 CSL 导入预览的固定示例数据，不读取任何页面内容。 */
var DEMO_RECORD = {
  doi: '10.1038/s41557-026-02249-9',
  title: 'Deep reduction in electrosynthesis',
  authors: ['Smith, John A.', 'Doe, Jane B.', 'Chen, Wei'],
  journal: 'Nature Chemistry', journalAbbr: 'Nat. Chem.',
  year: '2026', volume: '18', issue: '10', pages: '1694–1707'
};

function $(id) { return document.getElementById(id); }

function applyLanguage() {
  var pref = state.cfg && state.cfg.prefs ? state.cfg.prefs.language : 'auto';
  I.setLocale(I.resolve(pref, navigator));
  I.applyStatic(document, I.getLocale());
  if (state.cfg) {
    fillFormats();
    syncForm();
    renderRules();
    renderStyles();
    updateQuota();
    refreshUpdateStatus();
  }
}

function applyTheme() {
  var pref = state.cfg && state.cfg.prefs ? state.cfg.prefs.theme : DC.Theme.DEFAULT_THEME;
  DC.Theme.applyTheme(document, pref);
  var active = DC.Theme.resolve(pref);
  Array.prototype.forEach.call(document.querySelectorAll('input[name="theme"]'), function (el) {
    el.checked = el.value === active;
  });
}

function status(msg, tone) {
  var el = $('status');
  el.textContent = msg;
  el.className = 'status' + (tone === 'err' ? ' err' : '');
  el.hidden = false;
  clearTimeout(status._timer);
  status._timer = setTimeout(function () { el.hidden = true; }, 2600);
}

function showEditorError(msg) {
  var el = $('ruleError');
  el.textContent = msg;
  el.hidden = false;
}

function fillFormats() {
  var sel = $('format');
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
}

function renderStyles() {
  var body = $('stylesBody');
  body.textContent = '';
  $('cslEmpty').hidden = state.cslStyles.length > 0;
  $('cslEmpty').textContent = I.t('cslEmpty');
  state.cslStyles.forEach(function (s) {
    var tr = document.createElement('tr');
    addCell(tr, s.title || s.id);
    addCell(tr, s.id, 'mono');
    addCell(tr, (Math.round(String(s.xml || '').length / 1024 * 10) / 10) + ' KB', 'mono');

    var warnTd = document.createElement('td');
    var badge = document.createElement('span');
    var n = (s.warnings || []).length;
    badge.className = 'badge' + (n ? ' warn' : '');
    badge.textContent = n ? I.t('nDiff', { n: n }) : I.t('noDiff');
    badge.title = n ? (s.warnings || []).join('\n') : '';
    warnTd.appendChild(badge);
    tr.appendChild(warnTd);

    var ops = document.createElement('td');
    addRowButton(ops, I.t('preview'), 'csl-preview', s.id);
    addRowButton(ops, I.t('setDefault'), 'csl-default', s.id);
    addRowButton(ops, I.t('delete'), 'csl-delete', s.id, 'del');
    tr.appendChild(ops);
    body.appendChild(tr);
  });
}

function addCell(tr, text, cls) {
  var td = document.createElement('td');
  td.textContent = text;
  if (cls) td.className = cls;
  tr.appendChild(td);
  return td;
}

function addRowButton(td, label, act, id, extraCls) {
  var b = document.createElement('button');
  b.type = 'button';
  b.className = 'row-btn' + (extraCls ? ' ' + extraCls : '');
  b.textContent = label;
  b.dataset.act = act;
  b.dataset.id = id;
  td.appendChild(b);
}

function renderRules() {
  var body = $('rulesBody');
  body.textContent = '';
  state.cfg.rules.forEach(function (r) {
    var tr = document.createElement('tr');
    addCell(tr, r.id, 'mono');
    addCell(tr, r.label || '—');
    addCell(tr, r.host, 'mono');
    addCell(tr, String(r.priority == null ? '—' : r.priority), 'mono');

    var stateTd = document.createElement('td');
    var badge = document.createElement('span');
    var on = r.enabled !== false;
    badge.className = 'badge' + (on ? '' : ' off');
    badge.textContent = on ? I.t('enabled') : I.t('disabled');
    stateTd.appendChild(badge);
    tr.appendChild(stateTd);

    var srcTd = document.createElement('td');
    var src = document.createElement('span');
    var untouchedBuiltin = r.builtin && !r.userEdited;
    src.className = 'badge' + (untouchedBuiltin ? '' : ' custom');
    src.textContent = r.builtin ? (r.userEdited ? I.t('builtinEdited') : I.t('builtin')) : I.t('custom');
    srcTd.appendChild(src);
    tr.appendChild(srcTd);

    var ops = document.createElement('td');
    addRowButton(ops, I.t('edit'), 'edit', r.id);
    addRowButton(ops, on ? I.t('disabled') : I.t('enabled'), 'toggle', r.id);
    addRowButton(ops, I.t('delete'), 'delete', r.id, 'del');
    tr.appendChild(ops);
    body.appendChild(tr);
  });
}

function syncForm() {
  var p = state.cfg.prefs;
  var target = DC.Formats.resolve(p.format, state.cslStyles);
  $('format').value = target.id;
  if (p.format !== target.id) {
    p.format = target.id;
    DC.Storage.savePrefs(p).catch(function () {});
  }
  $('authorNameOrder').value = p.authorNameOrder || 'auto';
  $('etAl').value = p.etAl || '等';
  $('autoBadge').checked = p.autoBadge !== false;
  $('crossref').checked = !!p.crossref;
  var mode = DC.UpdateCheck.validMode(p.updateCheck) ? p.updateCheck : DC.UpdateCheck.DEFAULT_MODE;
  Array.prototype.forEach.call(document.querySelectorAll('input[name="updateMode"]'), function (el) {
    el.checked = el.value === mode;
  });
  var lang = DC.I18n.validMode(p.language) ? p.language : DC.I18n.DEFAULT_MODE;
  Array.prototype.forEach.call(document.querySelectorAll('input[name="language"]'), function (el) {
    el.checked = el.value === lang;
  });
  applyTheme();
}

/* 更新检测状态：只读取缓存，不强制联网（手动按钮才 force） */
async function refreshUpdateStatus() {
  try {
    var r = await chrome.runtime.sendMessage({ type: 'DC_CHECK_UPDATE', force: false });
    var bits = [I.t('statusCurrent', { v: r.current })];
    if (r.latest) bits.push(I.t('statusCached', { v: r.latest.tag }));
    else bits.push(I.t('statusNoCheck'));
    if (r.hasUpdate) bits.push(I.t('statusHasUpdate'));
    if (!r.ok) bits.push(r.error || I.t('checkFailed'));
    $('updateStatus').textContent = bits.join(' · ');
    var ignored = await DC.Storage.readIgnoredVersions();
    $('ignoredInfo').hidden = ignored.length === 0;
    $('ignoredInfo').textContent = ignored.length ? I.t('ignoredList', { v: ignored.join('、') }) : '';
  } catch (e) {
    $('updateStatus').textContent = I.t('statusReadFail', { msg: (e && e.message) || e });
  }
}

function updateQuota() {
  Promise.all([DC.Storage.getBytesInUse(), DC.Storage.getLocalBytesInUse()])
    .then(function (b) {
      $('quota').textContent = I.t('quota', { sync: b[0], local: b[1] });
    }).catch(function () {});
}

async function reload() {
  state.cfg = await DC.Storage.loadConfig();
  state.cslStyles = await DC.Storage.loadCslStyles();
  fillFormats();
  syncForm();
  renderRules();
  renderStyles();
  updateQuota();
  refreshUpdateStatus();
}

async function savePrefsField(patch) {
  Object.assign(state.cfg.prefs, patch);
  try { await DC.Storage.savePrefs(state.cfg.prefs); status(I.t('saved')); }
  catch (e) { status(I.t('opFailed', { msg: (e && e.message) || String(e) }), 'err'); }
}

function openEditor(rule) {
  state.editingId = rule ? rule.id : null;
  $('editorTitle').textContent = (rule ? I.t('editorTitle') + ' · ' + rule.id : I.t('newRule'));
  var template = rule || {
    id: 'my-journal',
    label: '示例期刊',
    host: 'journal.example.org',
    priority: 95,
    enabled: true,
    selectors: {
      title: ["h1.article-title", "meta[name='citation_title']"],
      authors: ["ul.authors li", "meta[name='citation_author']"],
      doi: ["a[href*='doi.org']", "meta[name='citation_doi']"]
    }
  };
  $('ruleJson').value = JSON.stringify(template, null, 2);
  $('ruleError').hidden = true;
  $('editor').hidden = false;
  $('ruleJson').focus();
}

/* ---------- 事件绑定 ---------- */
$('format').addEventListener('change', function (e) { savePrefsField({ format: e.target.value }); });
$('authorNameOrder').addEventListener('change', function (e) { savePrefsField({ authorNameOrder: e.target.value }); });
$('etAl').addEventListener('change', function (e) { savePrefsField({ etAl: e.target.value.trim() || '等' }); });
$('autoBadge').addEventListener('change', function (e) { savePrefsField({ autoBadge: e.target.checked }); });

Array.prototype.forEach.call(document.querySelectorAll('input[name="updateMode"]'), function (el) {
  el.addEventListener('change', function () {
    if (el.checked) savePrefsField({ updateCheck: el.value });
  });
});

Array.prototype.forEach.call(document.querySelectorAll('input[name="language"]'), function (el) {
  el.addEventListener('change', function () {
    if (!el.checked) return;
    var previous = I.getLocale();
    savePrefsField({ language: el.value }).then(function () {
      var next = I.resolve(el.value, navigator);
      if (next !== previous || el.value !== 'auto') {
        I.setLocale(next);
        I.applyStatic(document, next);
        fillFormats();
        syncForm();
        renderRules();
        renderStyles();
        updateQuota();
      }
    });
  });
});

Array.prototype.forEach.call(document.querySelectorAll('input[name="theme"]'), function (el) {
  el.addEventListener('change', function () {
    if (!el.checked) return;
    DC.Theme.applyTheme(document, el.value);
    savePrefsField({ theme: el.value });
  });
});

$('btnManualCheck').addEventListener('click', async function () {
  status(I.t('checking'));
  try {
    var r = await chrome.runtime.sendMessage({ type: 'DC_CHECK_UPDATE', force: true });
    await refreshUpdateStatus();
    status(r.ok
      ? (r.hasUpdate ? I.t('foundNew', { v: r.latest.tag }) : I.t('upToDate'))
      : (r.error || I.t('checkFailed')), r.ok ? '' : 'err');
  } catch (e) {
    status(I.t('opFailed', { msg: (e && e.message) || e }), 'err');
  }
});

$('btnClearIgnored').addEventListener('click', async function () {
  try {
    await chrome.runtime.sendMessage({ type: 'DC_CLEAR_IGNORED' });
    await refreshUpdateStatus();
    status(I.t('clearedIgnored'));
  } catch (e) { status(I.t('opFailed', { msg: (e && e.message) || String(e) }), 'err'); }
});

$('crossref').addEventListener('change', async function (e) {
  var on = e.target.checked;
  try {
    if (on) {
      // 必须在用户手势中请求可选主机权限
      var granted = await DC.Storage.requestCrossrefPermission();
      if (!granted) { e.target.checked = false; status(I.t('permissionDenied'), 'err'); return; }
    }
    await savePrefsField({ crossref: on });
  } catch (err) {
    e.target.checked = false;
    status(I.t('opFailed', { msg: (err && err.message) || String(err) }), 'err');
  }
});

$('btnAdd').addEventListener('click', function () { openEditor(null); });
$('btnCancel').addEventListener('click', function () { $('editor').hidden = true; state.editingId = null; });

$('btnSave').addEventListener('click', async function () {
  var obj;
  try { obj = JSON.parse($('ruleJson').value); }
  catch (e) { showEditorError(I.t('jsonParseFail', { msg: e.message })); return; }
  var check = DC.SiteRules.validateRule(obj);
  if (!check.ok) { showEditorError(check.errors.join('\n')); return; }
  try {
    if (state.editingId && obj.id !== state.editingId) await DC.Storage.deleteRule(state.editingId);
    await DC.Storage.saveRule(obj);
    $('editor').hidden = true;
    state.editingId = null;
    await reload();
    status(I.t('ruleSaved'));
  } catch (e) { showEditorError(I.t('opFailed', { msg: (e && e.message) || String(e) })); }
});

$('rulesBody').addEventListener('click', async function (e) {
  var btn = e.target.closest && e.target.closest('button[data-act]');
  if (!btn) return;
  var id = btn.dataset.id;
  var act = btn.dataset.act;
  var rule = state.cfg.rules.filter(function (r) { return r.id === id; })[0];
  if (!rule) return;
  try {
    if (act === 'edit') openEditor(rule);
    else if (act === 'toggle') {
      rule.enabled = rule.enabled === false;
      await DC.Storage.saveRule(rule);
      await reload();
      status(rule.enabled ? I.t('ruleEnabled') : I.t('ruleDisabled'));
    } else if (act === 'delete') {
      var msg = rule.builtin
        ? I.t('ruleDeleteConfirm', { id: id })
        : I.t('customRuleDeleteConfirm', { id: id });
      if (!confirm(msg)) return;
      await DC.Storage.deleteRule(id);
      await reload();
      status(I.t('ruleDeleted'));
    }
  } catch (err) { status(I.t('opFailed', { msg: (err && err.message) || String(err) }), 'err'); }
});

$('btnExport').addEventListener('click', async function () {
  try {
    var text = await DC.Storage.exportConfig();
    var url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    var a = document.createElement('a');
    a.href = url;
    a.download = 'citation-snap-config.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    status(I.t('exported'));
  } catch (e) { status(I.t('opFailed', { msg: (e && e.message) || String(e) }), 'err'); }
});

$('btnImport').addEventListener('click', function () { $('fileInput').click(); });
$('fileInput').addEventListener('change', async function (e) {
  var f = e.target.files && e.target.files[0];
  if (!f) return;
  try {
    var r = await DC.Storage.importConfig(await f.text());
    await reload();
    status(I.t('importedRules', { n: r.imported }));
  } catch (err) { status(I.t('opFailed', { msg: (err && err.message) || String(err) }), 'err'); }
  e.target.value = '';
});

$('btnReset').addEventListener('click', async function () {
  if (!confirm(I.t('resetConfirm'))) return;
  try { await DC.Storage.resetRules(); await reload(); status(I.t('rulesReset')); }
  catch (e) { status(I.t('opFailed', { msg: (e && e.message) || String(e) }), 'err'); }
});

/* ---------- CSL 样式导入 / 预览 / 设为默认 / 删除 ---------- */
$('btnImportCsl').addEventListener('click', function () { $('cslFileInput').click(); });

$('cslFileInput').addEventListener('change', async function (e) {
  var files = Array.prototype.slice.call(e.target.files || []);
  if (!files.length) return;
  var okCount = 0, errors = [];
  for (var i = 0; i < files.length; i++) {
    try {
      await DC.Storage.saveCslStyle(await files[i].text(), files[i].name);
      okCount++;
    } catch (err) {
      errors.push(files[i].name + '：' + ((err && err.message) || String(err)));
    }
  }
  e.target.value = '';
  await reload();
  if (errors.length) status(I.t('importedCslPartial', { ok: okCount, bad: errors.length, errors: errors.join('\n') }), 'err');
  else status(I.t('importedCsl', { n: okCount }));
});

$('stylesBody').addEventListener('click', async function (e) {
  var btn = e.target.closest && e.target.closest('button[data-act]');
  if (!btn) return;
  var act = btn.dataset.act;
  var id = btn.dataset.id;
  var s = state.cslStyles.filter(function (x) { return x.id === id; })[0];
  if (!s) return;
  try {
    if (act === 'csl-preview') {
      var text = DC.Formats.render(DEMO_RECORD, DC.Formats.CSL_PREFIX + id,
        { cslStyles: state.cslStyles });
      $('stylePreviewTitle').textContent = I.t('samplePreview') + ' · ' + (s.title || id);
      $('stylePreviewText').textContent = text +
        ((s.warnings || []).length ? '\n\n' + I.t('knownDiff') + '\n' + s.warnings.join('\n') : '');
      $('stylePreviewWrap').hidden = false;
    } else if (act === 'csl-default') {
      Object.assign(state.cfg.prefs, { format: DC.Formats.CSL_PREFIX + id });
      await DC.Storage.savePrefs(state.cfg.prefs);
      syncForm();
      status(I.t('cslDefaultSet', { v: s.title || id }));
    } else if (act === 'csl-delete') {
      if (!confirm(I.t('cslDeleteConfirm', { v: s.title || id }))) return;
      if (state.cfg.prefs.format === DC.Formats.CSL_PREFIX + id) {
        Object.assign(state.cfg.prefs, { format: 'gbt7714' });
        await DC.Storage.savePrefs(state.cfg.prefs);
      }
      await DC.Storage.deleteCslStyle(id);
      $('stylePreviewWrap').hidden = true;
      await reload();
      status(I.t('cslDeleted'));
    }
  } catch (err) { status(I.t('opFailed', { msg: (err && err.message) || String(err) }), 'err'); }
});

$('btnClosePreview').addEventListener('click', function () { $('stylePreviewWrap').hidden = true; });

$('btnClearCsl').addEventListener('click', async function () {
  if (!state.cslStyles.length) return;
  if (!confirm(I.t('cslClearConfirm', { n: state.cslStyles.length }))) return;
  try {
    if (String(state.cfg.prefs.format).indexOf(DC.Formats.CSL_PREFIX) === 0) {
      Object.assign(state.cfg.prefs, { format: 'gbt7714' });
      await DC.Storage.savePrefs(state.cfg.prefs);
    }
    await DC.Storage.clearCslStyles();
    $('stylePreviewWrap').hidden = true;
    await reload();
    status(I.t('cslCleared'));
  } catch (err) { status(I.t('opFailed', { msg: (err && err.message) || String(err) }), 'err'); }
});

/* ---------- 分区导航：桌面侧栏 / 手机横向标签 ----------
 * 只负责锚点滚动与当前分区高亮，不读写任何设置数据。
 * 新增模块时：在 nav 里加一条 data-nav 链接 + 一个带 id 的 section 即可。
 */
(function initNav() {
  var links = Array.prototype.slice.call(document.querySelectorAll('.sidenav [data-nav]'));
  if (!links.length) return;
  var sections = links.map(function (a) {
    return document.querySelector(a.getAttribute('href'));
  }).filter(Boolean);

  function setActive(active) {
    links.forEach(function (a) { a.classList.toggle('is-active', a === active); });
  }

  links.forEach(function (a) {
    a.addEventListener('click', function (e) {
      var target = document.querySelector(a.getAttribute('href'));
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActive(a);
    });
  });
  if (links[0]) setActive(links[0]);

  if (!('IntersectionObserver' in window)) return;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (!en.isIntersecting) return;
      var active = links.filter(function (a) {
        return a.getAttribute('href') === '#' + en.target.id;
      })[0];
      if (active) setActive(active);
    });
  }, { rootMargin: '-8% 0px -70% 0px', threshold: 0 });
  sections.forEach(function (s) { io.observe(s); });
})();

/* ---------- 右上角版本号徽标 ----------
 * 运行时一律以 manifest.version 为准，避免升级后 HTML 里的静态值过期；
 * HTML 中的版本号只是脚本未执行时的兜底显示。
 */
(function showAppVersion() {
  var el = $('appVersion');
  if (!el) return;
  try {
    var v = globalThis.chrome && chrome.runtime && chrome.runtime.getManifest().version;
    if (v) el.textContent = 'v' + v;
  } catch (e) { /* 保留 HTML 中的静态兜底 */ }
})();

applyLanguage();
reload().then(applyLanguage).catch(function (e) { status(I.t('opFailed', { msg: (e && e.message) || String(e) }), 'err'); });
