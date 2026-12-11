/* tests/run-tests.js —— Node 端验证用例（无需 jsdom / 无需安装依赖）
 * 运行： node tests/run-tests.js
 * 覆盖：六层解析 × 7 类出版社夹具、站点规则优先级、参考文献 DOI 防误判、
 *       DOI 规范化、主机匹配、规则校验、五种引文格式、置信度、
 *       站点规则存储合并与版本迁移（v1.0.2）、Springer Nature 作者 ORCID/na1 清洗（2026-12-07）。
 */
'use strict';

var path = require('path');
var fs = require('fs');
[
  '00-namespace', '10-model', '20-normalize', '30-readers',
  '40-parsers', '50-site-rules', '60-formats', '65-csl', '70-extractor'
].forEach(function (name) {
  require(path.join(__dirname, '..', 'src', 'content', name + '.js'));
});
require(path.join(__dirname, '..', 'src', 'shared', 'update-check.js'));
require(path.join(__dirname, '..', 'src', 'shared', 'i18n.js'));
require(path.join(__dirname, '..', 'src', 'shared', 'theme.js'));
require(path.join(__dirname, '..', 'src', 'shared', 'storage.js'));

var DC = globalThis.DoiCopier;
var scanner = require('./html-scanner');
var fixtures = require('./fixtures');

var passed = 0, failed = 0, current = '';

function section(name) { current = name; console.log('\n── ' + name); }
function ok(cond, label, detail) {
  if (cond) { passed++; console.log('  ✓ ' + label); }
  else { failed++; console.log('  ✗ ' + label + (detail ? '\n      ' + detail : '')); }
}
function eq(actual, expected, label) {
  ok(actual === expected, label, 'expected=' + JSON.stringify(expected) + ' actual=' + JSON.stringify(actual));
}
function truthy(v, label) { ok(!!v, label, 'actual=' + JSON.stringify(v)); }

/* ---------- 1. 夹具：端到端解析 ---------- */
section('出版社夹具端到端解析（' + fixtures.length + ' 例）');

fixtures.forEach(function (fx) {
  var snap = scanner.scan(fx.html, {
    url: fx.url,
    domValues: fx.domValues || {},
    itemprops: fx.itemprops || {}
  });
  var host = DC.Extractor.hostFromUrl(fx.url);
  var rules = DC.SiteRules.DEFAULT_RULES;
  var rule = DC.SiteRules.pickRule(host, rules);
  var out = DC.Extractor.extract(snap, {
    prefs: Object.assign({}, DC.Storage.DEFAULT_PREFS),
    rules: rules, rule: rule, host: host
  });
  var r = out.data;
  var e = fx.expect || {};
  var problems = [];

  Object.keys(e).forEach(function (key) {
    if (key === 'hitsIncludes' || key === 'source' || key === 'confidenceMin' || key === 'confidenceLabel') return;
    if (key === 'ruleId') {
      if (out.ruleId !== e[key]) problems.push('ruleId ' + out.ruleId + '≠' + e[key]);
    } else if (key === 'authorsCount') {
      if (r.authors.length !== e[key]) problems.push('authorsCount ' + r.authors.length + '≠' + e[key]);
    } else if (key === 'authorsFirst') {
      if (r.authors[0] !== e[key]) problems.push('authorsFirst ' + JSON.stringify(r.authors[0]) + '≠' + JSON.stringify(e[key]));
    } else if (r[key] !== e[key]) {
      problems.push(key + ' ' + JSON.stringify(r[key]) + '≠' + JSON.stringify(e[key]));
    }
  });
  if (e.source) {
    Object.keys(e.source).forEach(function (k) {
      if (r.sources[k] !== e.source[k]) problems.push('sources.' + k + ' ' + r.sources[k] + '≠' + e.source[k]);
    });
  }
  (e.hitsIncludes || []).forEach(function (h) {
    if (out.layerHits.indexOf(h) === -1) problems.push('缺少命中层 ' + h);
  });
  if (e.confidenceMin != null && out.confidence.value < e.confidenceMin) {
    problems.push('置信度 ' + out.confidence.value + ' < ' + e.confidenceMin);
  }
  if (e.confidenceLabel && out.confidence.label !== e.confidenceLabel) {
    problems.push('置信度标签 ' + out.confidence.label + '≠' + e.confidenceLabel);
  }
  ok(problems.length === 0, fx.name, problems.join('；') +
    '\n      doi=' + JSON.stringify(r.doi) + ' title=' + JSON.stringify(r.title) +
    ' hits=' + out.layerHits.join(',') + ' conf=' + out.confidence.value);
});

/* ---------- 2. DOI 规范化 ---------- */
section('DOI 规范化与兜底');
var N = DC.Normalize;
eq(N.cleanDoi('https://doi.org/10.1038/nature12373'), '10.1038/nature12373', 'doi.org URL → DOI');
eq(N.cleanDoi('doi: 10.1021/jacs.1c00001'), '10.1021/jacs.1c00001', 'doi: 前缀 → DOI');
eq(N.cleanDoi('10.1016/j.cell.2020.01.001.'), '10.1016/j.cell.2020.01.001', '去除句末句点');
eq(N.cleanDoi('10.1038/nature12373)'), '10.1038/nature12373', '去除多余右括号');
eq(N.cleanDoi('10.1002/(SICI)1097-0142(1998)82:1'), '10.1002/(SICI)1097-0142(1998)82:1', '保留平衡的括号后缀');
eq(N.cleanDoi('not a doi'), '', '非 DOI 输入返回空');
eq(N.doiFromUrl('https://dx.doi.org/10.1186%2Fs13321-019-0385-9'), '10.1186/s13321-019-0385-9', 'dx.doi.org + %2F 解码');
eq(N.doiFromUrl('https://pubs.acs.org/doi/10.1021/jacs.1c00001'), '10.1021/jacs.1c00001', 'ACS 路径内 DOI');
eq(N.doiFromUrl('https://www.nature.com/articles/s41586-021-03819-2'), '', '文章 ID 不应误判为 DOI');
eq(N.parseYear('2021/03/17'), '2021', '日期 YYYY/MM/DD');
eq(N.parseYear('May 2019'), '2019', '英文月份年份');
eq(N.parseYear('n/a'), '', '无年份返回空');
eq(N.buildPages('12', '20', ''), '12–20', '起止页合并');
eq(N.buildPages('', '', '12-20'), '12–20', '连字符页码统一为 en dash');
eq(N.parseAuthors(['John Smith'], 'last-first')[0], 'Smith, John', '无逗号姓名按配置重排');
eq(N.parseAuthors(['张三'], 'auto')[0], '张三', '中文姓名保持原样');
eq(N.parseAuthors(['Xin Gao ORCID: orcid.org/0000-0002-0911-3656 1 ,'], 'auto')[0],
  'Xin Gao', 'ORCID 标记与单位编号被清洗');
