/* tests/repro-nature.js —— 真实页面逐层诊断工具
 *
 * 运行： node tests/repro-nature.js
 * 数据来源：2026-11-27 抓取的 https://www.nature.com/articles/s41557-026-02249-9
 *          由 scripts/build_live_fixture.py 转成结构化快照。
 *
 * 用途：当某站点提取失败时，打印每一层给出的 doi 候选、合并后字段归属、
 *       以及最终 extract() 结果，快速区分「站点规则脏值」与「页面缺元数据」。
 */
'use strict';

var path = require('path');
[
  '00-namespace', '10-model', '20-normalize', '30-readers',
  '40-parsers', '50-site-rules', '60-formats', '65-csl', '70-extractor'
].forEach(function (name) {
  require(path.join(__dirname, '..', 'src', 'content', name + '.js'));
});
require(path.join(__dirname, '..', 'src', 'shared', 'update-check.js'));
require(path.join(__dirname, '..', 'src', 'shared', 'storage.js'));

var DC = globalThis.DoiCopier;
var snap = require('./live/nature-s41557-026-02249-9.json');
var P = DC.Parsers;
var N = DC.Normalize;

var layers = {
  'site-rule': P.fromSiteRule(snap.domValues),
  'highwire': P.fromHighwire(snap.metaList),
  'jsonld': P.fromJsonLd(snap.jsonLd),
  'dublin-core': P.fromDublinCore(snap.metaList),
  'microdata': P.fromMicrodata(snap.itemprops),
  'opengraph': P.fromOpenGraph(snap.metaList),
  'doi-text': P.fromDoiText(snap),
  'url': P.fromUrl(snap.url)
};

console.log('页面:', snap.url);
console.log('domValues.doi 命中:', (snap.domValues.doi || []).length,
  '个，首个 =', JSON.stringify((snap.domValues.doi || [])[0]));
console.log('\n── 各层给出的 doi 候选（按 LAYER_ORDER 顺序）');
DC.LAYER_ORDER.forEach(function (layer) {
  var v = layers[layer] && layers[layer].doi;
  console.log('  ' + layer.padEnd(12) + (v ? JSON.stringify(v) : '(无)'));
});

console.log('\n── 历史缺陷复现（v1.0.0 行为，仅作对照）');
var legacy = DC.Model.createEmptyRecord();
// v1.0.0 的 fromSiteRule 把 domValues.doi[0] 直接当成 DOI，不做任何校验
DC.Model.merge(legacy, { doi: (snap.domValues.doi || [])[0] }, 'site-rule');
DC.Model.merge(legacy, layers['highwire'], 'highwire');
console.log('  site-rule 写入  =', JSON.stringify(legacy.doi));
console.log('  highwire 试图写入 citation_doi =', JSON.stringify(layers['highwire'].doi),
  '→ 被「首个非空值获胜」拒绝');
console.log('  末端 cleanDoi   =', JSON.stringify(N.cleanDoi(legacy.doi)),
  '→ 弹窗显示「未识别」，复制按钮禁用');

var sim = DC.Model.createEmptyRecord();
DC.LAYER_ORDER.forEach(function (layer) { DC.Model.merge(sim, layers[layer], layer); });
console.log('\n── 当前代码合并（含字段级校验）');
console.log('  doi 原值   =', JSON.stringify(sim.doi));
console.log('  doi 来源层 =', sim.sources.doi);
console.log('  cleanDoi   =', JSON.stringify(N.cleanDoi(sim.doi)));
console.log('  doiFromUrl =', JSON.stringify(N.doiFromUrl(snap.url)));

var host = DC.Extractor.hostFromUrl(snap.url);
var rules = DC.SiteRules.DEFAULT_RULES;
var out = DC.Extractor.extract(snap, {
  prefs: Object.assign({}, DC.Storage.DEFAULT_PREFS),
  rules: rules, rule: DC.SiteRules.pickRule(host, rules), host: host
});
console.log('\n── extract() 最终结果');
console.log('  DOI      =', JSON.stringify(out.data.doi));
console.log('  标题     =', JSON.stringify(out.data.title));
console.log('  期刊     =', JSON.stringify(out.data.journal));
console.log('  年份/卷/期/页 =', [out.data.year, out.data.volume, out.data.issue, out.data.pages].join(' / '));
console.log('  doi 来源 =', out.data.sources.doi || '(无)');
console.log('  命中层   =', out.layerHits.join(' → '));
console.log('  置信度   =', out.confidence.value, out.confidence.label);
var EXPECTED = '10.1038/s41557-026-02249-9';
console.log('\n结论:', out.data.doi === EXPECTED
  ? '已识别 DOI：' + out.data.doi + '（与期望一致）'
  : '异常：' + JSON.stringify(out.data.doi) + '，期望 ' + EXPECTED);
if (out.data.doi !== EXPECTED) process.exit(1);
