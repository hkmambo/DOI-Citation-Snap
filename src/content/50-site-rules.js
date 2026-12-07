/* 50-site-rules.js —— 内置站点规则 + 主机匹配 + 规则校验
 *
 * 注意（关键假设）：下列 CSS 选择器依据各出版社「常见」页面结构归纳，属于启发式示例，
 * 未逐站对线上页面做过实时校验，因此每条规则标注 verified:false。出版社改版后，
 * 请在选项页按当前 DOM 调整选择器；通用层（citation_* / JSON-LD / DOI 正则）始终兜底。
 * 规则只作为「本地数据」随扩展打包或由用户手工录入，绝不从远程服务器加载代码或配置，
 * 以满足 MV3 禁止远程托管代码、以及商店审核的最小权限要求。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  var DEFAULT_RULES = [
    {
      id: 'nature', label: 'Nature Portfolio', host: 'nature.com', priority: 90,
      enabled: true, builtin: true, verified: false,
      notes: '2026-11-27 实测 s41557-026-02249-9：citation_*/prism.*/dc.identifier/<meta name="doi"> 齐全；页面没有 a[data-track-action="view doi"]，而 a[href*="doi.org"] 的 110 条链接全部位于 <section data-title="References"> 参考文献区。DOI 一律以 meta 为准，链接只作兜底。2026-12-07 实测 s41586-026-11141-y：整段 li 文本混有 ORCID/na1/单位编号，作者只取 data-test="author-name" 锚文本，meta 兜底。',
      selectors: {
        title: ["h1.c-article-title", "h1[data-test='article-title']", "meta[name='citation_title']"],
        authors: ["[data-test='author-name']", "meta[name='citation_author']"],
        journal: ["[data-test='journal-title']", "a[data-test='journal-link']", "meta[name='citation_journal_title']"],
        year: ["time[itemprop='datePublished']", "meta[name='citation_publication_date']"],
        volume: ["[data-test='volume']", "meta[name='citation_volume']"],
        issue: ["[data-test='issue']", "meta[name='citation_issue']"],
        pages: ["[data-test='page-range']", "meta[name='citation_pagination']"],
        doi: ["a[data-track-action='view doi']", "a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'science', label: 'Science / AAAS', host: 'science.org', priority: 90,
      enabled: true, builtin: true, verified: false,
      notes: 'Science 系列站点常见 core- 前缀类名；citation_* 通常完整。',
      selectors: {
        title: ["h1#article-title", "h1.core-title", "meta[name='citation_title']"],
        authors: ["a[data-testid='author-name']", ".contributor-list .name", "meta[name='citation_author']"],
        journal: ["meta[name='citation_journal_title']", ".journal-title"],
        year: ["meta[name='citation_publication_date']", "time[datetime]"],
        volume: ["meta[name='citation_volume']"],
        issue: ["meta[name='citation_issue']"],
        pages: ["meta[name='citation_pagination']"],
        doi: ["a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'sciencemag', label: 'Science (legacy sciencemag.org)', host: 'sciencemag.org', priority: 80,
      enabled: true, builtin: true, verified: false,
      notes: '旧域名，结构与 science.org 类似。',
      selectors: {
        title: ["h1.article-title", "meta[name='citation_title']"],
        authors: [".author-name", "meta[name='citation_author']"],
        journal: ["meta[name='citation_journal_title']"],
        year: ["meta[name='citation_publication_date']"],
        doi: ["a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'cell', label: 'Cell Press / Cell', host: 'cell.com', priority: 90,
      enabled: true, builtin: true, verified: false,
      notes: 'Cell Press 页面常含 citation_pdf_url 与 citation_doi；标题可能在 h1.article-header__title。',
      selectors: {
        title: ["h1.article-header__title", "h1.article-title", "meta[name='citation_title']"],
        authors: [".author-list .author", "a.author-link", "meta[name='citation_author']"],
        journal: ["meta[name='citation_journal_title']", ".publication-title"],
        year: ["meta[name='citation_publication_date']"],
        volume: ["meta[name='citation_volume']"],
        issue: ["meta[name='citation_issue']"],
        pages: ["meta[name='citation_pagination']"],
        doi: ["a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'acs', label: 'ACS Publications', host: 'acs.org', priority: 90,
      enabled: true, builtin: true, verified: false,
      notes: 'pubs.acs.org 文章页普遍带完整 Highwire meta；DOI 常直接写在 URL 路径 /doi/10.1021/... 中。',
      selectors: {
        title: ["h1.article-title", "h1.article_article-title", "meta[name='citation_title']"],
        authors: ["a[href*='/action/doSearch']", ".article-authors a", "meta[name='citation_author']"],
        journal: ["meta[name='citation_journal_title']"],
        year: ["meta[name='citation_publication_date']"],
        volume: ["meta[name='citation_volume']"],
        issue: ["meta[name='citation_issue']"],
        pages: ["meta[name='citation_pagination']"],
        doi: ["a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'springer', label: 'SpringerLink', host: 'springer.com', priority: 85,
      enabled: true, builtin: true, verified: false,
      notes: 'link.springer.com 的 citation_* / DC 标签较全；标题 h1.c-article-title。2026-12-07 实测 s41586-026-11141-y（Nature）：ul.c-article-author-list li 的 textContent 带 ORCID 链接、na1 共同第一作者脚注与单位上标，作者改取 data-test="author-name" 锚文本；通用层 parseAuthors() 另有保守清洗兜底。',
      selectors: {
        title: ["h1.c-article-title", "h1.ArticleTitle", "meta[name='citation_title']"],
        authors: ["ul.c-article-author-list li", "a[data-test='author-name']", "meta[name='citation_author']"],
        journal: ["[data-test='journal-title']", "meta[name='citation_journal_title']"],
        year: ["meta[name='citation_publication_date']"],
        volume: ["meta[name='citation_volume']"],
        issue: ["meta[name='citation_issue']"],
        pages: ["meta[name='citation_pagination']"],
        doi: ["a[data-test='doi-link']", "a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'wiley', label: 'Wiley Online Library', host: 'wiley.com', priority: 85,
      enabled: true, builtin: true, verified: false,
      notes: 'onlinelibrary.wiley.com 常见 citation_*；卷期页码在 .volume-issue 内。',
      selectors: {
        title: ["h1.citation__title", "h1.article-title", "meta[name='citation_title']"],
        authors: [".author-name", "a[href*='author']", "meta[name='citation_author']"],
        journal: ["meta[name='citation_journal_title']", ".journal-title"],
        year: ["meta[name='citation_publication_date']"],
        volume: ["meta[name='citation_volume']"],
        issue: ["meta[name='citation_issue']"],
        pages: ["meta[name='citation_pagination']"],
        doi: ["a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'sciencedirect', label: 'Elsevier ScienceDirect', host: 'sciencedirect.com', priority: 85,
      enabled: true, builtin: true, verified: false,
      notes: 'ScienceDirect 以 JSON-LD / 页面内嵌数据为主，meta 不一定完整；标题 #screen-reader-main-title / h1。',
      selectors: {
        title: ["h1#screen-reader-main-title", "h1.article-title", "h1", "meta[name='citation_title']"],
        authors: [".author-group .author", "#author-group .author", "meta[name='citation_author']"],
        journal: [".publication-title", "a.publication-title-link", "meta[name='citation_journal_title']"],
        year: ["meta[name='citation_publication_date']", "time[datetime]"],
        volume: [".volume-issue", "meta[name='citation_volume']"],
        pages: [".article-page-range", "meta[name='citation_pagination']"],
        doi: ["a[href*='doi.org']", ".doi", "meta[name='citation_doi']"]
      }
    },
    {
      id: 'generic', label: '通用回退（任意站点）', host: '*', priority: 1,
      enabled: true, builtin: true, verified: false,
      notes: '未列入白名单的站点：依靠 h1 / doi.org 链接 + 通用 meta 层；配合 activeTab 手动注入使用。',
      selectors: {
        title: ["h1[itemprop='headline']", "h1.article-title", "h1", "meta[property='og:title']"],
        journal: ["meta[name='citation_journal_title']", "meta[property='og:site_name']"],
        year: ["meta[name='citation_publication_date']", "time[datetime]"],
        doi: ["a[href*='doi.org']", "meta[name='citation_doi']"]
      }
    }
  ];

  /* 所有内置规则的 DOI 字段统一把「声明式 meta」提到最前。
   * 之前把 a[href*='doi.org'] 排在 meta 之前，导致参考文献链接锚文本
   * （"Article"）先占位，citation_doi 被永久挡住 —— 这是线上失败的直接原因。
   * 用户自定义规则保持原样，不做改写。 */
  var DOI_META_SELECTORS = [
    "meta[name='citation_doi']",
    "meta[name='doi']",
    "meta[name='prism.doi']",
    "meta[name='dc.identifier']"
  ];
  DEFAULT_RULES.forEach(function (r) {
    var cur = (r.selectors && r.selectors.doi) || [];
    if (!Array.isArray(cur)) cur = [cur];
    r.selectors.doi = DOI_META_SELECTORS.concat(cur.filter(function (s) {
      return DOI_META_SELECTORS.indexOf(s) === -1;
    }));
  });

  var DEFAULT_IDS = DEFAULT_RULES.map(function (r) { return r.id; });

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function escapeRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  /* 支持 'nature.com'（含子域）、'*.springer.com'、'link.*.com'、'*' */
  function hostMatches(host, pattern) {
    var h = String(host || '').toLowerCase().trim();
    var p = String(pattern || '').toLowerCase().trim();
    if (!p || p === '*') return true;
    if (p.indexOf('*.') === 0) {
      var base = p.slice(2);
      return h === base || h.slice(-(base.length + 1)) === '.' + base;
    }
    if (p.indexOf('*') !== -1) {
      var re = new RegExp('^' + p.split('*').map(escapeRe).join('.*') + '$');
      return re.test(h);
    }
    return h === p || h.slice(-(p.length + 1)) === '.' + p;
  }

  function pickRule(host, rules) {
    var matched = (rules || []).filter(function (r) {
      return r && r.enabled !== false && hostMatches(host, r.host);
    });
    matched.sort(function (a, b) { return (b.priority || 0) - (a.priority || 0); });
    return matched[0] || null;
  }

  /* 校验用户录入规则：字段白名单、选择器类型、单条 storage.sync 8KB 配额 */
  function validateRule(rule) {
    var errors = [];
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) {
      return { ok: false, errors: ['规则必须是 JSON 对象'] };
    }
    if (!rule.id || !/^[A-Za-z0-9._-]{1,48}$/.test(rule.id)) {
      errors.push('id 必须为 1–48 位字母/数字/点/下划线/连字符');
    }
    if (!rule.host || typeof rule.host !== 'string' || rule.host.length > 253) {
      errors.push('host 必须为非空字符串（≤253 字符）');
    }
    if (!rule.selectors || typeof rule.selectors !== 'object' || Array.isArray(rule.selectors)) {
      errors.push('selectors 必须为对象');
    } else {
      Object.keys(rule.selectors).forEach(function (k) {
        if (DC.Model.FIELDS.indexOf(k) === -1) { errors.push('未知字段: ' + k); return; }
        var v = rule.selectors[k];
        if (typeof v === 'string') v = [v];
        if (!Array.isArray(v) || v.length === 0 || v.some(function (x) { return typeof x !== 'string' || !x.trim(); })) {
          errors.push('字段 ' + k + ' 的 selectors 必须是非空字符串数组');
          return;
        }
        if (v.some(function (x) { return x.length > 400; })) errors.push('字段 ' + k + ' 存在过长选择器');
        if (v.length > 20) errors.push('字段 ' + k + ' 选择器数量超过 20');
      });
    }
    if (rule.priority !== undefined && (typeof rule.priority !== 'number' || !isFinite(rule.priority))) {
      errors.push('priority 必须为有限数字');
    }
    var bytes = JSON.stringify(rule).length + String(rule.id || '').length + 5;
    if (bytes > 8000) errors.push('单条规则超过 storage.sync 约 8KB/项配额（当前约 ' + bytes + ' 字节）');
    return { ok: errors.length === 0, errors: errors };
  }

  function sanitizeRule(rule) {
    var r = clone(rule);
    r.id = String(r.id).trim();
    r.host = String(r.host).trim();
    r.priority = typeof r.priority === 'number' ? r.priority : 50;
    r.enabled = r.enabled !== false;
    return r;
  }

  var api = {
    DEFAULT_RULES: DEFAULT_RULES,
    DEFAULT_IDS: DEFAULT_IDS,
    clone: clone,
    hostMatches: hostMatches,
    pickRule: pickRule,
    validateRule: validateRule,
    sanitizeRule: sanitizeRule
  };
  DC.SiteRules = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
