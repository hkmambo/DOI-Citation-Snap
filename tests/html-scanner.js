/* tests/html-scanner.js —— 轻量 HTML → 快照扫描器（仅用于测试夹具）
 * 用正则抽取 <meta> / <script type="application/ld+json"> / <a href> / 可见文本，
 * 生成与 30-readers.js 相同形状的纯 JSON 快照，因此 Node 端无需 jsdom 即可验证全链路。
 * 站点规则选择器命中结果用 opts.domValues 显式模拟（真实 DOM 由浏览器烟测覆盖）。
 */
'use strict';

function parseAttrs(str) {
  var attrs = {};
  var re = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  var m;
  while ((m = re.exec(str)) !== null) {
    attrs[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : m[4]);
  }
  return attrs;
}

function collapse(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

function stripTags(s) {
  return String(s || '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ');
}

function flattenJsonLd(value, out) {
  if (value == null) return out;
  if (Array.isArray(value)) { value.forEach(function (v) { flattenJsonLd(v, out); }); return out; }
  if (typeof value !== 'object') return out;
  if (Array.isArray(value['@graph'])) value['@graph'].forEach(function (v) { flattenJsonLd(v, out); });
  out.push(value);
  return out;
}

function scan(html, opts) {
  opts = opts || {};
  html = String(html || '');

  var metaList = [];
  var metaRe = /<meta\b([^>]*)>/gi;
  var m;
  while ((m = metaRe.exec(html)) !== null) {
    var a = parseAttrs(m[1]);
    metaList.push({
      key: String(a.name || a.property || a.itemprop || '').toLowerCase(),
      name: a.name || '',
      property: a.property || '',
      itemprop: a.itemprop || '',
      content: a.content || '',
      scheme: (a.scheme || '').toLowerCase()
    });
  }

  var jsonLd = [];
  var scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  while ((m = scriptRe.exec(html)) !== null) {
    var sa = parseAttrs(m[1]);
    var type = (sa.type || '').toLowerCase();
    var id = (sa.id || '').toLowerCase();
    if (type !== 'application/ld+json' && id.indexOf('next_data') === -1) continue;
    try { flattenJsonLd(JSON.parse(m[2]), jsonLd); } catch (e) { /* 忽略坏块 */ }
  }

  var anchors = [];
  var aRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  while ((m = aRe.exec(html)) !== null) {
    var aa = parseAttrs(m[1]);
    anchors.push({ href: aa.href || '', text: collapse(stripTags(m[2])) });
  }

  var titleM = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);

  return {
    url: opts.url || '',
    documentTitle: titleM ? collapse(stripTags(titleM[1])) : '',
    metaList: metaList,
    jsonLd: jsonLd,
    itemprops: opts.itemprops || {},
    anchors: anchors,
    text: collapse(stripTags(html)).slice(0, 200000),
    domValues: opts.domValues || {}
  };
}

module.exports = { scan: scan, parseAttrs: parseAttrs, stripTags: stripTags };
