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
ok(manifest.version === '1.4.0', '版本号已更新为 1.4.0');
var nsSrc = fs.readFileSync(path.join(ROOT, 'src/content/00-namespace.js'), 'utf8');
ok(nsSrc.indexOf("DC.version = '" + manifest.version + "'") !== -1,
  '内容脚本命名空间版本与 manifest 一致');

console.log('\n── 设置页版本号');
var optionsJsSrc = fs.readFileSync(path.join(ROOT, 'src/options/options.js'), 'utf8');
ok(/id="appVersion"/.test(optionsHtml), '设置页版本号徽标有稳定 id');
ok(optionsHtml.indexOf('v' + manifest.version) !== -1,
  '设置页静态兜底版本号与 manifest 一致（v' + manifest.version + '）');
ok(/chrome\.runtime\.getManifest\(\)\.version/.test(optionsJsSrc),
  '设置页运行时从 manifest 读取版本号');
ok(!/v1\.2\.0/.test(optionsHtml), '设置页不再残留 v1.2.0 硬编码');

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
ok(/REPO\s*=\s*'hkmambo\/DOI-Citation-Snap'/.test(updSrc), '版本检测指向 DOI-Citation-Snap 仓库');
ok(/ASSET_NAME_RE/.test(updSrc) && /assetName/.test(updSrc), '版本检测只识别新命名安装包');
ok(!/hkmambo\/doi-citation-copier/.test(updSrc), '版本检测不再引用旧仓库地址');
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

/* v1.3.1 线上缺陷：后台顶层没有 DC 别名，DC_CHECK_UPDATE 直接抛 DC is not defined。
 * 锁死「别名在 importScripts 之后取得」且「所有 DC.* 使用都排在别名之后」，
 * 防止共享模块改名或调整加载顺序时再次静默失效。 */
var aliasMatch = /var\s+DC\s*=\s*globalThis\.DoiCopier\s*;/.exec(swSrc);
ok(!!aliasMatch && aliasMatch.index > swSrc.indexOf('importScripts('),
  '后台在 importScripts 之后取得 DC 别名');
var dcUseLines = swSrc.split('\n').map(function (line, i) {
  return /(^|[^A-Za-z0-9_.])DC\./.test(line) ? i + 1 : 0;
}).filter(Boolean);
var aliasLine = aliasMatch ? swSrc.slice(0, aliasMatch.index).split('\n').length : 0;
ok(dcUseLines.length > 0 && dcUseLines.every(function (n) { return n > aliasLine; }),
  '所有 DC.* 引用都在别名定义之后（' + dcUseLines.length + ' 处）');
ok(fs.readFileSync(path.join(ROOT, 'src/shared/storage.js'), 'utf8').indexOf('DC.Storage = api') !== -1,
  'storage.js 挂载到共享命名空间');
ok(updSrc.indexOf('DC.UpdateCheck = api') !== -1, 'update-check.js 挂载到共享命名空间');

/* 代码审查修复：菜单国际化 / 离屏并发锁 / 清单兜底 / 后台任务收尾 */
var popupJsGuard = fs.readFileSync(path.join(ROOT, 'src/popup/popup.js'), 'utf8');
ok(!/title:\s*'[^']*[\u4e00-\u9fa5]/.test(swSrc), '后台右键菜单标题不再硬编码中文');
ok(/MENU_ITEMS/.test(swSrc) && /DC\.I18n\.translate\(locale, item\.key\)/.test(swSrc),
  '右键菜单文案查共享语言包');
ok(/chrome\.i18n\.getUILanguage\(\)/.test(swSrc), '跟随系统时用浏览器 UI 语言判定菜单文案');
ok(/chrome\.storage\.onChanged\.addListener/.test(swSrc) && /before === after/.test(swSrc),
  '界面语言变化时重建右键菜单');
ok(/var offscreenCreating = null;/.test(swSrc) && /if \(!offscreenCreating\)/.test(swSrc),
  '离屏文档创建有并发 Promise 锁');
ok(/Array\.isArray\(first\.js\)/.test(swSrc), '后台 CONTENT_FILES 读取有空值兜底');
ok(!/\(chrome\.runtime\.getManifest\(\)\.content_scripts \|\| \[\]\)\[0\]\.js/.test(swSrc),
  '后台不再在顶层直接解引用 content_scripts[0].js');
ok(/withTimeout\(bgCheck, 5000\)/.test(swSrc), '快捷键 / 右键复制会给后台检测收尾窗口');
ok(/Array\.isArray\(first\.js\)/.test(popupJsGuard), '弹窗 CONTENT_FILES 读取有空值兜底');
ok(/清单缺少 content_scripts\[0\]\.js/.test(swSrc) && /清单缺少 content_scripts\[0\]\.js/.test(popupJsGuard),
  '清单结构异常时给出明确错误而不是 TypeError');

