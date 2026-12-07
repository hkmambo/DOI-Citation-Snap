/* 20-normalize.js —— 纯函数：DOI / 作者 / 日期 / 卷期页 / 标题 的规范化 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  /* DOI 名称 = 前缀(以 10. 开头) + "/" + 后缀（ISO 26324 / DOI Foundation）。
   * 这里的 10.\d{4,9} 是面向期刊论文的保守启发式，不是 ISO 全量语法；
   * 出版社页面上的 DOI 绝大多数来自 citation_doi / citation_doi_url / doi.org 链接，
   * 正则仅用于兜底。含尖括号的历史型 DOI 由站点规则或 meta 标签兜底。 */
  /* 排除 ? & #：URL 查询串 / 片段不属于 DOI 后缀。
   * 真实页面出现过 10.1038/xxx%26subjmeta%3D...（DOI 与查询参数粘连），
   * 不截断会把整串当成 DOI。 */
  var DOI_RE = /10\.\d{4,9}\/[^\s"'<>?&#]+/gi;
  // 单次匹配用非全局正则，避免 cleanDoi() 重置 findDoi() 的 lastIndex
  var DOI_RE_ONCE = /10\.\d{4,9}\/[^\s"'<>?&#]+/i;

  var ENTITIES = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'",
    '&#39;': "'", '&nbsp;': ' ', '&ndash;': '–', '&mdash;': '—',
    '&hellip;': '…', '&laquo;': '«', '&raquo;': '»'
  };

  function decodeEntities(s) {
    return String(s == null ? '' : s).replace(/&(?:#x?[0-9a-f]+|#\d+|[a-z]+);/gi, function (m) {
      var lower = m.toLowerCase();
      if (ENTITIES[lower]) return ENTITIES[lower];
      try {
        if (/^&#x/i.test(m)) return String.fromCodePoint(parseInt(m.slice(3, -1), 16));
        if (/^&#/i.test(m)) return String.fromCodePoint(parseInt(m.slice(2, -1), 10));
      } catch (e) { /* 保持原样 */ }
      return m;
    });
  }

  function collapse(s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  }

  /* 去掉句末标点；仅当闭合括号「多余」时才剥离，避免破坏含括号的合法 DOI 后缀 */
  function trimTrailing(s) {
    var out = String(s || '');
    out = out.replace(/[.,;:!?，。；：、"']+$/g, '');
    [['(', ')'], ['[', ']'], ['{', '}']].forEach(function (p) {
      while (out.charAt(out.length - 1) === p[1]) {
        var opens = out.split(p[0]).length - 1;
        var closes = out.split(p[1]).length - 1;
        if (closes > opens) out = out.slice(0, -1);
        else break;
      }
    });
    return out.replace(/[.,;:!?，。；：、"']+$/g, '');
  }

  function isValidDoi(s) {
    return /^10\.\d{4,9}\/\S+$/.test(String(s || ''));
  }

  function cleanDoi(input) {
    if (!input) return '';
    var s = collapse(String(input));
    s = s.replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, '');
    s = s.replace(/^doi\s*:\s*/i, '');
    // 出版社常把 DOI 中的 "/" 编码为 %2F，例如
    // https://doi.org/10.1038%2Fs41557-026-02249-9；先解码再匹配。
    s = safeDecode(s);
    s = s.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, '');
    s = s.replace(/^["'`]+|["'`]+$/g, '');
    var m = DOI_RE_ONCE.exec(s);
    if (!m) return '';
    var doi = trimTrailing(m[0]);
    return isValidDoi(doi) ? doi : '';
  }

  function findDoi(text) {
    // 用局部正则，避免与 cleanDoi() 共享 lastIndex 造成死循环
    var re = /10\.\d{4,9}\/[^\s"'<>?&#]+/gi;
    var s = safeDecode(String(text == null ? '' : text));
    var m;
    while ((m = re.exec(s)) !== null) {
      var doi = cleanDoi(m[0]);
      if (doi) return doi;
    }
    return '';
  }

  function safeDecode(s) {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  }

  /* 从文章 URL 中取文章 ID，仅用于在多个 DOI 候选之间排序（不凭空造 DOI） */
  function articleIdFromUrl(url) {
    var m = String(url || '').match(/\/articles?\/([A-Za-z0-9][A-Za-z0-9._()-]{5,})(?:[/?#]|$)/i);
    return m ? m[1].toLowerCase() : '';
  }

  function doiFromUrl(url) {
    if (!url) return '';
    var s = String(url);
    var resolver = s.match(/^https?:\/\/(?:dx\.)?doi\.org\/(.+)$/i);
    if (resolver) return cleanDoi(safeDecode(resolver[1].split(/[?#]/)[0]));
    return findDoi(safeDecode(s));
  }

  function parseYear(v) {
    if (v == null) return '';
    var m = String(v).match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/);
    return m ? m[1] : '';
  }

  /* Springer Nature 作者列表的 textContent 会混入排版噪声：
   *   "Xin Gao ORCID: orcid.org/0000-0002-0911-3656 1 ,"
   *   "Naixin Qian 1 na1 ,"    （na1 = 共同第一作者脚注）
   *   "Teresa Head-Gordon ORCID: orcid.org/... 2 , 3 , 7 &"
   * 其中 ORCID 链接、单位编号、na1 脚注、结尾的 ,/& 都不是姓名。
   * 这里只做保守清洗：删标识符/脚注/尾随标点，不动姓名本身。 */
  function cleanAuthorName(s) {
    var n = collapse(decodeEntities(s));
    if (!n) return '';
    // "…" / "et al." 是作者列表的省略占位，不是作者
    if (/^(?:et al\.?|等|…|\.\.\.)$/i.test(n)) return '';
    // ORCID 标记与 URL（ORCID 末位可能是 X；后面粘连的编号一并吞掉）
    n = n.replace(/\bORCID\s*:\s*/gi, '');
    n = n.replace(/orcid\.org\/[0-9X-]+/gi, '');
    n = n.replace(/https?:\/\/[^\s]*orcid\.org\/\S+/gi, '');
    // 共同第一作者脚注：na1 / na2 ...
    n = n.replace(/\bna\d+\b/gi, '');
    // 单位上标编号： 1 / 2 , 3 / 7，含空格分隔的连续编号
    n = n.replace(/\s+\d+\b(?:\s*[,，]?\s*\d+\b)*/g, '');
    // 紧贴姓氏的上标数字：Qian1 → Qian（前面已删 naN，不会误伤）
    n = n.replace(/([A-Za-z])\d+\b/g, '$1');
    // 尾随的 et al. / 等 / 分隔符 / 与号 / 省略号
    n = n.replace(/[,，]?\s*(?:et al\.?|等)\s*$/i, '');
    n = n.replace(/[\s,，;&…]+$/g, '');
    return collapse(n);
  }

  /* 作者统一为「规范字符串」：优先 "Family, Given"；无逗号时保留原样
   * （中文姓名、团体作者不应被强行拆分）。 */
  function parseAuthors(list, order) {
    if (!list) return [];
    var arr = Array.isArray(list) ? list : [list];
    var out = [];
    arr.forEach(function (item) {
      var name;
      if (item && typeof item === 'object') {
        if (item.familyName || item.family || item.givenName || item.given) {
          name = [item.familyName || item.family || '', item.givenName || item.given || '']
            .filter(Boolean).join(', ');
        } else {
          name = collapse(decodeEntities(item.name || item['@value'] || ''));
        }
      } else {
        name = collapse(decodeEntities(item));
      }
      name = cleanAuthorName(name);
      if (!name) return;
      name = name.replace(/\s*[,，]\s*(?:et al\.?|等)\s*$/i, '').trim();
      if (name.indexOf(',') === -1 && order === 'last-first') {
        var parts = name.split(/\s+/);
        if (parts.length > 1) {
          var family = parts.pop();
          name = family + ', ' + parts.join(' ');
        }
      }
      if (name) out.push(name);
    });
    return out.filter(function (n, i) { return out.indexOf(n) === i; });
  }

  var SITE_SUFFIX = /(?:^|\s)(nature|nature portfolio|science|cell|cell press|acs|pubs\.acs\.org|springer|springerlink|springer nature|wiley|wiley online library|elsevier|sciencedirect|rsc|pnas|jstor|pubmed|oxford academic|taylor\s*&\s*francis)(?:\s|$|[.,:|])/i;

  function cleanTitle(s) {
    var t = collapse(decodeEntities(s));
    if (!t) return '';
    var parts = t.split(/\s*[|｜]\s*/);
    if (parts.length > 1 && SITE_SUFFIX.test(parts[parts.length - 1])) {
      t = parts.slice(0, -1).join(' | ').trim();
    }
    t = t.replace(/\s+[-–—]\s+(?:Nature|Science|Cell|ACS|Springer|Wiley|Elsevier|ScienceDirect)\b.*$/i, '');
    return t.replace(/[\s.,;:，。；：]+$/g, '').trim();
  }

  function cleanJournal(s) {
    var j = collapse(decodeEntities(s));
    if (!j) return '';
    var parts = j.split(/\s*[|｜]\s*/);
    if (parts.length > 1) j = parts[0].trim();
    j = j.replace(/^(?:home|journal|期刊)\s*[:：>》]\s*/i, '');
    j = j.replace(/\s*[,，]\s*(?:19|20)\d{2}\b.*$/, '');
    return j.replace(/[\s.,;:，。；：]+$/g, '').trim();
  }

  /* 期刊缩写（citation_journal_abbrev="Nat. Chem."）的末尾句点是缩写的一部分，
   * 不能沿用 cleanJournal 的去尾标点逻辑，否则会变成 "Nat. Chem"。 */
  function cleanJournalAbbrev(s) {
    var j = collapse(decodeEntities(s));
    if (!j) return '';
    j = j.split(/\s*[|｜]\s*/)[0].trim();
    j = j.replace(/^(?:home|journal|期刊)\s*[:：>》]\s*/i, '');
    return j.replace(/[\s,;:，。；：]+$/g, '').trim();
  }

  function cleanVolume(v) {
    return collapse(String(v == null ? '' : v))
      .replace(/^(?:vol(?:ume)?\.?|卷)\s*[:.]?\s*/i, '')
      .replace(/[\s.,;:]+$/g, '');
  }

  function cleanIssue(v) {
    return collapse(String(v == null ? '' : v))
      .replace(/^(?:no\.?|issue|iss\.?|number|期)\s*[:.]?\s*/i, '')
      .replace(/[\s.,;:]+$/g, '');
  }

  function buildPages(sp, ep, raw) {
    var r = collapse(String(raw == null ? '' : raw));
    if (r) {
      var m = r.match(/(\d+[A-Za-z]?)\s*(?:[-–—~]|\bto\b|至)\s*(\d+[A-Za-z]?)/i);
      if (m) return m[1] + '–' + m[2];
      return r;
    }
    var a = collapse(String(sp == null ? '' : sp));
    var b = collapse(String(ep == null ? '' : ep));
    if (a && b) return a === b ? a : a + '–' + b;
    return a || b || '';
  }

  function splitPages(pages) {
    var m = String(pages || '').match(/^([^\s–—-]+)\s*[–—-]\s*(.+)$/);
    return m ? [m[1], m[2]] : [String(pages || ''), ''];
  }

  var api = {
    DOI_RE: DOI_RE,
    decodeEntities: decodeEntities,
    collapse: collapse,
    trimTrailing: trimTrailing,
    isValidDoi: isValidDoi,
    cleanDoi: cleanDoi,
    findDoi: findDoi,
    safeDecode: safeDecode,
    articleIdFromUrl: articleIdFromUrl,
    doiFromUrl: doiFromUrl,
    parseYear: parseYear,
    cleanAuthorName: cleanAuthorName,
    parseAuthors: parseAuthors,
    cleanTitle: cleanTitle,
    cleanJournal: cleanJournal,
    cleanJournalAbbrev: cleanJournalAbbrev,
    cleanVolume: cleanVolume,
    cleanIssue: cleanIssue,
    buildPages: buildPages,
    splitPages: splitPages
  };
  DC.Normalize = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
