/* tests/browser-smoke.js —— 真实 Chromium DOM 烟测（离线，无需 Playwright）
 *
 * 运行： node tests/browser-smoke.js
 * 目的：Node 用例只覆盖纯函数；readers.js 的 querySelectorAll / closest /
 *      cloneNode / textContent 行为必须在真实浏览器里验证。
 * 做法：用真实页面快照里的 meta + Nature 参考文献 DOM 结构重建一个最小页面，
 *      内联内容脚本源码，调用 chrome --headless --dump-dom 取回 JSON 结果。
 * 若本机没有 Chrome / Edge，输出 SKIP 并以 0 退出（不阻塞 CI）。
 */
'use strict';

var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');

var ROOT = path.join(__dirname, '..');
var PAGE_URL = 'https://www.nature.com/articles/s41557-026-02249-9';
var EXPECTED_DOI = '10.1038/s41557-026-02249-9';

var BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe'
].filter(Boolean);
var browser = BROWSERS.find(function (p) { return fs.existsSync(p); });
if (!browser) {
  console.log('SKIP：未找到 Chrome / Edge，真实 DOM 烟测跳过（可用 CHROME_PATH 指定）。');
  process.exit(0);
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
    .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

var live = require('./live/nature-s41557-026-02249-9.json');
var metas = live.metaList.map(function (m) {
  var key = m.property ? 'property' : (m.itemprop ? 'itemprop' : 'name');
  return '<meta ' + key + '="' + esc(m[key] || m.key) + '" content="' + esc(m.content) + '">';
}).join('\n');

var files = [
  'src/content/00-namespace.js', 'src/content/10-model.js',
  'src/content/20-normalize.js', 'src/content/30-readers.js',
  'src/content/40-parsers.js', 'src/content/50-site-rules.js',
  'src/content/60-formats.js', 'src/content/65-csl.js',
  'src/content/70-extractor.js', 'src/shared/update-check.js', 'src/shared/storage.js'
];
var core = files.map(function (rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}).join('\n;\n').replace(/<\/script/gi, '<\\/script');

var tinyCsl = '<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0">' +
  '<info><title>Tiny Test</title><id>http://example.org/tiny</id></info>' +
  '<bibliography><layout delimiter=" "><text variable="citation-number" suffix="."/>' +
  '<text macro="title"/><text variable="DOI" prefix="doi:"/></layout></bibliography>' +
  '<macro name="title"><text variable="title" suffix="."/></macro></style>';

var probe = [
  '(function () {',
  '  var DC = globalThis.DoiCopier;',
  '  var rule = DC.SiteRules.pickRule("www.nature.com", DC.SiteRules.DEFAULT_RULES);',
  '  var snap = DC.Readers.snapshot(document, rule, { url: ' + JSON.stringify(PAGE_URL) + ' });',
  '  var out = DC.Extractor.extract(snap, {',
  '    prefs: DC.Storage.DEFAULT_PREFS, rules: DC.SiteRules.DEFAULT_RULES,',
  '    rule: rule, host: "www.nature.com"',
  '  });',
  '  var cslXml = ' + JSON.stringify(tinyCsl) + ';',
  '  var cslOk = DC.Csl.validateStyle(cslXml).ok;',
  '  var cslText = DC.Formats.render(out.data, "csl:tiny", {',
  '    cslStyles: [{ id: "tiny", title: "Tiny Test", xml: cslXml }]',
  '  });',
  '  var payload = {',
  '    cslOk: cslOk, cslText: cslText,',
  '    natureText: DC.Formats.render(out.data, "nature"),',
  '    acsText: DC.Formats.render(out.data, "acs"),',
  '    doiValues: (snap.domValues.doi || []).slice(0, 3),',
  '    firstDoiSelector: rule.selectors.doi[0],',
  '    refAnchors: snap.anchors.filter(function (a) { return a.ref; }).length,',
  '    totalAnchors: snap.anchors.length,',
  '    textHasRefDoi: snap.text.indexOf("10.1021/acs.chemrev.3c00158") !== -1,',
  '    textHasEncodedRef: snap.text.indexOf("10.1021%2F") !== -1,',
  '    doi: out.data.doi, source: out.data.sources.doi,',
  '    journal: out.data.journal, confidence: out.confidence.value',
  '  };',
  '  document.getElementById("result").textContent = JSON.stringify(payload);',
  '})();'
].join('\n');

var html = [
  '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
  '<title>Deep reduction in electrosynthesis | Nature Chemistry</title>',
  metas,
  '</head><body>',
  '<h1 class="c-article-title">Deep reduction in electrosynthesis</h1>',
  '<p>Article body. DOI: ' + EXPECTED_DOI + '</p>',
  '<a href="https://doi.org/' + EXPECTED_DOI + '">View DOI</a>',
  '<section aria-labelledby="Bib1" data-title="References">',
  '<div class="c-article-section" id="Bib1-section"><h2 id="Bib1">References</h2>',
  '<div data-container-section="references">',
  '<ol class="c-article-references" data-track-context="references section">',
  '<li><a data-track="click_references" data-track-action="article reference" href="https://doi.org/10.1021%2Facs.chemrev.3c00158">Article</a></li>',
  '<li><a data-track="click_references" data-track-action="article reference" href="https://doi.org/10.1002%2Fcelc.201900435">Article</a></li>',
  '<li><a data-track="click_references" data-track-action="article reference" href="https://doi.org/10.1038%2Fs41570-022-00372-y">https://doi.org/10.1002/14356007.o09_o04</a></li>',
  '</ol></div></div></section>',
  '<pre id="result"></pre>',
  '<script>' + core + '</script>',
  '<script>' + probe + '</script>',
  '</body></html>'
].join('\n');

var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'citation-snap-smoke-'));
var htmlPath = path.join(tmpDir, 'page.html');
fs.writeFileSync(htmlPath, html, 'utf8');
var fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/');