eq(N.parseAuthors(['Naixin Qian 1 na1 ,'], 'auto')[0], 'Naixin Qian', 'na1 共同第一作者脚注被清洗');
eq(N.parseAuthors(['Ruoqi Zhao 2 , 3 na1 ,'], 'auto')[0], 'Ruoqi Zhao', '多个上标编号被清洗');
eq(N.parseAuthors(['Teresa Head-Gordon ORCID: orcid.org/0000-0003-0025-8987 2 , 3 , 7 &'], 'auto')[0],
  'Teresa Head-Gordon', '连字符姓名与结尾与号保持完整');
eq(N.parseAuthors(['…'], 'auto').length, 0, '省略号占位不产出作者');
eq(N.cleanTitle('Some title | Nature'), 'Some title', '去除站点名后缀');
eq(N.cleanTitle('Plain title'), 'Plain title', '普通标题不被截断');
eq(N.cleanDoi('https://doi.org/10.1038%2Fs41557-026-02249-9'),
  '10.1038/s41557-026-02249-9', 'doi.org 链接中的 %2F 编码斜杠');
eq(N.cleanDoi('10.1038/s41557-026-02249-9%26subjmeta%3D161,403'),
  '10.1038/s41557-026-02249-9', 'DOI 与 URL 查询参数粘连时截断');
eq(N.findDoi('见 10.1038/s41557-026-02249-9?utm_source=x 与后文'),
  '10.1038/s41557-026-02249-9', 'findDoi 不吃掉查询串');
eq(N.articleIdFromUrl('https://www.nature.com/articles/s41557-026-02249-9'),
  's41557-026-02249-9', '从文章 URL 提取文章 ID（仅用于候选排序）');
eq(N.articleIdFromUrl('https://www.nature.com/subjects/chemistry'), '',
  '非文章 URL 不产生文章 ID');

/* ---------- 3. 规则匹配 / 校验 ---------- */
section('站点规则主机匹配与校验');
var SR = DC.SiteRules;
ok(SR.hostMatches('pubs.acs.org', 'acs.org'), '子域匹配 acs.org');
ok(!SR.hostMatches('evilacs.org', 'acs.org'), '非子域不被误匹配');
ok(SR.hostMatches('link.springer.com', '*.springer.com'), '通配 *.springer.com');
ok(SR.hostMatches('anything.test', '*'), '通用规则匹配任意主机');
eq(SR.pickRule('www.nature.com', SR.DEFAULT_RULES).id, 'nature', '主机命中最高优先级规则');
eq(SR.pickRule('journal.example.org', SR.DEFAULT_RULES).id, 'generic', '未知主机回落到通用规则');
ok(!SR.validateRule({ id: 'x', host: 'x.org', selectors: { bogus: ['h1'] } }).ok, '未知字段被拒绝');
ok(!SR.validateRule({ id: 'x', host: 'x.org', selectors: { title: [] } }).ok, '空选择器数组被拒绝');
ok(SR.validateRule(SR.DEFAULT_RULES[0]).ok, '内置规则全部通过校验');
eq(SR.DEFAULT_RULES[0].selectors.doi[0], "meta[name='citation_doi']",
  '内置规则 DOI 首选 citation_doi meta，而非 doi.org 链接');
ok(SR.DEFAULT_RULES.every(function (r) {
  return r.selectors.doi[0] === "meta[name='citation_doi']";
}), '所有内置规则均已前置声明式 DOI meta');

/* ---------- 4. 模型与引文格式 ---------- */
section('记录模型与引文格式');
var rec = DC.Model.createEmptyRecord();
DC.Model.merge(rec, {
  doi: '10.1038/nature12373',
  title: 'A potent STING agonist ADC',
  authors: ['Smith, John A.', 'Jones, Ann B.', 'Brown, C.', 'Davis, D.'],
  journal: 'Nature', year: '2021', volume: '591', issue: '7851', pages: '512–518'
}, 'highwire');
eq(DC.Model.score(rec).value, 1, '完整记录置信度 = 1.00');
eq(rec.sources.doi, 'highwire', '字段来源被记录');
DC.Model.merge(rec, { title: 'OVERRIDE' }, 'opengraph');
eq(rec.title, 'A potent STING agonist ADC', '低优先级层不覆盖已有字段');

var F = DC.Formats;
var gbt = F.renderGbt(rec);
truthy(gbt.indexOf('[J]') !== -1, 'GB/T 7714 含文献类型标识 [J]');
truthy(gbt.indexOf('SMITH J A') !== -1, 'GB/T 7714 作者姓大写 + 名缩写');
truthy(gbt.indexOf('等') !== -1, 'GB/T 7714 超过 3 位作者追加「等」');
truthy(gbt.indexOf('591(7851): 512–518') !== -1, 'GB/T 7714 卷(期):页码');
truthy(gbt.indexOf('DOI:10.1038/nature12373') !== -1, 'GB/T 7714 含 DOI');

var apa = F.renderApa(rec);
truthy(apa.indexOf('(2021)') !== -1, 'APA 7 含年份');
truthy(apa.indexOf('https://doi.org/10.1038/nature12373') !== -1, 'APA 7 含 DOI 链接');

var ris = F.renderRis(rec);
truthy(ris.indexOf('TY  - JOUR') === 0, 'RIS 以 TY  - JOUR 开头');
truthy(ris.indexOf('SP  - 512') !== -1 && ris.indexOf('EP  - 518') !== -1, 'RIS 起止页');
truthy(ris.indexOf('DO  - 10.1038/nature12373') !== -1, 'RIS DO 字段');
truthy(ris.trim().endsWith('ER  -'), 'RIS 以 ER 结束');

var bib = F.renderBibtex(rec);
truthy(bib.indexOf('@article{') === 0, 'BibTeX @article 起始');
truthy(bib.indexOf('pages = {512--518}') !== -1, 'BibTeX 页码范围用 --');
truthy(bib.indexOf('doi = {10.1038/nature12373}') !== -1, 'BibTeX doi 字段');

