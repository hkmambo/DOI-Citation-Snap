/* 70-extractor.js —— 编排解析层：按优先级合并 → 规范化 → 置信度 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  function hostFromUrl(url) {
    var m = String(url || '').match(/^[a-z]+:\/\/([^/:?#]+)/i);
    return m ? m[1].toLowerCase() : '';
  }

  function extract(snap, options) {
    snap = snap || {};
    var opts = options || {};
    var prefs = opts.prefs || {};
    var rules = (opts.rules && opts.rules.length) ? opts.rules : DC.SiteRules.DEFAULT_RULES;
    var url = snap.url || opts.url || '';
    var host = hostFromUrl(url) || opts.host || '';
    var rule = opts.rule || DC.SiteRules.pickRule(host, rules);

    var P = DC.Parsers;
    var N = DC.Normalize;
    var rec = DC.Model.createEmptyRecord();
    var order = Array.isArray(prefs.layerOrder) && prefs.layerOrder.length
      ? prefs.layerOrder : DC.LAYER_ORDER;
    var producers = {
      'site-rule': function () { return P.fromSiteRule(snap.domValues); },
      'highwire': function () { return P.fromHighwire(snap.metaList); },
      'jsonld': function () { return P.fromJsonLd(snap.jsonLd); },
      'dublin-core': function () { return P.fromDublinCore(snap.metaList); },
      'microdata': function () { return P.fromMicrodata(snap.itemprops); },
      'opengraph': function () { return P.fromOpenGraph(snap.metaList); },
      'doi-text': function () { return P.fromDoiText(snap); },
      'url': function () { return P.fromUrl(url); }
    };
    var hits = [];
    var errors = [];
    var doiByLayer = {};

    /* 关键：字段级校验必须在合并之前做。
     * 模型是「首个非空值获胜」，若站点规则给出锚文本 "Article" 之类的脏值，
     * 它会先占住 doi 字段，后续 citation_doi 永远写不进来；末端再 cleanDoi
     * 只会把脏值清成空串，表现为「DOI 未识别」。 */
    function sanitize(partial) {
      if (!partial) return partial;
      var out = Object.assign({}, partial);
      if (Object.prototype.hasOwnProperty.call(out, 'doi')) {
        var d = N.cleanDoi(out.doi);
        if (d) out.doi = d;
        else delete out.doi; // 无效值不占位，让后续层有机会补齐
      }
      return out;
    }

    order.forEach(function (layer) {
      var fn = producers[layer];
      if (!fn) return;
      try {
        var before = JSON.stringify(rec);
        var part = sanitize(fn());
        if (part && part.doi) doiByLayer[layer] = part.doi;
        DC.Model.merge(rec, part, layer);
        if (JSON.stringify(rec) !== before) hits.push(layer);
      } catch (e) {
        // 单层失败不影响其他层（站点改版时尤其重要）
        errors.push({ layer: layer, error: String((e && e.message) || e) });
      }
    });

    /* DOI 纠偏：citation_doi / JSON-LD / DC 是出版社对「本文」的明确声明，
     * 可信度高于 CSS 选择器抓到的链接（后者可能落在参考文献区，且格式合法）。
     * 站点规则仍可覆盖 title/journal 等显示字段，但 DOI 冲突时以声明式元数据为准。 */
    if (rec.sources.doi === 'site-rule') {
      var AUTHORITATIVE = ['highwire', 'jsonld', 'dublin-core', 'microdata', 'opengraph'];
      for (var i = 0; i < AUTHORITATIVE.length; i++) {
        var candidate = doiByLayer[AUTHORITATIVE[i]];
        // 仅当两者不一致时才纠偏；一致时保留站点规则自己的来源标记
        if (candidate && candidate !== rec.doi) {
          rec.doi = candidate;
          rec.sources.doi = AUTHORITATIVE[i];
          break;
        }
      }
    }

    // 统一在末端做规范化，避免多层重复清洗导致信息损失
    rec.doi = N.cleanDoi(rec.doi) || N.doiFromUrl(url);
    rec.year = N.parseYear(rec.year);
    rec.volume = N.cleanVolume(rec.volume);
    rec.issue = N.cleanIssue(rec.issue);
    rec.pages = N.buildPages('', '', rec.pages);
    rec.title = N.cleanTitle(rec.title);
    rec.journal = N.cleanJournal(rec.journal);
    rec.journalAbbr = N.cleanJournalAbbrev(rec.journalAbbr);
    rec.authors = N.parseAuthors(rec.authors, prefs.authorNameOrder || 'auto');
    rec.url = rec.url || url;

    if (!rec.title && snap.documentTitle) {
      var t = N.cleanTitle(snap.documentTitle);
      if (t.length >= 12) {
        rec.title = t;
        rec.sources.title = 'document-title';
        hits.push('document-title');
      }
    }

    return {
      ok: true,
      data: rec,
      confidence: DC.Model.score(rec),
      sources: DC.Model.sourceSummary(rec),
      layerHits: hits,
      layerErrors: errors,
      ruleId: rule ? rule.id : null,
      host: host,
      url: url
    };
  }

  /* Crossref 补全：只填缺失字段，不覆盖页面上已读到的值 */
  function mergeMissing(rec, partial, source) {
    if (!partial) return rec;
    DC.Model.FIELDS.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(partial, k)) {
        DC.Model.put(rec, k, partial[k], source || 'crossref');
      }
    });
    return rec;
  }

  var api = { hostFromUrl: hostFromUrl, extract: extract, mergeMissing: mergeMissing };
  DC.Extractor = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
