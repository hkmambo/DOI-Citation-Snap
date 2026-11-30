/* 10-model.js —— 引文记录模型：字段、合并策略、来源追溯、置信度 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  /* journalAbbr 是期刊缩写（citation_journal_abbrev），仅供需要短刊名的
   * 期刊引文格式与 CSL 的 form="short" 使用；权重为 0，不影响置信度。 */
  var FIELDS = ['doi', 'title', 'authors', 'journal', 'journalAbbr', 'year',
    'volume', 'issue', 'pages', 'url', 'pmid'];

  var WEIGHTS = {
    doi: 0.30, title: 0.20, authors: 0.15, journal: 0.12,
    year: 0.10, volume: 0.05, issue: 0.02, pages: 0.06
  };

  function createEmptyRecord() {
    return {
      doi: '', title: '', authors: [], journal: '', journalAbbr: '', year: '',
      volume: '', issue: '', pages: '', url: '', pmid: '',
      sources: {}
    };
  }

  function isEmpty(v) {
    if (v === null || v === undefined) return true;
    if (Array.isArray(v)) return v.filter(function (x) { return String(x || '').trim(); }).length === 0;
    return String(v).trim() === '';
  }

  /* 写入单个字段。默认「首个非空值获胜」，override:true 时强制覆盖。
   * 每个字段记录来源层，便于在 UI 中显示「依据」与人工核对。 */
  function put(rec, key, value, source, opts) {
    if (FIELDS.indexOf(key) === -1 || isEmpty(value)) return false;
    var v = Array.isArray(value)
      ? value.map(function (x) { return String(x).trim(); }).filter(Boolean)
      : String(value).trim();
    var currentEmpty = Array.isArray(v) ? (rec[key] || []).length === 0 : isEmpty(rec[key]);
    if (!currentEmpty && !(opts && opts.override)) return false;
    rec[key] = v;
    rec.sources[key] = source || 'unknown';
    return true;
  }

  function merge(rec, partial, source) {
    if (!partial) return rec;
    FIELDS.forEach(function (key) {
      if (Object.prototype.hasOwnProperty.call(partial, key)) {
        put(rec, key, partial[key], source);
      }
    });
    return rec;
  }

  function score(rec) {
    var s = 0;
    Object.keys(WEIGHTS).forEach(function (key) {
      if (!isEmpty(rec[key])) s += WEIGHTS[key];
    });
    s = Math.round(s * 100) / 100;
    var label;
    if (!rec.doi && !rec.title) label = '未识别';
    else if (s >= 0.85) label = '完整';
    else if (s >= 0.60) label = '可用';
    else if (s >= 0.30) label = '部分';
    else label = '片段';
    return { value: s, label: label };
  }

  function sourceSummary(rec) {
    var counts = {};
    Object.keys(rec.sources).forEach(function (k) {
      var src = rec.sources[k];
      counts[src] = (counts[src] || 0) + 1;
    });
    return counts;
  }

  var api = {
    FIELDS: FIELDS,
    WEIGHTS: WEIGHTS,
    createEmptyRecord: createEmptyRecord,
    isEmpty: isEmpty,
    put: put,
    merge: merge,
    score: score,
    sourceSummary: sourceSummary
  };
  DC.Model = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