var compact = F.renderCompact(rec);
truthy(compact.indexOf('doi:10.1038/nature12373') !== -1, '紧凑格式含 doi:');

var partial = DC.Model.createEmptyRecord();
DC.Model.put(partial, 'doi', '10.1000/x', 'highwire');
DC.Extractor.mergeMissing(partial, { doi: '10.9999/y', journal: 'New Journal' }, 'crossref');
eq(partial.doi, '10.1000/x', 'Crossref 补全不覆盖已有 DOI');
eq(partial.journal, 'New Journal', 'Crossref 补全填入缺失期刊');

/* ---------- 5. 线上真实页面回归 ---------- */
section('真实页面回归：Nature Chemistry s41557-026-02249-9');
var live = require('./live/nature-s41557-026-02249-9.json');
var liveHost = DC.Extractor.hostFromUrl(live.url);
var liveOut = DC.Extractor.extract(live, {
  prefs: Object.assign({}, DC.Storage.DEFAULT_PREFS),
  rules: DC.SiteRules.DEFAULT_RULES,
  rule: DC.SiteRules.pickRule(liveHost, DC.SiteRules.DEFAULT_RULES),
  host: liveHost
});
eq(liveOut.data.doi, '10.1038/s41557-026-02249-9', '站点规则脏值下仍提取到正确 DOI');
eq(liveOut.data.sources.doi, 'highwire', 'DOI 来源回到 citation_doi 层');
eq(liveOut.data.title, 'Deep reduction in electrosynthesis', '真实页面标题');
eq(liveOut.data.journal, 'Nature Chemistry', '真实页面期刊名');
eq(liveOut.data.year, '2026', '真实页面年份');
eq(liveOut.data.volume, '18', '真实页面卷');
eq(liveOut.data.issue, '10', '真实页面期');
eq(liveOut.data.pages, '1694–1707', '真实页面页码');
eq(liveOut.confidence.value, 1, '完整记录置信度 1.00');
ok((live.domValues.doi || []).length > 100 && live.domValues.doi[0] === 'Article',
  '夹具保留了 110 条参考文献锚文本污染（用于复现历史缺陷）');

section('真实页面回归：Springer Nature s41586-026-11141-y 作者清洗');
var springer = require('./live/springer-nature-s41586-026-11141-y.json');
var springerHost = DC.Extractor.hostFromUrl(springer.url);
function extractWithAuthors(authors) {
  var s = Object.assign({}, springer, {
    domValues: Object.assign({}, springer.domValues, { authors: authors })
  });
  return DC.Extractor.extract(s, {
    prefs: Object.assign({}, DC.Storage.DEFAULT_PREFS),
    rules: DC.SiteRules.DEFAULT_RULES,
    rule: DC.SiteRules.pickRule(springerHost, DC.SiteRules.DEFAULT_RULES),
    host: springerHost
  });
}
function cleanNames(list) {
  return list.every(function (a) { return !/ORCID|orcid\.org|na\d|\d|&|…/.test(a); });
}
var springerOut = extractWithAuthors(springer.domValues.authors);
eq(springerOut.data.doi, '10.1038/s41586-026-11141-y', '真实页面 DOI');
eq(springerOut.data.authors.length, 12, '新规则命中 12 位作者');
eq(springerOut.data.authors[0], 'Naixin Qian', '首作者姓名干净');
ok(cleanNames(springerOut.data.authors), '所有作者均无 ORCID / 脚注 / 编号');
var legacyOut = extractWithAuthors(springer.authorListTexts);
eq(legacyOut.data.authors.length, 12, '旧规则整段 li 脏文本仍得到 12 位作者');
eq(legacyOut.data.authors[0], 'Naixin Qian', '通用清洗兜底还原首作者');
ok(cleanNames(legacyOut.data.authors), '整段 li 中的 ORCID / na1 / 单位编号被清除');
ok(springer.authorListTexts.some(function (t) { return /ORCID/.test(t); }), '夹具保留真实 ORCID 污染');
ok(springer.authorListTexts.some(function (t) { return /na1/.test(t); }), '夹具保留真实 na1 脚注');

section('脏值隔离与 DOI 纠偏');
var dirtyPart = DC.Parsers.fromSiteRule({
  doi: ['Article', 'https://doi.org/10.1002/14356007.o09_o04']
});
ok(!dirtyPart.doi, '站点规则首值为锚文本时不产出 DOI（不扫描后续候选）');
var dirty = DC.Model.createEmptyRecord();
DC.Model.merge(dirty, dirtyPart, 'site-rule');
DC.Model.merge(dirty, { doi: '10.1038/s41557-026-02249-9' }, 'highwire');
eq(dirty.doi, '10.1038/s41557-026-02249-9', '高层脏值不占位，后续层可补齐 DOI');

var conflictSnap = scanner.scan(
  '<html><head><meta name="citation_doi" content="10.1038/s41586-021-03819-2"></head><body></body></html>',
  {
    url: 'https://www.nature.com/articles/s41586-021-03819-2',
    domValues: { doi: ['https://doi.org/10.1002/14356007.o09_o04'] }
  }
);
var conflictOut = DC.Extractor.extract(conflictSnap, {
  prefs: Object.assign({}, DC.Storage.DEFAULT_PREFS),
  rules: DC.SiteRules.DEFAULT_RULES,
  rule: DC.SiteRules.pickRule('www.nature.com', DC.SiteRules.DEFAULT_RULES),
  host: 'www.nature.com'
});
eq(conflictOut.data.doi, '10.1038/s41586-021-03819-2',
  '站点规则给出合法但错误的参考文献 DOI 时，以 citation_doi 为准');
eq(conflictOut.data.sources.doi, 'highwire', '纠偏后来源标记为 highwire');

var refSnap = {
  url: 'https://example.org/article/1', documentTitle: '', text: '',
  metaList: [], jsonLd: [], itemprops: {}, domValues: {},
  anchors: [{ href: 'https://doi.org/10.9999/reference.1', text: 'Article', ref: true }]
};
ok(!DC.Parsers.fromDoiText(refSnap).doi, '标记为参考文献区的链接不产出本文 DOI');

/* ---------- 5.5 新增：内置期刊格式与 CSL 引擎 ---------- */
section('内置期刊引文格式（13 种）');
var fmtIds = F.FORMATS.map(function (f) { return f.id; });
eq(F.FORMATS.length, 13, '内置格式总数 13（5 通用 + 8 期刊）');
eq(new Set(fmtIds).size, 13, '格式 id 无重复');
['nature', 'science', 'cell', 'acs', 'angewandte', 'rsc', 'pnas', 'vancouver']
  .forEach(function (id) { ok(fmtIds.indexOf(id) !== -1, '内置格式含 ' + id); });