console.log('\n── UI 设计系统与响应式（视觉重构）');
ok(exists('src/shared/ui.css'), '共享设计系统 ui.css 存在');
['src/popup/popup.html', 'src/options/options.html'].forEach(function (rel) {
  var h = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  ok(h.indexOf('shared/ui.css') !== -1, rel + ' 引入共享设计系统');
  ok(/name="viewport"[^>]*width=device-width/.test(h), rel + ' viewport 按设备宽度适配');
});
var uiCss = fs.readFileSync(path.join(ROOT, 'src/shared/ui.css'), 'utf8');
ok(/oklch\(/.test(uiCss) && /color-scheme:\s*light/.test(uiCss) && !/prefers-color-scheme/.test(uiCss),
  '设计系统使用 OKLCH 且固定浅色（不提供暗色）');
ok(/prefers-reduced-motion/.test(uiCss), '设计系统尊重减少动效偏好');
var popupCss = fs.readFileSync(path.join(ROOT, 'src/popup/popup.css'), 'utf8');
ok(/pointer:\s*coarse/.test(popupCss) && /min-height:\s*44px/.test(popupCss), '弹窗含触屏断点与 44px 点击目标');
ok(/html,\s*body\s*\{[^}]*width:\s*480px[^}]*min-width:\s*480px/.test(popupCss),
  'html 与 body 同时写死 480px 绝对宽度（Chrome 按 body 尺寸定 popup 宽度）');
ok(/\.app\s*\{[^}]*width:\s*100%/.test(popupCss) &&
  !/\.app\s*\{[^}]*max-width:\s*26rem/.test(popupCss),
  '弹窗容器不再只靠 max-width 约束宽度');
