/* 60-formats.js —— 规范化引文渲染（纯函数）
 *
 * 内置 13 种格式：5 种通用 + 8 种化学生物医学主流期刊格式。
 * 期刊格式的字段顺序、姓名缩写、分隔符依据官方 CSL 样式（见 tests/csl/）归纳，
 * 各 CSL 的 <info><link rel="documentation"> 均指向期刊官方投稿指南：
 *   nature.csl → nature.com/nature/for-authors/formatting-guide
 *   science.csl → science.org 的 instructions-preparing-initial-manuscript
 *   cell.csl → cell.com/cell/authors
 *   american-chemical-society.csl → doi:10.1021/acsguide (ACS Guide 2026)
 *   angewandte-chemie.csl → Wiley notice-to-authors
 *   royal-society-of-chemistry.csl → RSC prepare-your-article
 *   pnas.csl → pnas.org/site/authors/procedures.xhtml
 * 医学 Vancouver 依据 ICMJE Recommendations（dependent/icmje.csl 的官方文档链接）
 * 与 NLM/AMA 类独立样式的字段顺序。
 *
 * 说明：这些是「工程可用的简化实现」——期刊缩写优先取 citation_journal_abbrev，
 * 缺失时回落全称；斜体/粗体、标题 Title Case、增刊/电子资源标识、非拉丁姓名
 * 转写等未做完整实现，正式投稿请以期刊官方格式或文献管理工具校对。
 * 需要完全精确的期刊样式时，请导入该期刊的 .csl（选项页支持）。
 *
 * 导入的 CSL 走 DC.Csl 子集引擎，格式 id 形如 "csl:<styleId>"。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});
  var N = DC.Normalize;

  var GROUPS = ['通用', '化学', '生命科学 / 综合', '医学', '导入的 CSL'];

  var FORMATS = [
    { id: 'gbt7714', label: 'GB/T 7714-2015', group: '通用', hint: '主要责任者. 题名[J]. 刊名, 年, 卷(期): 页码. DOI:…' },
    { id: 'apa7', label: 'APA 7th', group: '通用', hint: 'Author, A. (Year). Title. Journal, Vol(Issue), pages. https://doi.org/…' },
    { id: 'ris', label: 'RIS（导入 EndNote / Zotero）', group: '通用', hint: 'TY/AU/TI/JO/PY/VL/IS/SP/EP/DO/ER' },
    { id: 'bibtex', label: 'BibTeX', group: '通用', hint: '@article{…}' },
    { id: 'compact', label: '紧凑单行', group: '通用', hint: '题名. 作者. 刊名, 年;卷(期):页码. doi:…' },

    { id: 'acs', label: 'ACS（JACS 等，ACS Guide 2026）', group: '化学',
      hint: '(1) Smith, A. B.; Jones, C. D. Title. J. Am. Chem. Soc. 2026, 142, 123–130. https://doi.org/…' },
    { id: 'angewandte', label: 'Angewandte Chemie Int. Ed.', group: '化学',
      hint: '1. A. Smith, B. Jones, "Title", Angew. Chem. Int. Ed. 59 (2026): 123–130.' },
    { id: 'rsc', label: 'RSC（Chem. Commun. 等）', group: '化学',
      hint: '1 A. Smith, B. Jones, Chem. Commun., 2026, 58, 123–130.' },

    { id: 'nature', label: 'Nature / Nature 系列', group: '生命科学 / 综合',
      hint: '1. Smith, J. A. & Jones, B. B. Title. Nat. Chem. 18, 1694–1707 (2026).' },
    { id: 'science', label: 'Science', group: '生命科学 / 综合',
      hint: '1. J. A. Smith, B. B. Jones, Title. Science 375, 123–130 (2022).' },
    { id: 'cell', label: 'Cell / Cell Press', group: '生命科学 / 综合',
      hint: '1. Smith, J.A., Jones, B.B. (2021). Title. Cell 184, 123–135. https://doi.org/…' },
    { id: 'pnas', label: 'PNAS', group: '生命科学 / 综合',
      hint: '1. Smith, J. A., Jones, B. B., Title. Proc. Natl. Acad. Sci. U.S.A. 118, 123–130 (2021).' },

    { id: 'vancouver', label: 'Vancouver / ICMJE（生物医学）', group: '医学',
      hint: '1. Smith JA, Jones BB. Title. Nat Med. 2026;18(10):1694–1707. doi:10.1038/…' }
  ];

  var CSL_PREFIX = 'csl:';

  /* ---------------- 通用姓名 / 字段助手 ---------------- */

  function nameParts(name) {
    var s = N.collapse(name);
    var i = s.indexOf(',');
    if (i !== -1) return { family: s.slice(0, i).trim(), given: s.slice(i + 1).trim() };
    var parts = s.split(/\s+/).filter(Boolean);
    if (parts.length > 1) { var family = parts.pop(); return { family: family, given: parts.join(' ') }; }
    return { family: s, given: '' };
  }

  function initials(given, dotted) {
    return given.split(/[\s.\-­‑]+/).filter(Boolean)
      .map(function (w) { return w.charAt(0).toUpperCase() + (dotted ? '.' : ''); })
      .join(dotted ? ' ' : ' ');
  }

  /* CSL 的 initialize-with：". " → "J. A."，"." → "J.A."，"" → "JA" */
  function initialsWith(given, sep) {
    var parts = String(given || '').replace(/\./g, ' ').split(/[\s\-­‑]+/).filter(Boolean);
    if (!parts.length) return '';
    return parts.map(function (w) { return w.charAt(0).toUpperCase() + sep; })
      .join('').replace(/\s+$/, '');
  }

  /* cfg: { init, delim, and, sort, sortSep, precedesLast, etAlMin, etAlUseFirst, etAl } */
  function renderNames(authors, cfg) {
    cfg = cfg || {};
    var list = authors || [];
    var min = cfg.etAlMin || 0;
    var useFirst = cfg.etAlUseFirst || 1;
    var truncated = min > 0 && list.length >= min && useFirst < list.length;
    var use = truncated ? list.slice(0, useFirst) : list;
    var arr = use.map(function (a, idx) {
      var p = nameParts(a);
      var gi = cfg.init !== undefined ? initialsWith(p.given, cfg.init) : p.given;
      var sort = cfg.sort === 'all' || (cfg.sort === 'first' && idx === 0);
      if (sort) return p.family + (gi ? (cfg.sortSep || ', ') + gi : '');
      return gi ? gi + ' ' + p.family : p.family;
    }).filter(Boolean);
    if (!arr.length) return '';
    var delim = cfg.delim !== undefined ? cfg.delim : ', ';
    var andStr = cfg.and === 'symbol' ? '&' : (cfg.and === 'text' ? 'and' : '');
    var text;
    if (arr.length === 1) text = arr[0];
    else if (!andStr) text = arr.join(delim);
    else {
      var last = arr.pop();
      var sep = (arr.length > 1 && cfg.precedesLast === 'never') ? ' ' : delim;
      text = arr.join(delim) + sep + andStr + ' ' + last;
    }
    if (truncated) text += (cfg.etAlBeforeDelim ? delim : ' ') + (cfg.etAl || 'et al.');
    return text;
  }

  function shortJournal(rec) { return rec.journalAbbr || rec.journal || '（未识别刊名）'; }
  function doiUrl(rec) { return rec.doi ? 'https://doi.org/' + rec.doi : ''; }
  function joinS(arr, sep) { return arr.filter(Boolean).join(sep); }
  // 缩写型作者（"Chen, W."）和缩写刊名（"Nat. Chem."）本身以句点结尾，避免补出 ".."
  function endSentence(s) { return /[.!?]$/.test(s) ? s : s + '.'; }

  /* ---------------- 五种通用格式（保持 v1.0.x 行为不变） ---------------- */

  function authorsGbt(authors, etAl) {
    var list = authors || [];
    var use = list.length > 3 ? list.slice(0, 3) : list;
    var s = use.map(function (a) {
      var p = nameParts(a);
      return p.family.toUpperCase() + (p.given ? ' ' + initials(p.given, false) : '');
    }).join(', ');
    if (list.length > 3) s += ', ' + (etAl || '等');
    return s;
  }

  function authorsApa(authors) {
    var list = (authors || []).map(function (a) {
      var p = nameParts(a);
      return p.family + (p.given ? ', ' + initials(p.given, true) : '');
    }).filter(Boolean);
    if (list.length === 0) return '';
    if (list.length === 1) return list[0];
    return list.slice(0, -1).join(', ') + ', & ' + list[list.length - 1];
  }

  function renderGbt(rec, opts) {
    opts = opts || {};
    var parts = [];
    var a = authorsGbt(rec.authors, opts.etAl);
    if (a) parts.push(a + '.');
    parts.push((rec.title || '（未识别题名）') + '[J].');
    var j = rec.journal || '（未识别刊名）';
    if (rec.year) j += ', ' + rec.year;
    if (rec.volume) { j += ', ' + rec.volume; if (rec.issue) j += '(' + rec.issue + ')'; }
    if (rec.pages) j += ': ' + rec.pages;
    parts.push(j + '.');
    if (rec.doi) parts.push('DOI:' + rec.doi + '.');
    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  function renderApa(rec) {
    var s = '';
    var a = authorsApa(rec.authors);
    if (a) s += a + ' ';
    s += '(' + (rec.year || 'n.d.') + '). ';
    s += (rec.title || 'Untitled') + '. ';
    var vip = [];
    if (rec.volume) vip.push(rec.volume + (rec.issue ? '(' + rec.issue + ')' : ''));
    if (rec.pages) vip.push(rec.pages);
    if (rec.journal) s += rec.journal + (vip.length ? ', ' + vip.join(', ') : '');
    else if (vip.length) s += vip.join(', ');
    s += '.';
    if (rec.doi) s += ' https://doi.org/' + rec.doi;
    return s.replace(/\s+/g, ' ').trim();
  }

  function renderRis(rec) {
    var L = ['TY  - JOUR'];
    (rec.authors || []).forEach(function (a) { L.push('AU  - ' + a); });
    L.push('TI  - ' + (rec.title || ''));
    if (rec.journal) { L.push('JO  - ' + rec.journal); L.push('JF  - ' + rec.journal); }
    if (rec.year) L.push('PY  - ' + rec.year);
    if (rec.volume) L.push('VL  - ' + rec.volume);
    if (rec.issue) L.push('IS  - ' + rec.issue);
    var pg = N.splitPages(rec.pages);
    if (pg[0]) L.push('SP  - ' + pg[0]);
    if (pg[1]) L.push('EP  - ' + pg[1]);
    if (rec.doi) { L.push('DO  - ' + rec.doi); L.push('UR  - https://doi.org/' + rec.doi); }
    else if (rec.url) L.push('UR  - ' + rec.url);
    if (rec.pmid) L.push('AN  - ' + rec.pmid);
    L.push('ER  - ');
    return L.join('\n');
  }

  function bibEscape(s) {
    return String(s || '')
      .replace(/[{}]/g, function (m) { return '\\' + m; })
      .replace(/([%&_#$])/g, '\\$1');
  }

  function bibKey(rec) {
    var family = nameParts((rec.authors || [])[0] || '').family.replace(/[^A-Za-z0-9]/g, '') || 'Anon';
    var year = rec.year || 'nd';
    var words = String(rec.title || '').split(/\s+/).filter(function (w) { return /[A-Za-z0-9\u4e00-\u9fa5]/.test(w); });
    var word = (words[0] || 'Article').replace(/[^A-Za-z0-9\u4e00-\u9fa5]/g, '');
    return family + year + word;
  }

  function renderBibtex(rec) {
    var entries = [
      ['title', bibEscape(rec.title)],
      ['author', (rec.authors || []).join(' and ')],
      ['journal', bibEscape(rec.journal)],
      ['year', rec.year],
      ['volume', rec.volume],
      ['number', rec.issue],
      ['pages', String(rec.pages || '').replace(/[–—]/g, '--')],
      ['doi', rec.doi],
      ['url', rec.doi ? 'https://doi.org/' + rec.doi : rec.url]
    ].filter(function (e) { return e[1]; });
    var body = entries.map(function (e) { return '  ' + e[0] + ' = {' + e[1] + '}'; }).join(',\n');
    return '@article{' + bibKey(rec) + ',\n' + body + '\n}';
  }

  function renderCompact(rec) {
    var bits = [rec.title || '（未识别题名）'];
    if ((rec.authors || []).length) bits.push(rec.authors.join('; '));
    var j = [rec.journal, rec.year].filter(Boolean).join(', ');
    if (rec.volume) j += (j ? ';' : '') + rec.volume + (rec.issue ? '(' + rec.issue + ')' : '');
    if (rec.pages) j += ':' + rec.pages;
    if (j) bits.push(j);
    if (rec.doi) bits.push('doi:' + rec.doi);
    return bits.join('. ') + '.';
  }

  /* ---------------- 八种期刊格式 ---------------- */

  /* Nature：1. Family, A. A. & Family, B. B. Title. Nat. Chem. 18, 1694–1707 (2026).
   * ≥6 位作者取首位 + "et al."（nature.csl et-al-min=6 / et-al-use-first=1）。 */
  function renderNature(rec) {
    var a = renderNames(rec.authors, {
      init: '. ', delim: ', ', and: 'symbol', sort: 'all', sortSep: ', ',
      precedesLast: 'never', etAlMin: 6, etAlUseFirst: 1
    });
    var bits = [];
    if (a) bits.push(endSentence(a));
    bits.push((rec.title || 'Untitled') + '.');
    var core = [shortJournal(rec)];
    if (rec.volume) core.push(rec.volume + ',');
    if (rec.pages) core.push(rec.pages);
    core.push('(' + (rec.year || 'n.d.') + ')');
    bits.push(core.join(' '));
    return '1. ' + bits.join(' ') + '.';
  }

  /* Science：1. A. A. Smith, B. B. Jones, Title. Science 375, 123–130 (2022). */
  function renderScience(rec) {
    var a = renderNames(rec.authors, {
      init: '. ', delim: ', ', precedesLast: 'always'
    });
    var head = joinS([a, rec.title || 'Untitled'], ', ');
    var det = joinS([joinS([shortJournal(rec), rec.volume], ' '), rec.pages], ', ');
    return '1. ' + head + '. ' + det + ' (' + (rec.year || 'n.d.') + ').';
  }

  /* Cell：1. Smith, J.A., Jones, B.B. (2021). Title. Cell 184, 123–135. https://doi.org/… */
  function renderCell(rec) {
    var a = renderNames(rec.authors, {
      init: '.', delim: ', ', and: 'text', sort: 'all', sortSep: ', ',
      precedesLast: 'always', etAlMin: 11, etAlUseFirst: 10
    });
    var s = '1. ' + (a ? a + ' ' : '') + '(' + (rec.year || 'n.d.') + ').';
    s += ' ' + (rec.title || 'Untitled') + '.';
    s += ' ' + joinS([joinS([shortJournal(rec), rec.volume], ' '), rec.pages], ', ') + '.';
    var u = doiUrl(rec);
    if (u) s += ' ' + u;
    return s;
  }

  /* ACS：(1) Smith, A. B.; Jones, C. D. Title. J. Am. Chem. Soc. 2026, 142, 123–130. https://doi.org/… */
  function renderAcs(rec) {
    var a = renderNames(rec.authors, {
      init: '. ', delim: '; ', sort: 'all', sortSep: ', ', precedesLast: 'always'
    });
    var vol = rec.volume ? rec.volume + (rec.issue ? ' (' + rec.issue + ')' : '') : '';
    var tail = joinS([rec.year, vol, rec.pages], ', ');
    var s = '(1) ' + (a ? endSentence(a) + ' ' : '') + (rec.title || 'Untitled') + '. ' +
      shortJournal(rec) + (tail ? ' ' + tail : '') + '.';
    var u = doiUrl(rec);
    if (u) s += ' ' + u;
    return s;
  }

  /* Angewandte：1. A. Smith, B. Jones, "Title", Angew. Chem. Int. Ed. 59 (2026): 123–130. */
  function renderAngewandte(rec) {
    var a = renderNames(rec.authors, {
      init: '. ', delim: ', ', precedesLast: 'always',
      etAlMin: 7, etAlUseFirst: 3
    });
    var s = '1. ' + a + ', "' + (rec.title || 'Untitled') + '", ' +
      shortJournal(rec) + (rec.volume ? ' ' + rec.volume : '') +
      ' (' + (rec.year || 'n.d.') + ')' + (rec.pages ? ': ' + rec.pages : '');
    var u = doiUrl(rec);
    if (u) s += ', ' + u;
    return s + '.';
  }

  /* RSC：1 A. Smith, B. Jones, Chem. Commun., 2026, 58, 123–130. */
  function renderRsc(rec) {
    var a = renderNames(rec.authors, {
      init: '. ', delim: ', ', and: 'text', precedesLast: 'never'
    });
    return '1 ' + a + ', ' + joinS([
      shortJournal(rec), rec.year, rec.volume, rec.pages
    ], ', ') + '.';
  }

  /* PNAS：1. Smith, J. A., Jones, B. B., Title. PNAS 118, 123–130 (2021). */
  function renderPnas(rec) {
    var a = renderNames(rec.authors, {
      init: '. ', delim: ', ', sortSep: ' ', precedesLast: 'always',
      etAlMin: 6, etAlUseFirst: 1, etAlBeforeDelim: true
    });
    var det = joinS([joinS([shortJournal(rec), rec.volume], ' '),
      rec.pages], ', ');
    return '1. ' + a + ', ' + (rec.title || 'Untitled') + '. ' +
      det + ' (' + (rec.year || 'n.d.') + ').';
  }

  /* Vancouver / ICMJE：1. Smith JA, Jones BB. Title. Nat Med. 2026;18(10):1694–1707. doi:… */
  function renderVancouver(rec) {
    var a = renderNames(rec.authors, {
      init: '', delim: ', ', sort: 'all', sortSep: ' ', precedesLast: 'always',
      etAlMin: 7, etAlUseFirst: 6
    });
    var s = '1. ' + (a ? endSentence(a) + ' ' : '') + (rec.title || 'Untitled') + '. ' +
      endSentence(shortJournal(rec));
    if (rec.year) s += ' ' + rec.year;
    if (rec.volume) s += ';' + rec.volume;
    if (rec.issue) s += '(' + rec.issue + ')';
    if (rec.pages) s += ':' + rec.pages;
    s += '.';
    if (rec.doi) s += ' doi:' + rec.doi;
    return s;
  }

  var BUILTIN_RENDERERS = {
    gbt7714: function (rec, opts) { return renderGbt(rec, opts); },
    apa7: renderApa,
    ris: renderRis,
    bibtex: renderBibtex,
    compact: renderCompact,
    nature: renderNature,
    science: renderScience,
    cell: renderCell,
    acs: renderAcs,
    angewandte: renderAngewandte,
    rsc: renderRsc,
    pnas: renderPnas,
    vancouver: renderVancouver
  };

  /* ---------------- 格式注册表 / CSL 分发 ---------------- */

  function normalizeStyles(cslStyles) {
    if (!cslStyles) return [];
    if (Array.isArray(cslStyles)) return cslStyles;
    return Object.keys(cslStyles).map(function (k) { return cslStyles[k]; });
  }

  function byId(id) {
    for (var i = 0; i < FORMATS.length; i++) if (FORMATS[i].id === id) return FORMATS[i];
    return null;
  }

  /* 返回可渲染的格式描述。导入样式丢失时明确回落到 GB/T 7714，不会把错误文本写进剪贴板。 */
  function resolve(formatId, cslStyles) {
    var f = byId(formatId);
    if (f) return { id: f.id, kind: 'builtin', label: f.label, warning: '' };
    if (String(formatId || '').indexOf(CSL_PREFIX) === 0) {
      var sid = String(formatId).slice(CSL_PREFIX.length);
      var styles = normalizeStyles(cslStyles);
      for (var i = 0; i < styles.length; i++) {
        if (styles[i] && styles[i].id === sid) {
          return { id: formatId, kind: 'csl', label: styles[i].title || sid,
            style: styles[i], warning: '' };
        }
      }
      return { id: 'gbt7714', kind: 'builtin', label: 'GB/T 7714-2015',
        warning: '所选 CSL 样式已不存在，已回落到 GB/T 7714；请在设置页重新导入。' };
    }
    return { id: 'gbt7714', kind: 'builtin', label: 'GB/T 7714-2015', warning: '' };
  }

  /* 下拉框数据源：内置按 group 排序，导入样式追加为「导入的 CSL」组。 */
  function listFormats(cslStyles) {
    var list = FORMATS.map(function (f) {
      return { id: f.id, label: f.label, hint: f.hint, group: f.group, kind: 'builtin' };
    });
    normalizeStyles(cslStyles).forEach(function (s) {
      if (!s || !s.id) return;
      list.push({
        id: CSL_PREFIX + s.id,
        label: s.title || s.id,
        hint: '导入的 CSL 样式 · ' + (s.id || '') + '（子集渲染，详见设置页说明）',
        group: '导入的 CSL',
        kind: 'csl'
      });
    });
    return list;
  }

  function renderCsl(rec, style, opts) {
    if (!DC.Csl) throw new Error('CSL 引擎未加载');
    var text = DC.Csl.render(rec, style.xml || style, opts);
    return text;
  }

  function render(rec, formatId, opts) {
    rec = rec || DC.Model.createEmptyRecord();
    opts = opts || {};
    var target = resolve(formatId, opts.cslStyles);
    if (target.kind === 'csl') {
      try {
        var text = renderCsl(rec, target.style, opts);
        if (text) return text;
      } catch (e) { /* 落到通用格式，避免把异常文本写进剪贴板 */ }
      return renderGbt(rec, opts);
    }
    var fn = BUILTIN_RENDERERS[target.id] || renderGbt;
    return fn(rec, opts);
  }

  var api = {
    FORMATS: FORMATS,
    GROUPS: GROUPS,
    CSL_PREFIX: CSL_PREFIX,
    nameParts: nameParts,
    initialsWith: initialsWith,
    renderNames: renderNames,
    authorsGbt: authorsGbt,
    authorsApa: authorsApa,
    listFormats: listFormats,
    resolve: resolve,
    render: render,
    renderGbt: renderGbt,
    renderApa: renderApa,
    renderRis: renderRis,
    renderBibtex: renderBibtex,
    renderCompact: renderCompact,
    renderNature: renderNature,
    renderScience: renderScience,
    renderCell: renderCell,
    renderAcs: renderAcs,
    renderAngewandte: renderAngewandte,
    renderRsc: renderRsc,
    renderPnas: renderPnas,
    renderVancouver: renderVancouver
  };
  DC.Formats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