var groups0 = F.listFormats([]);
eq(groups0.length, 13, 'listFormats 无导入样式时 13 项');
eq(groups0.filter(function (f) { return f.group === '化学'; }).length, 3, '化学组 3 种');
eq(groups0.filter(function (f) { return f.group === '医学'; }).length, 1, '医学组 1 种');
eq(groups0.filter(function (f) { return f.group === '导入的 CSL'; }).length, 0, '无导入样式时不出现空组');
eq(liveOut.data.journalAbbr, 'Nat. Chem.', '真实 Nature 页面提供 citation_journal_abbrev');

var fmtRec = {
  doi: '10.1038/s41557-026-02249-9',
  title: 'Deep reduction in electrosynthesis',
  authors: ['Smith, John A.', 'Doe, Jane B.', 'Chen, Wei'],
  journal: 'Nature Chemistry', journalAbbr: 'Nat. Chem.',
  year: '2026', volume: '18', issue: '10', pages: '1694–1707'
};
eq(F.render(fmtRec, 'nature'),
  '1. Smith, J. A., Doe, J. B. & Chen, W. Deep reduction in electrosynthesis. Nat. Chem. 18, 1694–1707 (2026).',
  'Nature：作者 & / 粗体卷 / 年份括号');
eq(F.render(fmtRec, 'science'),
  '1. J. A. Smith, J. B. Doe, W. Chen, Deep reduction in electrosynthesis. Nat. Chem. 18, 1694–1707 (2026).',
  'Science：首字母在前 / 作者与标题逗号分隔');
eq(F.render(fmtRec, 'cell'),
  '1. Smith, J.A., Doe, J.B., and Chen, W. (2026). Deep reduction in electrosynthesis. Nat. Chem. 18, 1694–1707. https://doi.org/10.1038/s41557-026-02249-9',
  'Cell：年份紧跟作者 / 末尾 DOI 链接');
eq(F.render(fmtRec, 'acs'),
  '(1) Smith, J. A.; Doe, J. B.; Chen, W. Deep reduction in electrosynthesis. Nat. Chem. 2026, 18 (10), 1694–1707. https://doi.org/10.1038/s41557-026-02249-9',
  'ACS：分号分隔作者 / 年份在前');
eq(F.render(fmtRec, 'angewandte'),
  '1. J. A. Smith, J. B. Doe, W. Chen, "Deep reduction in electrosynthesis", Nat. Chem. 18 (2026): 1694–1707, https://doi.org/10.1038/s41557-026-02249-9.',
  'Angewandte：引号标题 / (年):页码');
eq(F.render(fmtRec, 'rsc'),
  '1 J. A. Smith, J. B. Doe and W. Chen, Nat. Chem., 2026, 18, 1694–1707.',
  'RSC：数字编号 / 逗号串联字段');
eq(F.render(fmtRec, 'pnas'),
  '1. J. A. Smith, J. B. Doe, W. Chen, Deep reduction in electrosynthesis. Nat. Chem. 18, 1694–1707 (2026).',
  'PNAS：短刊名 / 卷,页码 (年)');
eq(F.render(fmtRec, 'vancouver'),
  '1. Smith JA, Doe JB, Chen W. Deep reduction in electrosynthesis. Nat. Chem. 2026;18(10):1694–1707. doi:10.1038/s41557-026-02249-9',
  'Vancouver：无点缩写 / 年;卷(期):页码');
ok(!/\.\./.test(F.render(fmtRec, 'nature') + F.render(fmtRec, 'acs') +
  F.render(fmtRec, 'vancouver')), '缩写型姓名/刊名不产生重复句点');
var noAbbr = Object.assign({}, fmtRec, { journalAbbr: '' });
ok(F.render(noAbbr, 'nature').indexOf('Nature Chemistry 18,') !== -1,
  '缺少期刊缩写时回落全称');

section('CSL 引擎：XML 解析 / 校验 / 安全');
var Csl = DC.Csl;
var tinyCsl = '<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0">' +
  '<info><title>Tiny Test</title><id>http://example.org/tiny</id></info>' +
  '<bibliography><layout delimiter=" ">' +
  '<text variable="citation-number" suffix="."/><text macro="title"/>' +
  '<text variable="DOI" prefix="doi:"/></layout></bibliography>' +
  '<macro name="title"><text variable="title" suffix="."/></macro></style>';
ok(Csl.validateStyle(tinyCsl).ok, '最小独立 CSL 通过校验');
ok(!Csl.validateStyle('<html><body>x</body></html>').ok, '非 CSL 根元素被拒绝');
ok(!Csl.validateStyle('<style><info><title>x</title><id>x</id></info></style>').ok,
  '缺少 bibliography/layout 被拒绝');
ok(!Csl.validateStyle('<style><info><title>x').ok, 'XML 标签未闭合被拒绝');
ok(!Csl.validateStyle(new Array(600000).join('x')).ok, '超过 512KB 的 CSL 被拒绝');
eq(Csl.styleId('http://www.zotero.org/styles/nature'), 'nature', 'Zotero 样式 URL 归一为 id');
eq(Csl.render(fmtRec, tinyCsl),
  '1. Deep reduction in electrosynthesis. doi:10.1038/s41557-026-02249-9',
  'macro / 变量 / affix / layout delimiter 生效');
var cslItem = Csl.toItem(fmtRec);
eq(cslItem.number, '', '期号不映射到 CSL number（否则 APA/AMA 会丢页码）');
eq(cslItem['page-first'], '1694', 'page-first 取首页码');
eq(cslItem['container-title-short'], 'Nat. Chem.', 'form="short" 使用期刊缩写');
ok(Csl.render(fmtRec, tinyCsl).indexOf('<script') === -1, 'CSL 内容只作为数据，不执行');

