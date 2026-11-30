/* 30-readers.js —— DOM 适配层：把页面读成「可序列化快照」
 *
 * 重要（MV3 隔离世界）：内容脚本运行在 ISOLATED world，页面 JS 变量（window.__NEXT_DATA__
 * 等）不可直接读取，但 DOM 是共享的。因此本文件只通过 DOM API 读取：
 *   <meta> 标签、<script type="application/ld+json"> 的文本内容、itemprop 元素、
 *   <a href>、可见文本。既不注入 MAIN world，也不执行页面代码。
 * 快照对象是纯 JSON，可被 Node 测试直接构造，也便于排查解析问题。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});
  var N = DC.Normalize;

  /* 参考文献区块：其中的 DOI 属于被引文献，绝不能当成本文 DOI。
   * 实测 Nature 结构：<section data-title="References"><div data-container-section="references">
   * <ol class="c-article-references">，且链接带 data-track*="...reference"。 */
  var REF_SELECTORS = [
    '#references', '#bibliography', '#ref-list', '#Bib1-section',
    '.references', '.bibliography', '.c-article-references', '.article-references',
    '[data-container-section="references"]',
    'section[data-title="References"]',
    'section[aria-labelledby^="Bib"]',
    '[data-test="references"]', '[data-testid="references"]',
    '[data-track-component*="reference"]',
    '[data-track-context*="reference"]',
    '[data-track-action*="reference"]',
    '[data-track*="reference"]'
  ];
  var REF_CONTAINER_SELECTOR = REF_SELECTORS.join(',');

  function isReferenceEl(el) {
    if (!el || typeof el.closest !== 'function') return false;
    // 逐个判定：某个选择器语法若不被浏览器支持，不影响其余选择器生效
    for (var i = 0; i < REF_SELECTORS.length; i++) {
      try { if (el.closest(REF_SELECTORS[i])) return true; }
      catch (e) { /* 忽略单个非法选择器 */ }
    }
    return false;
  }

  function valueOf(el, opts) {
    if (!el) return '';
    opts = opts || {};
    var tag = String(el.tagName || '').toUpperCase();
    var attr = el.getAttribute ? el.getAttribute.bind(el) : function () { return null; };
    if (tag === 'META') return attr('content') || '';
    if (tag === 'TIME' && attr('datetime')) return attr('datetime');
    var content = attr('content');
    if (content) return content;
    // DOI / URL 字段应按链接地址取值，而不是锚文本（Nature 参考文献链接文本是 "Article"）
    if (opts.preferHref && tag === 'A') {
      var href = attr('href') || '';
      if (href) return href;
    }
    var txt = N.collapse(el.textContent || '');
    if (txt) return txt;
    if (tag === 'A') return attr('href') || '';
    return '';
  }

  function readMetaTags(doc) {
    var out = [];
    var nodes = doc.querySelectorAll('meta');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var name = el.getAttribute('name') || '';
      var property = el.getAttribute('property') || '';
      var itemprop = el.getAttribute('itemprop') || '';
      out.push({
        key: String(name || property || itemprop).toLowerCase(),
        name: name,
        property: property,
        itemprop: itemprop,
        content: el.getAttribute('content') || '',
        scheme: (el.getAttribute('scheme') || '').toLowerCase()
      });
    }
    return out;
  }

  function flattenJsonLd(value, out) {
    if (value === null || value === undefined) return out;
    if (Array.isArray(value)) {
      value.forEach(function (v) { flattenJsonLd(v, out); });
      return out;
    }
    if (typeof value !== 'object') return out;
    if (Array.isArray(value['@graph'])) {
      value['@graph'].forEach(function (v) { flattenJsonLd(v, out); });
    }
    out.push(value);
    return out;
  }

  function readJsonLd(doc) {
    var out = [];
    var nodes = doc.querySelectorAll('script[type="application/ld+json"], script[type="application/json"]');
    for (var i = 0; i < nodes.length; i++) {
      var raw = nodes[i].textContent || '';
      if (!N.collapse(raw)) continue;
      // 只提取已知结构化数据块，避免把无关的 application/json 当成文献元数据
      var type = (nodes[i].getAttribute('type') || '').toLowerCase();
      var id = (nodes[i].getAttribute('id') || '').toLowerCase();
      if (type !== 'application/ld+json' && id.indexOf('next_data') === -1) continue;
      try { flattenJsonLd(JSON.parse(raw), out); } catch (e) { /* 单个块解析失败不影响其他块 */ }
    }
    return out;
  }

  function readItemprops(doc) {
    var map = {};
    var nodes = doc.querySelectorAll('[itemprop]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var key = N.collapse(el.getAttribute('itemprop') || '').toLowerCase().split(/\s+/)[0];
      if (!key) continue;
      var v = valueOf(el);
      if (v) (map[key] = map[key] || []).push(v);
    }
    return map;
  }

  function readAnchors(doc) {
    var out = [];
    var nodes = doc.querySelectorAll('a[href]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      out.push({
        href: el.getAttribute('href') || '',
        text: N.collapse(el.textContent || ''),
        // 供 fromDoiText() 分级处理：参考文献链接不参与本文 DOI 提取
        ref: isReferenceEl(el)
      });
    }
    return out;
  }

  function readText(doc) {
    var body = doc.body;
    if (!body) return '';
    var clone = body.cloneNode ? body.cloneNode(true) : body;
    if (clone !== body) {
      try {
        ['script,style,noscript'].concat(REF_SELECTORS).forEach(function (sel) {
          var noise = clone.querySelectorAll(sel);
          for (var j = 0; j < noise.length; j++) {
            if (noise[j].parentNode) noise[j].parentNode.removeChild(noise[j]);
          }
        });
      } catch (e) { /* 选择器不支持时退回全文兜底 */ }
    }
    // detached clone 的 innerText 不可靠，统一用 textContent
    return N.collapse(clone.textContent || body.innerText || '').slice(0, 200000);
  }

  /* 站点规则：每个字段给一组 CSS 选择器，命中第一组有值的选择器即停止。
   * 选择器非法或页面结构变化时静默跳过，回落到通用解析层。 */
  function readDomValues(doc, rule) {
    var result = {};
    if (!rule || !rule.selectors) return result;
    Object.keys(rule.selectors).forEach(function (field) {
      if (DC.Model.FIELDS.indexOf(field) === -1) return;
      var selectors = rule.selectors[field];
      if (!Array.isArray(selectors)) selectors = [selectors];
      var values = [];
      for (var s = 0; s < selectors.length; s++) {
        try {
          var nodes = doc.querySelectorAll(String(selectors[s]));
          var vals = [];
          for (var i = 0; i < nodes.length; i++) {
            // 参考文献区元素不参与站点规则，否则 a[href*='doi.org'] 会命中上百条被引文献
            if (isReferenceEl(nodes[i])) continue;
            var v = valueOf(nodes[i], { preferHref: field === 'doi' || field === 'url' });
            if (v) vals.push(v);
          }
          if (vals.length) { values = vals; break; }
        } catch (e) { /* 选择器语法错误 → 忽略 */ }
      }
      result[field] = values;
    });
    return result;
  }

  function snapshot(doc, rule, opts) {
    opts = opts || {};
    return {
      url: opts.url || (doc.location && doc.location.href) || '',
      documentTitle: doc.title || '',
      metaList: readMetaTags(doc),
      jsonLd: readJsonLd(doc),
      itemprops: readItemprops(doc),
      anchors: readAnchors(doc),
      text: readText(doc),
      domValues: readDomValues(doc, rule)
    };
  }

  var api = {
    REF_SELECTORS: REF_SELECTORS,
    REF_CONTAINER_SELECTOR: REF_CONTAINER_SELECTOR,
    isReferenceEl: isReferenceEl,
    valueOf: valueOf,
    readMetaTags: readMetaTags,
    readJsonLd: readJsonLd,
    readItemprops: readItemprops,
    readAnchors: readAnchors,
    readText: readText,
    readDomValues: readDomValues,
    snapshot: snapshot
  };
  DC.Readers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