ok(/@media\s*\(pointer:\s*coarse\)\s*and\s*\(hover:\s*none\)\s*\{\s*html,\s*body\s*\{[^}]*width:\s*100%/.test(popupCss),
  '触屏分支把宽度交还浏览器外壳，防止手机水平溢出');
ok(!/@media[^{]*\bmax-width[^{]*\{\s*(html|body)\s*\{/.test(popupCss),
  '防回归：禁止用视口宽度媒体查询重置 html/body 宽度（会锁死在首帧窄视口）');
ok(!/width:\s*[^;}]*\d+vw/.test(popupCss),
  '弹窗宽度不依赖 vw（桌面 popup 视口由内容反推，避免循环依赖）');
ok(/@media\s*\(pointer:\s*coarse\)\s*\{/.test(popupCss) &&
  !/@media\s*\(pointer:\s*coarse\)\s*,/.test(popupCss),
  '触屏放大样式只按输入方式判定，首帧窄视口的桌面不再误触');
var popupJsSrc = fs.readFileSync(path.join(ROOT, 'src/popup/popup.js'), 'utf8');
ok(/lockPopupWidth/.test(popupJsSrc) && /root\.style\.width/.test(popupJsSrc) &&
  /document\.body\.style\.width/.test(popupJsSrc),
  '弹窗有行内样式宽度兜底，覆盖 CSS 首帧之外的取样时机');
ok(/matchMedia\('\(pointer:\s*coarse\)\s*and\s*\(hover:\s*none\)'\)/.test(popupJsSrc) &&
  /window\.screen\.width/.test(popupJsSrc),
  '宽度兜底按输入方式与物理屏幕判定平台，不依赖视口宽度');
var optCss = fs.readFileSync(path.join(ROOT, 'src/options/options.css'), 'utf8');
ok(/min-width:\s*900px/.test(optCss) && /pointer:\s*coarse/.test(optCss), '设置页含桌面与触屏断点');
ok(/data-nav/.test(optHtml) && /class="table-scroll"/.test(optHtml), '设置页含分区导航与表格横向滚动容器');
var optJs = fs.readFileSync(path.join(ROOT, 'src/options/options.js'), 'utf8');
ok(/IntersectionObserver/.test(optJs), '设置页导航含当前分区高亮逻辑');

var popupIds = ['btnOptions', 'msg', 'card', 'doi', 'btnCopyDoi', 'fTitle', 'fAuthors',
  'fJournal', 'fYear', 'fVolume', 'fIssue', 'fPages', 'evidence', 'fmt', 'preview',
  'fmtHint', 'btnCopyCitation', 'linkDoi', 'host', 'toast'];
var missingPopupIds = popupIds.filter(function (id) { return popupHtml.indexOf('id="' + id + '"') === -1; });
ok(missingPopupIds.length === 0, '弹窗保留全部 ' + popupIds.length + ' 个功能 ID', missingPopupIds.join(', '));

var optIds = ['format', 'authorNameOrder', 'etAl', 'autoBadge', 'crossref', 'quota',
  'updateStatus', 'ignoredInfo', 'btnManualCheck', 'btnClearIgnored', 'btnImportCsl',
  'btnClearCsl', 'stylesBody', 'cslEmpty', 'stylePreviewWrap', 'stylePreviewTitle',
  'btnClosePreview', 'stylePreviewText', 'rulesBody', 'btnAdd', 'btnImport', 'btnExport',
  'btnReset', 'editor', 'editorTitle', 'btnCancel', 'ruleJson', 'ruleError', 'btnSave',
  'status', 'fileInput', 'cslFileInput'];
var missingOptIds = optIds.filter(function (id) { return optHtml.indexOf('id="' + id + '"') === -1; });
ok(missingOptIds.length === 0, '设置页保留全部 ' + optIds.length + ' 个功能 ID', missingOptIds.join(', '));

console.log('\n── 界面语言（中 / 英 / 跟随系统）');
ok(exists('src/shared/i18n.js'), '共享 i18n 模块存在');
var i18nSrc = fs.readFileSync(path.join(ROOT, 'src/shared/i18n.js'), 'utf8');
ok(/MESSAGES\s*=\s*\{[\s\S]*zh:\s*\{/.test(i18nSrc) && /MESSAGES\s*=\s*\{[\s\S]*en:\s*\{/.test(i18nSrc),
  '语言包同时包含 zh 与 en');
ok(/navigator\.languages/.test(i18nSrc) && /\^zh/.test(i18nSrc), '跟随系统检测浏览器语言并按 zh 前缀判定');
ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(i18nSrc), 'i18n 不拼 HTML');
ok(!/\beval\s*\(|\bnew\s+Function\b|\bfetch\s*\(|importScripts/.test(i18nSrc), 'i18n 无远程代码与网络请求');
ok(csFiles.indexOf('src/shared/i18n.js') !== -1, 'content_scripts 加载 i18n 模块');
ok(csFiles.indexOf('src/shared/i18n.js') < csFiles.indexOf('src/shared/storage.js'),
  'i18n 在 storage 之前加载');
['src/popup/popup.html', 'src/options/options.html'].forEach(function (rel) {
  var h = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  ok(/src=["'][^"']*i18n\.js["']/.test(h), rel + ' 引入 i18n 模块');
  ok(/data-i18n=/.test(h), rel + ' 静态文案已标记 data-i18n');
});
ok(/name="language"[^>]*value="auto"/.test(optHtml) &&
   /name="language"[^>]*value="zh"/.test(optHtml) &&
   /name="language"[^>]*value="en"/.test(optHtml),
  '设置页提供跟随系统 / 中文 / 英文三选一');
ok(/prefs\.language/.test(fs.readFileSync(path.join(ROOT, 'src/shared/storage.js'), 'utf8')),
  '语言偏好纳入 storage.sync 校验');
ok(/importScripts\([^)]*i18n\.js/.test(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8')),
  '后台加载 i18n 模块');

console.log('\n── 界面色调（五种浅色方案）');
ok(exists('src/shared/theme.js'), '共享主题模块存在');
var themeSrc = fs.readFileSync(path.join(ROOT, 'src/shared/theme.js'), 'utf8');
ok(!/innerHTML|outerHTML|insertAdjacentHTML/.test(themeSrc) &&
   !/\beval\s*\(|\bnew\s+Function\b|\bfetch\s*\(|importScripts/.test(themeSrc), '主题模块不拼 HTML、无远程代码');
ok(csFiles.indexOf('src/shared/theme.js') !== -1 &&
   csFiles.indexOf('src/shared/theme.js') < csFiles.indexOf('src/shared/storage.js'),
  'content_scripts 在 storage 之前加载主题模块');
['src/popup/popup.html', 'src/options/options.html'].forEach(function (rel) {
  var h = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  ok(/src=["'][^"']*theme\.js["']/.test(h), rel + ' 引入主题模块');
});
['classic', 'blue', 'green', 'violet', 'graphite'].forEach(function (name) {
  ok(uiCss.indexOf('[data-theme="' + name + '"]') !== -1, 'ui.css 定义 ' + name + ' 令牌块');
  ok(new RegExp('name="theme"[^>]*value="' + name + '"').test(optHtml), '设置页提供 ' + name + ' 色调选项');
});
ok(/prefs\.theme/.test(fs.readFileSync(path.join(ROOT, 'src/shared/storage.js'), 'utf8')),
  '色调偏好纳入 storage.sync 校验');
ok(/importScripts\([^)]*theme\.js/.test(fs.readFileSync(path.join(ROOT, 'src/background/service-worker.js'), 'utf8')),
  '后台加载主题模块');
['src/popup/popup.js', 'src/options/options.js'].forEach(function (rel) {
  ok(/Theme\.applyTheme/.test(fs.readFileSync(path.join(ROOT, rel), 'utf8')), rel + ' 启动时应用色调');
});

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