section('CSL 引擎：官方样式仓库真实文件');
var cslDir = path.join(__dirname, 'csl');
var cslFiles = fs.readdirSync(cslDir).filter(function (f) { return /\.csl$/.test(f); }).sort();
eq(cslFiles.length, 11, '官方样式夹具 11 个（10 独立 + 1 依赖）');
var natureXml = fs.readFileSync(path.join(cslDir, 'nature.csl'), 'utf8');
var noTitleStyles = { 'royal-society-of-chemistry.csl': true }; // RSC 规范不列文章标题
cslFiles.forEach(function (f) {
  var xml = fs.readFileSync(path.join(cslDir, f), 'utf8');
  var v = Csl.validateStyle(xml);
  if (f === 'icmje-dependent.csl') {
    ok(!v.ok, f + ' 依赖样式被拒绝');
    ok(v.errors.join(' ').indexOf('依赖样式') !== -1, f + ' 给出导入父样式的提示');
    return;
  }
  ok(v.ok, f + ' 校验通过');
  var out = Csl.render(fmtRec, v.style);
  if (noTitleStyles[f]) {
    ok(out.indexOf('1694–1707') !== -1 && out.length > 50,
      f + ' 按 RSC 规范省略文章标题但输出完整条目');
  } else {
    ok(out.toLowerCase().indexOf('deep reduction in electrosynthesis') !== -1,
      f + ' 渲染含标题（不区分 Title Case）');
  }
  ok(out.indexOf('1694–1707') !== -1, f + ' 渲染含完整页码范围');
  ok(out.indexOf('2026') !== -1, f + ' 渲染含年份');
});
ok(Csl.render(fmtRec, Csl.validateStyle(natureXml).style)
  .indexOf('Nat. Chem. 18, 1694–1707 (2026)') !== -1, '官方 nature.csl 渲染符合内置 Nature 格式');
ok(Array.isArray(Csl.validateStyle(natureXml).warnings), '样式差异清单可用于设置页提示');

section('CSL 导入后的格式分发');
var styleEntry = { id: 'nature', title: 'Nature（导入）', xml: natureXml, warnings: [] };
var list1 = F.listFormats([styleEntry]);
eq(list1.length, 14, '导入后格式数 +1');
eq(list1[list1.length - 1].id, 'csl:nature', '导入格式 id 带 csl: 前缀');
eq(list1[list1.length - 1].group, '导入的 CSL', '导入样式归入独立分组');
eq(F.resolve('csl:nature', [styleEntry]).kind, 'csl', 'resolve 识别导入样式');
ok(F.render(fmtRec, 'csl:nature', { cslStyles: [styleEntry] })
  .indexOf('Nat. Chem. 18, 1694–1707 (2026)') !== -1, '弹窗可渲染导入的 CSL');
ok(F.render(fmtRec, 'csl:nature', { cslStyles: { nature: styleEntry } })
  .indexOf('Nat. Chem.') !== -1, 'cslStyles 支持对象映射');
var missing = F.resolve('csl:gone', [styleEntry]);
eq(missing.id, 'gbt7714', '样式丢失回落到 GB/T 7714');
truthy(missing.warning, '样式丢失给出警告文案');
ok(F.render(fmtRec, 'csl:gone', { cslStyles: [styleEntry] }).indexOf('[J]') !== -1,
  '样式丢失时复制的是通用格式，不是错误文本');

/* ---------- 6. 站点规则存储合并（v1.0.2 缺陷回归） ---------- */
section('规则存储合并：保存单条规则不再丢失其余内置规则');
var storagePath = require.resolve(path.join(__dirname, '..', 'src', 'shared', 'storage.js'));
function freshStorage() {
  delete require.cache[storagePath];
  require(storagePath);
  return globalThis.DoiCopier.Storage;
}
function findRule(cfg, id) { return cfg.rules.filter(function (r) { return r.id === id; })[0]; }
function hasId(cfg, id) { return !!findRule(cfg, id); }

function finish() {
  console.log('\n──────────────────────────────');
  console.log('通过 ' + passed + ' 项，失败 ' + failed + ' 项');
  if (failed) { console.error('存在失败用例'); process.exit(1); }
  console.log('全部验证用例通过。');
}

