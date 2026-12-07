/* scripts/build_author_fixture.js —— 从真实 Springer Nature 页面生成作者回归夹具
 * 运行： node scripts/build_author_fixture.js
 * 输入：工作区根目录 nature-s41586-026-11141-y.html（2026-12-07 curl 保存）
 * 输出：tests/live/springer-nature-s41586-026-11141-y.json
 *
 * 夹具保留两种作者形态：
 *   domValues.authors  —— 修复后规则命中的 data-test="author-name" 锚文本
 *   authorListTexts    —— 旧规则命中的整段 li 文本（含 ORCID / na1 / 单位上标），
 *                         用于验证 20-normalize.js 的通用清洗兜底
 */
'use strict';

var fs = require('fs');
var path = require('path');
var scanner = require('../tests/html-scanner.js');

var src = path.join(__dirname, '..', '..', 'nature-s41586-026-11141-y.html');
var dest = path.join(__dirname, '..', 'tests', 'live', 'springer-nature-s41586-026-11141-y.json');

function strip(s) {
  return scanner.stripTags(s).replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();
}

function collect(html, re) {
  var out = [];
  var m;
  while ((m = re.exec(html)) !== null) {
    var v = strip(m[1]);
    if (v) out.push(v);
  }
  return out;
}

var html = fs.readFileSync(src, 'utf8');
var anchors = collect(html, /<a\b[^>]*data-test=["']author-name["'][^>]*>([\s\S]*?)<\/a>/gi);
var ul = html.match(/<ul[^>]*c-article-author-list[^>]*>([\s\S]*?)<\/ul>/i);
var items = ul ? collect(ul[1], /<li[^>]*>([\s\S]*?)<\/li>/gi) : [];

var snap = scanner.scan(html, {
  url: 'https://link.springer.com/article/10.1038/s41586-026-11141-y',
  domValues: { authors: anchors }
});
snap.capturedAt = '2026-12-07';
snap.authorListTexts = items;

fs.writeFileSync(dest, JSON.stringify(snap, null, 2));
console.log('written:', path.relative(path.join(__dirname, '..'), dest));
console.log('author-name anchors:', anchors.length);
console.log('raw li texts:', items.length);
