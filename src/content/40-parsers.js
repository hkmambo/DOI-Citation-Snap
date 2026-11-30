/* 40-parsers.js —— 纯函数解析层（不依赖 DOM，可直接 Node 测试）
 * 每层返回一个「部分记录」，由 70-extractor.js 按优先级合并。
 * 依据：Highwire Press / Google Scholar citation_* 标签、Dublin Core、
 *       schema.org JSON-LD、schema.org microdata、Open Graph、doi.org 链接。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});
  var N = DC.Normalize;

  function firstMeta(list, keys) {
    for (var i = 0; i < keys.length; i++) {
      for (var j = 0; j < (list || []).length; j++) {
        var m = list[j];
        if (m.key === keys[i] && m.content) return m.content;
      }
    }
    return '';
  }

  function allMeta(list, keys) {
    var out = [];
    (list || []).forEach(function (m) {
      if (keys.indexOf(m.key) !== -1 && m.content) out.push(m.content);
    });
    return out;
  }

  function firstDoi(list) {
    for (var i = 0; i < (list || []).length; i++) {
      var d = N.cleanDoi(list[i]);
      if (d) return d;
    }
    return '';
  }

  /* ---- 1. Highwire / Google Scholar (citation_*)：期刊页最常见、字段最全 ---- */
  function fromHighwire(metaList) {
    var p = {};
    var title = firstMeta(metaList, ['citation_title', 'citation_article_title', 'citation_inbook_title']);
    var authors = allMeta(metaList, ['citation_author']);
    if (!authors.length) {
      var joined = firstMeta(metaList, ['citation_authors']);
      if (joined) authors = joined.split(/;\s*/).filter(Boolean);
    }
    var journal = firstMeta(metaList, ['citation_journal_title', 'citation_conference_title', 'citation_journal_abbrev']);
    // 实测 Nature Chemistry 页面提供 citation_journal_abbrev="Nat. Chem."，
    // 期刊格式与 CSL 的 form="short" 需要它；缺失时回落到全称。
    var journalAbbr = firstMeta(metaList, ['citation_journal_abbrev', 'citation_journal_abbreviation']);
    // 实测 Nature 页面除 citation_doi 外还有 <meta name="doi">、prism.doi、
    // dc.identifier；Springer / Elsevier 也常用 prism.doi。统一在此层读取。
    var doi = firstMeta(metaList, [
      'citation_doi', 'citation_doi_url', 'citation_doi_id',
      'doi', 'prism.doi', 'dc.identifier', 'dcterms.identifier'
    ]);
    var volume = firstMeta(metaList, ['citation_volume']);
    var issue = firstMeta(metaList, ['citation_issue', 'citation_number']);
    var year = firstMeta(metaList, ['citation_publication_date', 'citation_date', 'citation_online_date']);
    var sp = firstMeta(metaList, ['citation_firstpage', 'citation_spage']);
    var ep = firstMeta(metaList, ['citation_lastpage', 'citation_epage']);
    var rawPages = firstMeta(metaList, ['citation_pages', 'citation_pagination']);
    var pmid = firstMeta(metaList, ['citation_pmid']);
    var landing = firstMeta(metaList, ['citation_fulltext_html_url', 'citation_abstract_html_url']);

    if (title) p.title = title;
    if (authors.length) p.authors = authors;
    if (journal) p.journal = journal;
    if (journalAbbr) p.journalAbbr = journalAbbr;
    if (doi) p.doi = doi;
    if (volume) p.volume = volume;
    if (issue) p.issue = issue;
    if (year) p.year = year;
    var pages = N.buildPages(sp, ep, rawPages);
    if (pages) p.pages = pages;
    if (pmid) p.pmid = pmid;
    if (landing) p.url = landing;
    return p;
  }

  /* ---- 2. Dublin Core：Google Scholar 明确建议仅作为最后手段，故优先级较低 ---- */
  function fromDublinCore(metaList) {
    var p = {};
    var title = firstMeta(metaList, ['dc.title', 'dcterms.title', 'dc:title']);
    var authors = allMeta(metaList, ['dc.creator', 'dcterms.creator', 'dc:creator']);
    if (!authors.length) authors = allMeta(metaList, ['dc.contributor', 'dcterms.contributor']);
    var journal = firstMeta(metaList, [
      'dc.relation.ispartof', 'dcterms.ispartof', 'dc.source', 'dcterms.source', 'dc.publisher'
    ]);
    var year = firstMeta(metaList, [
      'dc.issued', 'dcterms.issued', 'dc.date.issued', 'dc.date', 'dcterms.date', 'dc:date'
    ]);
    var volume = firstMeta(metaList, ['dc.citation.volume', 'dcterms.citation.volume', 'citation.volume']);
    var issue = firstMeta(metaList, ['dc.citation.issue', 'dc.citation.number', 'citation.issue']);
    var sp = firstMeta(metaList, ['dc.citation.spage', 'citation.spage']);
    var ep = firstMeta(metaList, ['dc.citation.epage', 'citation.epage']);
    var raw = firstMeta(metaList, ['dc.citation.pages', 'citation.pages']);

    var identifiers = metaList.filter(function (m) {
      return ['dc.identifier', 'dcterms.identifier', 'dc:identifier'].indexOf(m.key) !== -1;
    });
    var preferred = identifiers.filter(function (m) { return /doi/.test(m.scheme || '') || /^doi\s*:/i.test(m.content); });
    var doi = firstDoi(preferred.map(function (m) { return m.content; })) ||
              firstDoi(identifiers.map(function (m) { return m.content; }));

    if (title) p.title = title;
    if (authors.length) p.authors = authors;
    if (journal) p.journal = journal;
    if (year) p.year = year;
    if (volume) p.volume = volume;
    if (issue) p.issue = issue;
    if (doi) p.doi = doi;
    var pages = N.buildPages(sp, ep, raw);
    if (pages) p.pages = pages;
    return p;
  }

  /* ---- 3. schema.org JSON-LD ---- */
  function typeList(node) {
    var t = node && node['@type'];
    if (Array.isArray(t)) return t.map(String);
    return [String(t || '')];
  }

  function pickArticleNode(nodes) {
    var best = null, bestScore = -1;
    (nodes || []).forEach(function (node) {
      if (!node || typeof node !== 'object') return;
      var types = typeList(node);
      var score = 0;
      if (types.some(function (t) { return /scholarlyarticle/i.test(t); })) score = 100;
      else if (types.some(function (t) { return /journalarticle/i.test(t); })) score = 95;
      else if (types.some(function (t) { return /article/i.test(t); })) score = 70;
      else if (types.some(function (t) { return /creativework/i.test(t); })) score = 30;
      if (score === 0 || !(node.headline || node.name)) return;
      if (node.author) score += 3;
      if (score > bestScore) { bestScore = score; best = node; }
    });
    return best;
  }

  function objectName(v) {
    if (!v) return '';
    if (typeof v === 'string') return v;
    if (Array.isArray(v)) return objectName(v[0]);
    if (v.name) return String(v.name);
    if (v.familyName || v.givenName) {
      return [v.familyName || '', v.givenName || ''].filter(Boolean).join(', ');
    }
    return '';
  }

  function toAuthorList(v) {
    if (!v) return [];
    var arr = Array.isArray(v) ? v : [v];
    // 统一输出字符串（Model.put 会把数组元素转为字符串，传对象会变成 "[object Object]"）
    return arr.map(function (a) {
      if (a && typeof a === 'object' && (a.familyName || a.family || a.givenName || a.given)) {
        return [a.familyName || a.family || '', a.givenName || a.given || '']
          .filter(Boolean).join(', ');
      }
      return objectName(a);
    }).filter(Boolean);
  }

  function doiFromIdentifiers(node) {
    var ids = []
      .concat(node.identifier || [], node.sameAs || [], node.url || [], node['@id'] || [])
      .concat(node.doi || []);
    for (var i = 0; i < ids.length; i++) {
      var x = ids[i];
      if (x && typeof x === 'object') {
        var d = N.cleanDoi(x.value);
        if (d) return d;
      } else {
        var d2 = N.cleanDoi(x);
        if (d2) return d2;
      }
    }
    return '';
  }

  function fromJsonLd(nodes) {
    var node = pickArticleNode(nodes);
    if (!node) return {};
    var p = {};
    var part = node.isPartOf || node.periodical || node.journal;
    if (Array.isArray(part)) part = part[0];
    var partObj = (part && typeof part === 'object') ? part : {};

    var title = node.headline || node.name || node.alternativeHeadline;
    var authors = toAuthorList(node.author || node.creator);
    // 不用 publisher.name 兜底：出版社名（Elsevier / Wiley）不是期刊名，会污染引文
    var journal = partObj.name || objectName(node['container-title']) || '';
    var year = node.datePublished || node.dateCreated || node.dateModified;
    var volume = node.volumeNumber || node.volume || partObj.volumeNumber;
    var issue = node.issueNumber || node.issue || partObj.issueNumber;
    var pages = N.buildPages(node.pageStart, node.pageEnd, node.pagination || node.page);
    var doi = doiFromIdentifiers(node);

    if (title) p.title = Array.isArray(title) ? title[0] : title;
    if (authors.length) p.authors = authors;
    if (journal) p.journal = journal;
    if (year) p.year = year;
    if (volume) p.volume = volume;
    if (issue) p.issue = issue;
    if (pages) p.pages = pages;
    if (doi) p.doi = doi;
    if (node.url) p.url = Array.isArray(node.url) ? node.url[0] : node.url;
    return p;
  }

  /* ---- 4. schema.org microdata (itemprop) ---- */
  function fromMicrodata(itemprops) {
    itemprops = itemprops || {};
    function first(k) { return (itemprops[k] || [])[0] || ''; }
    var p = {};
    var title = first('headline') || first('name');
    var authors = (itemprops.author || itemprops.creator || []).slice();
    var journal = first('ispartof') || first('publication') || first('journal');
    var pages = N.buildPages(first('pagestart'), first('pageend'), first('pagination') || first('page'));
    if (title) p.title = title;
    if (authors.length) p.authors = authors;
    if (journal) p.journal = journal;
    if (first('datepublished')) p.year = first('datepublished');
    if (first('volumenumber') || first('volume')) p.volume = first('volumenumber') || first('volume');
    if (first('issuenumber') || first('issue')) p.issue = first('issuenumber') || first('issue');
    if (pages) p.pages = pages;
    var doi = N.cleanDoi(first('doi') || first('sameas') || first('url'));
    if (doi) p.doi = doi;
    if (first('url')) p.url = first('url');
    return p;
  }

  /* ---- 5. Open Graph（低置信度兜底，主要补 og:title / 发布时间 / 站点名）---- */
  function fromOpenGraph(metaList) {
    var p = {};
    var t = firstMeta(metaList, ['og:title', 'twitter:title']);
    var j = firstMeta(metaList, ['og:site_name', 'og:journal']);
    var y = firstMeta(metaList, ['article:published_time', 'og:updated_time', 'article:modified_time']);
    var u = firstMeta(metaList, ['og:url', 'twitter:url']);
    var d = firstMeta(metaList, ['og:doi', 'twitter:doi']);
    if (t) p.title = t;
    if (j) p.journal = j;
    if (y) p.year = y;
    if (u) p.url = u;
    if (d) p.doi = d;
    return p;
  }

  /* ---- 6. DOI 文本 / 链接兜底（分级，避免把参考文献 DOI 当成本文 DOI）----
   * tier 1：明确声明 DOI 的 meta；tier 2：其它 meta + 非参考文献区链接；
   * tier 3：正文可见文本（readers 已移除参考文献容器）；tier 4：URL。
   * citation_reference* 与 a.ref=true 一律排除。
   * 每个候选单独走 cleanDoi，才能处理 %2F 编码的 doi.org 链接。 */
  var DOI_META_KEYS = /^(?:citation_doi(?:_url|_id)?|doi|prism\.doi|dc\.identifier|dcterms\.identifier|og:doi|twitter:doi)$/;

  function fromDoiText(snap) {
    var metaTier = [], otherMeta = [];
    (snap.metaList || []).forEach(function (m) {
      if (!m.content || /^citation_reference/.test(m.key)) return;
      if (DOI_META_KEYS.test(m.key)) metaTier.push(m.content);
      else otherMeta.push(m.content);
    });

    var linkTier = [];
    (snap.anchors || []).forEach(function (a) {
      if (a.ref) return;
      linkTier.push(a.href, a.text);
    });

    var articleId = N.articleIdFromUrl(snap.url);
    function pick(list) {
      var found = [];
      for (var i = 0; i < list.length; i++) {
        var d = N.cleanDoi(list[i]);
        if (d) found.push(d);
      }
      // 有多个候选时，优先选与 URL 中文章 ID 一致的那个（不凭空构造 DOI）
      if (articleId) {
        for (var j = 0; j < found.length; j++) {
          if (found[j].toLowerCase().indexOf(articleId) !== -1) return found[j];
        }
      }
      return found[0] || '';
    }

    var doi = pick(metaTier) ||
              pick(otherMeta.concat(linkTier)) ||
              N.findDoi(snap.text || '') ||
              N.findDoi(snap.documentTitle || '') ||
              N.doiFromUrl(snap.url || '');
    return doi ? { doi: doi } : {};
  }

  function fromUrl(url) {
    return url ? { url: url } : {};
  }

  /* ---- 0. 站点规则：用户可配置的 CSS 选择器命中结果 ---- */
  function fromSiteRule(domValues) {
    domValues = domValues || {};
    function first(k) { return (domValues[k] || [])[0] || ''; }
    function all(k) { return (domValues[k] || []).slice(); }
    var p = {};
    ['title', 'journal', 'year', 'volume', 'issue', 'pages', 'url', 'pmid'].forEach(function (k) {
      var v = first(k);
      if (v) p[k] = v;
    });
    // 只校验 readDomValues() 选出的「第一个命中选择器的第一个值」。
    // 不能在候选列表里继续找看起来像 DOI 的值：Nature 参考文献中
    // 第 11 条的锚文本是完整的 doi.org URL，会被误当成本文 DOI。
    // 首值无效就整层放弃 DOI，交给后续声明式 meta 层补齐。
    var doi = N.cleanDoi(first('doi'));
    if (doi) p.doi = doi;
    var authors = all('authors');
    if (authors.length) p.authors = authors;
    return p;
  }

  var api = {
    firstMeta: firstMeta,
    allMeta: allMeta,
    fromHighwire: fromHighwire,
    fromDublinCore: fromDublinCore,
    fromJsonLd: fromJsonLd,
    pickArticleNode: pickArticleNode,
    fromMicrodata: fromMicrodata,
    fromOpenGraph: fromOpenGraph,
    fromDoiText: fromDoiText,
    fromUrl: fromUrl,
    fromSiteRule: fromSiteRule
  };
  DC.Parsers = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
