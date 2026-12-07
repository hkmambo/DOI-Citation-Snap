/* options.js —— 偏好设置 + 站点规则增删改导入导出
 * 规则只作为本地 JSON 数据存储；扩展不会从任何远程地址下载可执行配置。
 */
'use strict';

var DC = globalThis.DoiCopier;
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
}

function renderStyles() {
  var body = $('stylesBody');
  body.textContent = '';
  $('cslEmpty').hidden = state.cslStyles.length > 0;
  state.cslStyles.forEach(function (s) {
    var tr = document.createElement('tr');
    addCell(tr, s.title || s.id);
    addCell(tr, s.id, 'mono');
    addCell(tr, (Math.round(String(s.xml || '').length / 1024 * 10) / 10) + ' KB', 'mono');

    var warnTd = document.createElement('td');
    var badge = document.createElement('span');
    var n = (s.warnings || []).length;
    badge.className = 'badge' + (n ? ' warn' : '');
    badge.textContent = n ? (n + ' 项差异') : '无';
    badge.title = n ? (s.warnings || []).join('\n') : '未检测到不支持的指令';
    warnTd.appendChild(badge);
    tr.appendChild(warnTd);

    var ops = document.createElement('td');
    addRowButton(ops, '预览', 'csl-preview', s.id);
    addRowButton(ops, '设为默认', 'csl-default', s.id);
    addRowButton(ops, '删除', 'csl-delete', s.id, 'del');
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
    badge.textContent = on ? '启用' : '停用';
    stateTd.appendChild(badge);
    tr.appendChild(stateTd);

    var srcTd = document.createElement('td');
    var src = document.createElement('span');
    var untouchedBuiltin = r.builtin && !r.userEdited;
    src.className = 'badge' + (untouchedBuiltin ? '' : ' custom');
    src.textContent = r.builtin ? (r.userEdited ? '内置·已改' : '内置') : '自定义';
    srcTd.appendChild(src);
    tr.appendChild(srcTd);

    var ops = document.createElement('td');
    addRowButton(ops, '编辑', 'edit', r.id);
    addRowButton(ops, on ? '停用' : '启用', 'toggle', r.id);
    addRowButton(ops, '删除', 'delete', r.id, 'del');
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
}

/* 更新检测状态：只读取缓存，不强制联网（手动按钮才 force） */
async function refreshUpdateStatus() {
  try {
    var r = await chrome.runtime.sendMessage({ type: 'DC_CHECK_UPDATE', force: false });
    var bits = ['当前版本 v' + r.current];
    if (r.latest) bits.push('缓存的最新版：' + r.latest.tag + (r.cached ? '（来自缓存）' : ''));
    else bits.push('尚无检测记录');
    if (r.hasUpdate) bits.push('有新版本可下载');
    if (!r.ok) bits.push(r.error || '检测失败');
    $('updateStatus').textContent = bits.join(' · ');
    var ignored = await DC.Storage.readIgnoredVersions();
    $('ignoredInfo').hidden = ignored.length === 0;
    $('ignoredInfo').textContent = ignored.length ? '已忽略版本：' + ignored.join('、') : '';
  } catch (e) {
    $('updateStatus').textContent = '更新状态读取失败：' + ((e && e.message) || e);
  }
}

function updateQuota() {
  Promise.all([DC.Storage.getBytesInUse(), DC.Storage.getLocalBytesInUse()])
    .then(function (b) {
      $('quota').textContent = '同步存储占用：' + b[0] + ' B / 约 102400 B（单条约 8192 B 上限）' +
        '　·　本机 CSL 样式占用：' + b[1] + ' B（上限约 2 MB）';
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
  try { await DC.Storage.savePrefs(state.cfg.prefs); status('设置已保存'); }
  catch (e) { status((e && e.message) || String(e), 'err'); }
}

function openEditor(rule) {
  state.editingId = rule ? rule.id : null;
  $('editorTitle').textContent = rule ? '编辑规则 · ' + rule.id : '新增规则';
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

$('btnManualCheck').addEventListener('click', async function () {
  status('正在检查更新…');
  try {
    var r = await chrome.runtime.sendMessage({ type: 'DC_CHECK_UPDATE', force: true });
    await refreshUpdateStatus();
    status(r.ok
      ? (r.hasUpdate ? '发现新版本 ' + r.latest.tag : '已是最新版本')
      : (r.error || '检查失败'), r.ok ? '' : 'err');
  } catch (e) {
    status('检查失败：' + ((e && e.message) || e), 'err');
  }
});

$('btnClearIgnored').addEventListener('click', async function () {
  try {
    await chrome.runtime.sendMessage({ type: 'DC_CLEAR_IGNORED' });
    await refreshUpdateStatus();
    status('已清除忽略版本');
  } catch (e) { status((e && e.message) || String(e), 'err'); }
});

$('crossref').addEventListener('change', async function (e) {
  var on = e.target.checked;
  try {
    if (on) {
      // 必须在用户手势中请求可选主机权限
      var granted = await DC.Storage.requestCrossrefPermission();
      if (!granted) { e.target.checked = false; status('权限被拒绝，未开启 Crossref 补全', 'err'); return; }
    }
    await savePrefsField({ crossref: on });
  } catch (err) {
    e.target.checked = false;
    status((err && err.message) || String(err), 'err');
  }
});

$('btnAdd').addEventListener('click', function () { openEditor(null); });
$('btnCancel').addEventListener('click', function () { $('editor').hidden = true; state.editingId = null; });

$('btnSave').addEventListener('click', async function () {
  var obj;
  try { obj = JSON.parse($('ruleJson').value); }
  catch (e) { showEditorError('JSON 解析失败：' + e.message); return; }
  var check = DC.SiteRules.validateRule(obj);
  if (!check.ok) { showEditorError(check.errors.join('\n')); return; }
  try {
    if (state.editingId && obj.id !== state.editingId) await DC.Storage.deleteRule(state.editingId);
    await DC.Storage.saveRule(obj);
    $('editor').hidden = true;
    state.editingId = null;
    await reload();
    status('规则已保存');
  } catch (e) { showEditorError((e && e.message) || String(e)); }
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
      status(rule.enabled ? '规则已启用' : '规则已停用');
    } else if (act === 'delete') {
      var msg = '删除规则 ' + id + '？' +
        (rule.builtin ? '\n这是内置规则，删除后可用「恢复默认」找回。' : '');
      if (!confirm(msg)) return;
      await DC.Storage.deleteRule(id);
      await reload();
      status('规则已删除');
    }
  } catch (err) { status((err && err.message) || String(err), 'err'); }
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
    status('已导出配置');
  } catch (e) { status((e && e.message) || String(e), 'err'); }
});

$('btnImport').addEventListener('click', function () { $('fileInput').click(); });
$('fileInput').addEventListener('change', async function (e) {
  var f = e.target.files && e.target.files[0];
  if (!f) return;
  try {
    var r = await DC.Storage.importConfig(await f.text());
    await reload();
    status('已导入 ' + r.imported + ' 条规则');
  } catch (err) { status((err && err.message) || String(err), 'err'); }
  e.target.value = '';
});

$('btnReset').addEventListener('click', async function () {
  if (!confirm('恢复内置默认规则？自定义规则与对内置规则的修改都会被清除，未修改过的内置规则将随扩展版本自动更新。')) return;
  try { await DC.Storage.resetRules(); await reload(); status('已恢复内置默认'); }
  catch (e) { status((e && e.message) || String(e), 'err'); }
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
  if (errors.length) status('已导入 ' + okCount + ' 个；失败 ' + errors.length + ' 个：\n' + errors.join('\n'), 'err');
  else status('已导入 ' + okCount + ' 个 CSL 样式');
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
      $('stylePreviewTitle').textContent = '示例预览 · ' + (s.title || id);
      $('stylePreviewText').textContent = text +
        ((s.warnings || []).length ? '\n\n── 已知差异 ──\n' + s.warnings.join('\n') : '');
      $('stylePreviewWrap').hidden = false;
    } else if (act === 'csl-default') {
      Object.assign(state.cfg.prefs, { format: DC.Formats.CSL_PREFIX + id });
      await DC.Storage.savePrefs(state.cfg.prefs);
      syncForm();
      status('默认引文格式已设为 ' + (s.title || id));
    } else if (act === 'csl-delete') {
      if (!confirm('删除导入的样式「' + (s.title || id) + '」？')) return;
      if (state.cfg.prefs.format === DC.Formats.CSL_PREFIX + id) {
        Object.assign(state.cfg.prefs, { format: 'gbt7714' });
        await DC.Storage.savePrefs(state.cfg.prefs);
      }
      await DC.Storage.deleteCslStyle(id);
      $('stylePreviewWrap').hidden = true;
      await reload();
      status('已删除样式');
    }
  } catch (err) { status((err && err.message) || String(err), 'err'); }
});

$('btnClosePreview').addEventListener('click', function () { $('stylePreviewWrap').hidden = true; });

$('btnClearCsl').addEventListener('click', async function () {
  if (!state.cslStyles.length) return;
  if (!confirm('清空全部 ' + state.cslStyles.length + ' 个导入样式？内置格式不受影响；该操作不可撤销。')) return;
  try {
    if (String(state.cfg.prefs.format).indexOf(DC.Formats.CSL_PREFIX) === 0) {
      Object.assign(state.cfg.prefs, { format: 'gbt7714' });
      await DC.Storage.savePrefs(state.cfg.prefs);
    }
    await DC.Storage.clearCslStyles();
    $('stylePreviewWrap').hidden = true;
    await reload();
    status('已清空导入的 CSL 样式');
  } catch (err) { status((err && err.message) || String(err), 'err'); }
});

reload().catch(function (e) { status((e && e.message) || String(e), 'err'); });