(async function () {
  var S = freshStorage();
  var cfg0 = await S.loadConfig();
  eq(cfg0.rules.length, DC.SiteRules.DEFAULT_RULES.length, '空存储时补齐全部内置规则');
  eq(DC.SiteRules.pickRule('www.nature.com', cfg0.rules).id, 'nature', '空存储时 nature.com 命中内置规则');
  ok(hasId(cfg0, 'generic'), '空存储时含通用回退规则');

  var natureOff = Object.assign({}, findRule(cfg0, 'nature'));
  natureOff.enabled = false;
  await S.saveRule(natureOff);
  var cfg1 = await S.loadConfig();
  eq(cfg1.rules.length, cfg0.rules.length, '停用单条内置规则后规则总数不变');
  eq(findRule(cfg1, 'nature').enabled, false, '停用状态被保留');
  ok(hasId(cfg1, 'acs') && hasId(cfg1, 'wiley') && hasId(cfg1, 'generic'),
    '其余内置规则仍在（旧缺陷：只写一条后只剩 1 条）');
  truthy(DC.SiteRules.pickRule('www.nature.com', cfg1.rules),
    '停用 nature 后仍可回落通用规则，不再返回 null');

  await S.saveRule({
    id: 'my-journal', label: '新站点', host: 'journal.example.org', priority: 95,
    selectors: { doi: ["meta[name='citation_doi']"] }
  });
  var cfg2 = await S.loadConfig();
  eq(cfg2.rules.length, cfg0.rules.length + 1, '新增自定义规则后总数 +1');
  eq(DC.SiteRules.pickRule('journal.example.org', cfg2.rules).id, 'my-journal', '新站点命中自定义规则');
  ok(hasId(cfg2, 'nature') && hasId(cfg2, 'acs'), '新增自定义规则不影响内置规则');

  await S.deleteRule('nature');
  var cfg3 = await S.loadConfig();
  ok(!hasId(cfg3, 'nature'), '删除内置规则后不会被默认值补回（墓碑生效）');
  eq(cfg3.rules.length, cfg2.rules.length - 1, '删除内置规则后总数 -1');

  await S.saveRule(natureOff);
  var cfg4 = await S.loadConfig();
  ok(hasId(cfg4, 'nature'), '重新添加同名规则时清除墓碑');

  await S.resetRules();
  var cfg5 = await S.loadConfig();
  eq(cfg5.rules.length, DC.SiteRules.DEFAULT_RULES.length, '恢复默认后回到纯内置规则集');
  ok(!hasId(cfg5, 'my-journal'), '恢复默认清除自定义规则');
  eq(findRule(cfg5, 'nature').enabled, true, '恢复默认清除用户对内置规则的停用');

  /* 旧版 export/import 或 resetRules 会把内置规则固化到存储（无 userEdited）。
   * 升级后必须自动改用当前版本默认值，否则修复内置规则永远不生效。 */
  var legacySet = DC.SiteRules.clone(DC.SiteRules.DEFAULT_RULES);
  legacySet.forEach(function (r) {
    if (r.id === 'nature') r.selectors.title = ['h1.legacy-title'];
  });
  await S.importConfig({ rules: legacySet });
  var cfg6 = await S.loadConfig();
  eq(findRule(cfg6, 'nature').selectors.title[0], 'h1.legacy-title',
    '存储中的旧版内置规则不会被静默丢弃（保留用户可能的修改）');
  eq(findRule(cfg6, 'nature').userEdited, true,
    '与当前默认不同的旧规则在设置页标记为「内置·已改」');

  var edited = DC.SiteRules.clone(DC.SiteRules.DEFAULT_RULES[0]);
  edited.selectors.title = ['h1.my-custom-title'];
  await S.saveRule(edited);
  var cfg7 = await S.loadConfig();
  eq(findRule(cfg7, 'nature').selectors.title[0], 'h1.my-custom-title',
    '用户显式编辑过的内置规则不被默认值覆盖');

  await S.resetRules();
  var backup = await S.exportConfig();
  await S.importConfig(backup);
  var originalTitle = DC.SiteRules.DEFAULT_RULES[0].selectors.title;
  DC.SiteRules.DEFAULT_RULES[0].selectors.title = ['h1.new-version-title'];
  var cfg8 = await S.loadConfig();
  eq(findRule(cfg8, 'nature').selectors.title[0], 'h1.new-version-title',
    '导入备份后升级内置规则依然生效（默认值未被固化）');
  DC.SiteRules.DEFAULT_RULES[0].selectors.title = originalTitle;

  await S.importConfig({
    rules: [{ id: 'only-one', host: 'x.example.org', selectors: { doi: ["meta[name='citation_doi']"] } }]
  });
  var cfg9 = await S.loadConfig();
  eq(cfg9.rules.length, 1, '导入为替换语义：未导入的内置规则由墓碑隐藏');
  eq(cfg9.rules[0].id, 'only-one', '导入的自定义规则生效');

  /* ---------- 7. CSL 样式存储（chrome.storage.local） ---------- */
  var S3 = freshStorage();
  await S3.clearCslStyles();
  eq((await S3.loadCslStyles()).length, 0, '本机初始无导入样式');
  var savedStyle = await S3.saveCslStyle(natureXml, 'nature.csl');
  eq(savedStyle.id, 'nature', '样式 id 来自 CSL <id>');
  eq(savedStyle.title, 'Nature', '样式标题来自 <info><title>');
  eq((await S3.loadCslStyles()).length, 1, '导入后样式数为 1');
  await S3.saveCslStyle(natureXml, 'nature-copy.csl');
  eq((await S3.loadCslStyles()).length, 1, '同 id 重复导入为覆盖而非新增');

  var depPath = path.join(__dirname, 'csl', 'icmje-dependent.csl');
  var depRejected = false;
  try { await S3.saveCslStyle(fs.readFileSync(depPath, 'utf8'), 'icmje.csl'); }
  catch (err) { depRejected = /依赖样式/.test(String(err && err.message)); }
  ok(depRejected, '依赖样式导入被拒绝并说明原因');
  var bigRejected = false;
  try { await S3.saveCslStyle(new Array(600000).join('x'), 'huge.csl'); }
  catch (err) { bigRejected = /KB/.test(String(err && err.message)); }
  ok(bigRejected, '超大 CSL 文件被拒绝');

  var backup2 = await S3.exportConfig();
  eq(JSON.parse(backup2).cslStyles.length, 1, '导出配置包含 CSL 样式');
  await S3.clearCslStyles();
  eq((await S3.loadCslStyles()).length, 0, '清空样式生效');
  var imported2 = await S3.importConfig(backup2);
  eq(imported2.styles, 1, '导入配置恢复 1 个样式');
  eq((await S3.loadCslStyles()).length, 1, '恢复后样式可读');
  await S3.importConfig({ rules: DC.SiteRules.DEFAULT_RULES });
  eq((await S3.loadCslStyles()).length, 1, '旧版备份（无 cslStyles）不清除本机样式');
  await S3.deleteCslStyle('nature');
  eq((await S3.loadCslStyles()).length, 0, '删除单个样式生效');
  await S3.importConfig(backup2);
  eq((await S3.loadCslStyles()).length, 1, '删除后可再次从备份恢复');

  /* 生产路径使用 chrome.storage.sync / local 的 Promise API；上面测的是 Node 内存分支，
     这里模拟 Chrome 的 Promise-based storage，确认合并逻辑在真实 API 形态下同样生效。 */
  var mockStore = {};
  globalThis.chrome = {
    storage: {
      sync: {
        get: function (keys) {
          if (keys === null) return Promise.resolve(Object.assign({}, mockStore));
          var out = {};
          (Array.isArray(keys) ? keys : [keys]).forEach(function (k) {
            if (k in mockStore) out[k] = mockStore[k];
          });
          return Promise.resolve(out);
        },
        set: function (obj) { Object.assign(mockStore, obj); return Promise.resolve(); },
        remove: function (keys) {
          (Array.isArray(keys) ? keys : [keys]).forEach(function (k) { delete mockStore[k]; });
          return Promise.resolve();
        },
        getBytesInUse: function () { return Promise.resolve(JSON.stringify(mockStore).length); }
      },
      local: {
        get: function (key) {
          var out = {};
          if (key in mockStore) out[key] = mockStore[key];
          return Promise.resolve(out);
        },
        set: function (obj) { Object.assign(mockStore, obj); return Promise.resolve(); },
        remove: function (key) { delete mockStore[key]; return Promise.resolve(); },
        getBytesInUse: function () { return Promise.resolve(JSON.stringify(mockStore).length); }
      }
    }
  };
  var S2 = freshStorage();
  var p0 = await S2.loadConfig();
  eq(p0.rules.length, DC.SiteRules.DEFAULT_RULES.length,
    'chrome.storage.sync Promise 分支：空存储补齐内置规则');
  var off2 = Object.assign({}, findRule(p0, 'nature'));
  off2.enabled = false;
  await S2.saveRule(off2);
  var p1 = await S2.loadConfig();
  eq(p1.rules.length, p0.rules.length,
    'chrome.storage.sync Promise 分支：停用单条后其余内置规则仍在');
  eq(findRule(p1, 'nature').enabled, false,
    'chrome.storage.sync Promise 分支：停用状态保留');
  eq((await S2.loadCslStyles()).length, 0,
    'chrome.storage.local Promise 分支：初始无导入样式');
  await S2.saveCslStyle(natureXml, 'nature.csl');
  eq((await S2.loadCslStyles()).length, 1,
    'chrome.storage.local Promise 分支：CSL 样式写入并可读');

  /* --- 更新检测：local 缓存与忽略版本 --- */
  eq(await S2.readUpdateCache(), null, '初始无更新缓存');
  await S2.writeUpdateCache({ checkedAt: 1000, release: { tag: 'v9.9.9' }, error: '' });
  eq((await S2.readUpdateCache()).release.tag, 'v9.9.9', '更新缓存写入并可读');
  eq((await S2.readIgnoredVersions()).length, 0, '初始无忽略版本');
  await S2.addIgnoredVersion('9.9.9');
  eq((await S2.readIgnoredVersions())[0], '9.9.9', '忽略版本写入');
  await S2.addIgnoredVersion('9.9.9');
  eq((await S2.readIgnoredVersions()).length, 1, '重复忽略不产生重复项');
  await S2.clearIgnoredVersions();
  eq((await S2.readIgnoredVersions()).length, 0, '清除忽略版本');
  await S2.savePrefs({ updateCheck: 'bogus' });
  eq((await S2.loadConfig()).prefs.updateCheck, 'auto', '非法检测方式回落为 auto');
  await S2.savePrefs({ updateCheck: 'off' });
  eq((await S2.loadConfig()).prefs.updateCheck, 'off', 'off 模式可保存');

  delete globalThis.chrome;
  freshStorage();

  /* ---------- 更新检测：版本比较 / Release 解析 / 链接安全 / 缓存策略 ---------- */
  section('GitHub 新版本检测（v1.2.0）');
  var U = DC.UpdateCheck;
  eq(U.compareVersions('v1.2.0', '1.1.1'), 1, '带 v 前缀的版本比较正确');
  eq(U.compareVersions('1.1.1', '1.2.0'), -1, '旧版本比较返回 -1');
  eq(U.compareVersions('1.2.0', 'v1.2.0'), 0, '同一版本比较返回 0');
  eq(U.compareVersions('1.2.0-beta.1', '1.2.0'), 0, 'pre-release 后缀不影响大小判断');
  eq(U.safeDownloadUrl('https://evil.example/x.zip'), '', '拒绝非本仓库下载链接');
  eq(U.safeDownloadUrl(U.DOWNLOAD_PREFIX + 'v1.2.0/x.zip?a=1'), '', '拒绝带查询串的下载链接');
  ok(U.safeDownloadUrl(U.DOWNLOAD_PREFIX + 'v1.2.0/x.zip').indexOf(U.DOWNLOAD_PREFIX) === 0,
    '接受本仓库 Release 附件链接');
  eq(U.REPO, 'hkmambo/DOI-Citation-Snap', '版本检测指向改名后的仓库');
  ok(U.API_URL.indexOf('/repos/hkmambo/DOI-Citation-Snap/releases/latest') !== -1,
    'API 地址使用新仓库名');
  eq(U.assetName('v2.0.0'), 'DOI-Citation-Snap_v2.0.0.zip', '安装包名按新规则生成');
  eq(U.assetName('2.0.0'), 'DOI-Citation-Snap_v2.0.0.zip', '无 v 前缀的 tag 也生成同一包名');
  eq(U.safeDownloadUrl('https://github.com/hkmambo/doi-citation-copier/releases/download/v2.0.0/x.zip'), '',
    '旧仓库的下载链接不再通过白名单');
  var parsed = U.parseRelease({
    tag_name: 'v2.0.0', name: 'v2', body: 'change log', published_at: '2026-12-07T00:00:00Z',
    assets: [
      { name: 'evil.zip', browser_download_url: 'https://evil.example/x.zip' },
      { name: 'doi-citation-copier-v2.0.0.zip', browser_download_url: U.DOWNLOAD_PREFIX + 'v2.0.0/old.zip', size: 99 },
      { name: 'DOI-Citation-Snap_v2.0.0.zip', browser_download_url: U.DOWNLOAD_PREFIX + 'v2.0.0/x.zip', size: 123 }
    ]
  });
  ok(parsed && parsed.version === '2.0.0' && parsed.zip && parsed.zip.size === 123 &&
    parsed.zip.name === 'DOI-Citation-Snap_v2.0.0.zip',
    '解析 Release：忽略旧命名包与恶意附件，只选新命名安装包');
  var legacy = U.parseRelease({
    tag_name: 'v2.0.0',
    assets: [{ name: 'doi-citation-copier-v2.0.0.zip', browser_download_url: U.DOWNLOAD_PREFIX + 'v2.0.0/old.zip', size: 99 }]
  });
  ok(legacy && legacy.zip === null, '只有旧命名附件时不提供下载按钮');
  ok(!U.parseRelease({ tag_name: 'not-a-version' }), '拒绝非语义化版本 tag');
  ok(U.shouldCheck('auto', null, 10000), 'auto 模式无缓存时应检测');
  ok(!U.shouldCheck('auto', { checkedAt: 10000 }, 10000 + U.CACHE_TTL_MS - 1), 'auto 模式缓存未过期不请求');
  ok(U.shouldCheck('auto', { checkedAt: 10000 }, 10000 + U.CACHE_TTL_MS), 'auto 模式缓存过期后请求');
  ok(!U.shouldCheck('manual', null, 10000), 'manual 模式自动路径不请求');
  ok(!U.shouldCheck('off', null, 10000), 'off 模式不请求');
  ok(U.isNewer(parsed, '1.2.0'), 'isNewer 识别更高版本');
  ok(!U.isNewer({ version: '1.1.1' }, '1.2.0'), 'isNewer 对旧版本返回 false');
  eq(DC.Storage.DEFAULT_PREFS.updateCheck, 'auto', '默认检测方式为自动');

  /* ---------- 界面语言（中 / 英 / 跟随系统） ---------- */
  section('界面语言与浏览器语言检测');
  var I = DC.I18n;
  eq(DC.Storage.DEFAULT_PREFS.language, 'auto', '默认界面语言为跟随系统');
  ok(I.validMode('auto') && I.validMode('zh') && I.validMode('en'), '三种语言模式均合法');
  ok(!I.validMode('fr') && !I.validMode(''), '非法语言模式被拒绝');
  eq(I.detectFromNavigator({ language: 'zh-CN', languages: ['zh-CN', 'en'] }), 'zh', 'zh-CN 浏览器 → 中文');
  eq(I.detectFromNavigator({ language: 'zh-Hant-TW' }), 'zh', 'zh-Hant-TW 浏览器 → 中文');
  eq(I.detectFromNavigator({ language: 'en-US' }), 'en', 'en-US 浏览器 → 英文');
  eq(I.detectFromNavigator({ language: 'ja-JP', languages: ['ja-JP', 'zh-CN'] }), 'en', '非中文系统语言一律英文');
  eq(I.detectFromNavigator({ language: 'fr-FR' }), 'en', '法语系统 → 英文');
  eq(I.detectFromNavigator({}), 'en', '语言信息缺失时回退英文');
  eq(I.resolve('zh', { language: 'en-US' }), 'zh', '手动中文覆盖系统语言');
  eq(I.resolve('en', { language: 'zh-CN' }), 'en', '手动英文覆盖系统语言');
  eq(I.resolve('auto', { language: 'zh-CN' }), 'zh', '自动模式跟随中文系统');
  eq(I.resolve('auto', { language: 'de-DE' }), 'en', '自动模式非中文系统回退英文');
  eq(I.resolve('bogus', { language: 'zh-CN' }), 'zh', '非法偏好按自动模式处理');
  eq(I.translate('zh', 'settings'), '设置', '中文语言包查表');
  eq(I.translate('en', 'settings'), 'Settings', '英文语言包查表');
  eq(I.translate('en', 'notAKey'), 'notAKey', '缺失键回退为键名');
  eq(I.translate('zh', 'quota', { sync: 10, local: 20 }).indexOf('10 B') !== -1, true, '占位符替换生效');
  eq(I.translate('en', 'confidence', { label: 'High', value: '1.00' }), 'Confidence High (1.00)', '多占位符替换');
  I.setLocale('en');
  eq(I.t('copy'), 'Copy', '当前语言切换后 t() 跟随');
  eq(I.groupLabel('化学'), 'Chemistry', '格式分组名英文化');
  eq(I.formatLabel('紧凑单行'), 'Compact one-line', '格式标签英文化');
  ok(I.warningText('所选 CSL 样式已不存在，已回落到 GB/T 7714；请在设置页重新导入。').indexOf('fell back') !== -1,
    'CSL 回落警告英文化');
  eq(Object.keys(I.MESSAGES.zh).sort().join(','), Object.keys(I.MESSAGES.en).sort().join(','),
    '中英语言包键集合一致（无漏译）');
  eq(I.translate('zh', 'menuCopyDoi'), '复制本页论文 DOI', '右键菜单 DOI 文案（中文）');
  eq(I.translate('en', 'menuCopyDoi'), 'Copy paper DOI (this page)', '右键菜单 DOI 文案（英文）');
  eq(I.translate('zh', 'menuCopyCitation'), '复制本页论文引文', '右键菜单引文案（中文）');
  eq(I.translate('en', 'menuCopyCitation'), 'Copy paper citation (this page)', '右键菜单引文案（英文）');
  I.setLocale('zh');
  eq(I.t('copy'), '复制', '切回中文后 t() 跟随');
  eq(I.groupLabel('化学'), '化学', '中文模式分组名保持原样');
  var fakeDoc = {
    documentElement: { lang: 'zh-CN' },
    nodes: {},
    querySelectorAll: function (sel) {
      var key = sel.indexOf('placeholder') !== -1 ? 'ph' : (sel.indexOf('title') !== -1 ? 'ti' : 'tx');
      this.nodes[key] = this.nodes[key] || [{ textContent: '', placeholder: '', title: '', getAttribute: function () { return 'settings'; } }];
      return this.nodes[key];
    }
  };
  var applied = I.applyStatic(fakeDoc, 'en');
  ok(applied === 3 && fakeDoc.nodes.tx[0].textContent === 'Settings' &&
    fakeDoc.nodes.ph[0].placeholder === 'Settings' && fakeDoc.nodes.ti[0].title === 'Settings' &&
    fakeDoc.documentElement.lang === 'en', '静态文案仅写 textContent / placeholder / title 并设置 lang');
  var prefSrc = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'storage.js'), 'utf8');
  ok(/prefs\.language/.test(prefSrc), '偏好读取时校验语言值');

  /* ---------- 界面配色（浅色主题） ---------- */
  section('界面配色方案（五种浅色主题）');
  var T = DC.Theme;
  eq(DC.Storage.DEFAULT_PREFS.theme, 'classic', '默认色调为暖纸朱砂');
  ok(T.validTheme('classic') && T.validTheme('blue') && T.validTheme('green') &&
    T.validTheme('violet') && T.validTheme('graphite'), '五种色调均合法');
  ok(!T.validTheme('dark') && !T.validTheme(''), '非法色调（含暗色）被拒绝');
  eq(T.resolve('dark'), 'classic', '非法偏好回落到默认色调');
  var themeDoc = { documentElement: { setAttribute: function (k, v) { this[k] = v; } } };
  eq(T.applyTheme(themeDoc, 'blue'), 'blue', 'applyTheme 返回实际应用的色调');
  eq(themeDoc.documentElement['data-theme'], 'blue', 'data-theme 写入 documentElement');
  eq(T.applyTheme(themeDoc, 'bogus'), 'classic', '非法值应用时回落默认');
  eq(themeDoc.documentElement['data-theme'], 'classic', '回落后同步更新 documentElement');
  var themeCss = fs.readFileSync(path.join(__dirname, '..', 'src', 'shared', 'ui.css'), 'utf8');
  ok(themeCss.indexOf('color-scheme: light') !== -1 && themeCss.indexOf('prefers-color-scheme') === -1,
    '设计系统固定浅色，不跟随系统深色模式');
  T.THEMES.forEach(function (name) {
    ok(themeCss.indexOf('[data-theme="' + name + '"]') !== -1, 'ui.css 含 ' + name + ' 配色令牌块');
  });
  ok(/prefs\.theme/.test(prefSrc), '偏好读取与保存时校验色调值');

  finish();
})().catch(function (e) {
  console.error('\n存储回归用例异常：', e);
  process.exit(1);
});