var res = cp.spawnSync(browser, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-extensions',
  '--user-data-dir=' + path.join(tmpDir, 'profile'),
  '--virtual-time-budget=2000', '--dump-dom', fileUrl
], { encoding: 'utf8', timeout: 90000, maxBuffer: 20 * 1024 * 1024 });

var dom = (res.stdout || '') + (res.stderr || '');
var m = dom.match(/<pre id="result">([\s\S]*?)<\/pre>/);
if (!m) {
  console.error('FAIL：未能从 --dump-dom 输出中取到结果。');
  console.error('browser:', browser, 'status:', res.status, 'error:', res.error && res.error.message);
  console.error(dom.slice(0, 800));
  process.exit(1);
}
var raw = m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&quot;/g, '"');
var r;
try { r = JSON.parse(raw); }
catch (e) { console.error('FAIL：结果不是合法 JSON：', raw.slice(0, 400)); process.exit(1); }

console.log('浏览器:', browser);
console.log('快照结果:', JSON.stringify(r, null, 2));

var checks = [
  [r.firstDoiSelector === "meta[name='citation_doi']", '内置规则 DOI 首选 citation_doi meta'],
  [r.doiValues[0] === EXPECTED_DOI, '站点规则首个 DOI 值来自 meta 而非参考文献锚文本'],
  [r.refAnchors >= 3, '参考文献区锚点被正确标记（closest 选择器生效）'],
  [r.totalAnchors === 4, '本文 DOI 链接 + 3 条参考文献链接均被读取'],
  [!r.textHasRefDoi && !r.textHasEncodedRef, '正文文本已剔除参考文献区'],
  [r.doi === EXPECTED_DOI, '真实 DOM 下 extract() 得到正确 DOI'],
  [r.source === 'site-rule' || r.source === 'highwire', 'DOI 来源为声明式层'],
  [r.journal === 'Nature Chemistry', '期刊名正确'],
  [r.confidence === 1, '置信度 1.00'],
  [r.cslOk === true, '真实浏览器 DOM 下 CSL 校验通过'],
  [r.cslText.indexOf('Deep reduction in electrosynthesis') !== -1 &&
    r.cslText.indexOf('doi:' + EXPECTED_DOI) !== -1, '导入 CSL 样式在浏览器内正确渲染'],
  [r.natureText.indexOf('(2026)') !== -1 && r.acsText.indexOf('https://doi.org/') !== -1,
    '内置 Nature / ACS 格式在浏览器内渲染正常']
];
var failed = 0;
checks.forEach(function (c) {
  console.log((c[0] ? '  ✓ ' : '  ✗ ') + c[1]);
  if (!c[0]) failed++;
});
try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (e) { /* 临时目录清理失败可忽略 */ }
console.log('\n真实 DOM 烟测：通过 ' + (checks.length - failed) + ' / 失败 ' + failed);
if (failed) process.exit(1);
