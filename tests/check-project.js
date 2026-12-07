/* tests/check-project.js —— 项目静态自检
 * 运行： node tests/check-project.js
 * 检查：manifest 合法性、清单中所有文件引用是否存在、扩展页 CSP 合规、
 *       所有 JS 语法可编译、权限最小化（无 <all_urls> / clipboardRead / tabs）。
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var ROOT = path.join(__dirname, '..');
var passed = 0, failed = 0;

function ok(cond, label, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failed++; console.log('  ✗ ' + label + (detail ? '\n      ' + detail : '')); }
}
function exists(rel) { return fs.existsSync(path.join(ROOT, rel)); }

console.log('\n── manifest.json');
var manifest;
try {
  manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  ok(true, 'JSON 可解析');
} catch (e) {
  ok(false, 'JSON 可解析', e.message);
  console.log('\n通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  process.exit(1);
}

ok(manifest.manifest_version === 3, 'manifest_version === 3');
ok(typeof manifest.name === 'string' && manifest.name.length <= 75, 'name ≤ 75 字符', '实际 ' + manifest.name.length);
ok(typeof manifest.description === 'string' && manifest.description.length <= 132, 'description ≤ 132 字符', '实际 ' + manifest.description.length);
ok(!!(manifest.background && manifest.background.service_worker), 'background.service_worker 已声明');
ok(!!(manifest.action && manifest.action.default_popup), 'action.default_popup 已声明');
ok(!!(manifest.options_ui && manifest.options_ui.page), 'options_ui.page 已声明');
ok(!!(manifest.icons && manifest.icons['128']), 'icons.128 已声明');

var referenced = [];
Object.keys(manifest.icons || {}).forEach(function (k) { referenced.push(manifest.icons[k]); });
if (manifest.background) referenced.push(manifest.background.service_worker);
if (manifest.action && manifest.action.default_popup) referenced.push(manifest.action.default_popup);
if (manifest.options_ui) referenced.push(manifest.options_ui.page);
(manifest.content_scripts || []).forEach(function (cs) {
  (cs.js || []).forEach(function (f) { referenced.push(f); });
  (cs.css || []).forEach(function (f) { referenced.push(f); });
});
var missing = referenced.filter(function (f) { return !exists(f); });
ok(missing.length === 0, '清单引用的文件全部存在（' + referenced.length + ' 个）', missing.join(', '));

var cs = (manifest.content_scripts || [])[0] || {};
ok((cs.matches || []).length > 0, 'content_scripts.matches 已声明');
ok(cs.world === 'ISOLATED', 'content_scripts.world === ISOLATED');
ok(cs.all_frames === false, 'content_scripts.all_frames === false');
ok((cs.js || []).slice(-1)[0] === 'src/content/90-bridge.js', 'bridge.js 为最后一个注入文件');

console.log('\n── 权限最小化（商店审核）');
var perms = manifest.permissions || [];
var hosts = manifest.host_permissions || [];
ok(hosts.indexOf('<all_urls>') === -1, '未申请 <all_urls>');
ok(perms.indexOf('clipboardRead') === -1, '未申请 clipboardRead');
ok(perms.indexOf('tabs') === -1, '未申请 tabs（query 只需 tab.id）');
ok(perms.indexOf('webRequest') === -1 && perms.indexOf('declarativeNetRequest') === -1, '未申请网络拦截类权限');
ok((manifest.optional_host_permissions || []).indexOf('https://api.crossref.org/*') !== -1, 'Crossref 走 optional_host_permissions');
ok(perms.indexOf('clipboardWrite') !== -1, 'clipboardWrite 已声明（复制功能所需）');
ok(perms.indexOf('activeTab') !== -1 && perms.indexOf('scripting') !== -1, 'activeTab + scripting 已声明（白名单外按需注入）');
ok(!!manifest.content_security_policy && /script-src 'self'/.test(manifest.content_security_policy.extension_pages || ''), "CSP 为 script-src 'self'");

console.log('\n── CSL 导入链路（v1.1.0）');
var csFiles = cs.js || [];
ok(csFiles.indexOf('src/content/65-csl.js') !== -1, 'content_scripts 注入 CSL 引擎');
ok(csFiles.indexOf('src/content/65-csl.js') < csFiles.indexOf('src/content/70-extractor.js'),
  'CSL 引擎在 extractor 之前加载');
var engine = fs.readFileSync(path.join(ROOT, 'src/content/65-csl.js'), 'utf8');
ok(!/\beval\s*\(|\bnew\s+Function\b|\bfetch\s*\(|importScripts/.test(engine),
  'CSL 引擎不含 eval / new Function / fetch / importScripts（无远程代码）');
ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(engine),
  'CSL 引擎不拼 HTML（导入内容只作为纯数据）');
['src/popup/popup.html', 'src/options/options.html'].forEach(function (rel) {
  var html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  ok(html.indexOf('65-csl.js') !== -1, rel + ' 引入 CSL 引擎');
});
var optionsHtml = fs.readFileSync(path.join(ROOT, 'src/options/options.html'), 'utf8');
ok(/id="cslFileInput"[^>]*accept="[^"]*\.csl/.test(optionsHtml), '设置页提供 .csl 文件导入入口');
ok(/id="cslFileInput"[^>]*\bmultiple\b/.test(optionsHtml), '设置页支持一次导入多个 CSL 文件');
var storageSrc = fs.readFileSync(path.join(ROOT, 'src/shared/storage.js'), 'utf8');
ok(/chrome\.storage\.local/.test(storageSrc), 'CSL 样式存于 storage.local（规避 sync 8KB/项配额）');
ok(manifest.version === '1.2.0', '版本号已更新为 1.2.0');

console.log('\n── 版本更新检测链路（v1.2.0）');
ok(hosts.indexOf('https://api.github.com/*') !== -1, 'GitHub API 走 host_permissions（检测功能所需）');
ok((manifest.content_scripts || [])[0].matches.indexOf('https://api.github.com/*') === -1,
  'GitHub API 不进入 content_scripts.matches（不往 API 页注入脚本）');
ok(perms.indexOf('downloads') === -1, '未申请 downloads 权限（下载走浏览器原生链接）');
ok(csFiles.indexOf('src/shared/update-check.js') !== -1, 'content_scripts 加载版本检测模块');
ok(csFiles.indexOf('src/shared/update-check.js') < csFiles.indexOf('src/shared/storage.js'),
  '版本检测模块在 storage.js 之前加载');
var updSrc = fs.readFileSync(path.join(ROOT, 'src/shared/update-check.js'), 'utf8');
ok(!/\beval\s*\(|\bnew\s+Function\b|\bfetch\s*\(|importScripts/.test(updSrc),
  '检测模块无 eval / fetch / importScripts（只做纯数据逻辑）');
ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(updSrc), '检测模块不拼 HTML');
ok(/DOWNLOAD_PREFIX/.test(updSrc) && /safeDownloadUrl/.test(updSrc), '下载链接经过白名单校验');
['src/popup/popup.html', 'src/options/options.html'].forEach(function (rel) {
  var html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  ok(html.indexOf('update-check.js') !== -1, rel + ' 引入版本检测模块');
});
var popupHtml = fs.readFileSync(path.join(ROOT, 'src/popup/popup.html'), 'utf8');
['btnCheckUpdate', 'updatePanel', 'btnUpdateYes', 'btnUpdateNo', 'linkDownload', 'linkRelease']
  .forEach(function (id) {
    ok(popupHtml.indexOf('id="' + id + '"') !== -1, '弹窗含 #' + id);
  });
var optHtml = fs.readFileSync(path.join(ROOT, 'src/options/options.html'), 'utf8');
ok(/name="updateMode"[^>]*value="auto"/.test(optHtml) &&
   /name="updateMode"[^>]*value="manual"/.test(optHtml) &&
   /name="updateMode"[^>]*value="off"/.test(optHtml), '设置页提供自动 / 手动 / 关闭三种模式');
ok(optHtml.indexOf('id="btnManualCheck"') !== -1, '设置页提供手动检测按钮');
var swSrc = fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8');
ok(/importScripts\([^)]*update-check\.js/.test(swSrc), '后台加载版本检测模块');
ok(/DC_CHECK_UPDATE/.test(swSrc) && /DC_IGNORE_VERSION/.test(swSrc), '后台注册检测与忽略消息');
ok(!/eval\s*\(|new\s+Function\s*\(/.test(swSrc), '后台无 eval / new Function');

console.log('\n── 扩展页 HTML：外部脚本 / 无内联脚本');
['src/popup/popup.html', 'src/options/options.html', 'src/offscreen/clipboard.html'].forEach(function (rel) {
  var html = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  var inline = /<script(?![^>]*\bsrc\s*=)[^>]*>[\s\S]*?<\/script>/gi.test(html);
  ok(!inline, rel + ' 无内联脚本');
  var handlers = /\son(click|change|load|input|submit|mouseover)\s*=/i.test(html);
  ok(!handlers, rel + ' 无内联事件处理器');
  var srcs = [];
  var re = /<script[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi;
  var m;
  while ((m = re.exec(html)) !== null) srcs.push(m[1]);
  var abs = path.dirname(path.join(ROOT, rel));
  var miss = srcs.filter(function (s) { return !fs.existsSync(path.resolve(abs, s)); });
  ok(miss.length === 0, rel + ' 的 ' + srcs.length + ' 个脚本引用均存在', miss.join(', '));
});

console.log('\n── 所有 JS 语法编译');
function walk(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (e) {
    var p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.js')) out.push(p);
  });
  return out;
}
var jsFiles = walk(path.join(ROOT, 'src'), []).concat(walk(path.join(ROOT, 'tests'), []));
var syntaxErrors = [];
jsFiles.forEach(function (f) {
  try { new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f }); }
  catch (e) { syntaxErrors.push(path.relative(ROOT, f) + ': ' + e.message); }
});
ok(syntaxErrors.length === 0, 'JS 语法检查（' + jsFiles.length + ' 个文件）', syntaxErrors.join('\n      '));

console.log('\n──────────────────────────────');
console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
if (failed) process.exit(1);
console.log('项目静态自检通过。');
