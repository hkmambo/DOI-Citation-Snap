/* tests/fixtures.js —— 代表性期刊页 HTML 夹具
 * 说明：夹具按各出版社「常见」meta / JSON-LD 形态构造，用于验证解析逻辑，
 * 不代表对线上页面 DOM 的实时抓取结果。CSS 选择器相关行为用 domValues 模拟。
 */
'use strict';

module.exports = [
  {
    name: 'Nature · citation_* 完整字段 + 站点规则脏锚文本（线上缺陷回归）',
    url: 'https://www.nature.com/articles/s41586-021-03819-2',
    // 2026-11-27 实测：a[href*='doi.org'] 命中的是参考文献链接，锚文本为 "Article"
    domValues: {
      doi: ['Article', 'Article', 'https://doi.org/10.1002/14356007.o09_o04']
    },
    html: `
<html><head><title>A potent STING agonist ADC | Nature</title>
<meta name="citation_title" content="A potent STING agonist antibody–drug conjugate">
<meta name="citation_author" content="Zhang, Wei">
<meta name="citation_author" content="Li, Ming">
<meta name="citation_author" content="Chen, Yan">
<meta name="citation_journal_title" content="Nature">
<meta name="citation_publication_date" content="2021/03/17">
<meta name="citation_volume" content="591">
<meta name="citation_issue" content="7851">
<meta name="citation_firstpage" content="512">
<meta name="citation_lastpage" content="518">
<meta name="citation_doi" content="10.1038/s41586-021-03819-2">
<meta name="doi" content="10.1038/s41586-021-03819-2">
<meta name="prism.doi" content="doi:10.1038/s41586-021-03819-2">
<meta name="dc.identifier" content="doi:10.1038/s41586-021-03819-2">
<meta property="og:title" content="A potent STING agonist ADC | Nature">
</head><body><h1>A potent STING agonist ADC</h1>
<a href="https://doi.org/10.1038/s41586-021-03819-2">doi</a></body></html>`,
    expect: {
      doi: '10.1038/s41586-021-03819-2',
      title: 'A potent STING agonist antibody–drug conjugate',
      journal: 'Nature', year: '2021', volume: '591', issue: '7851',
      pages: '512–518', authorsCount: 3, authorsFirst: 'Zhang, Wei',
      source: { title: 'highwire', doi: 'highwire' }, hitsIncludes: ['highwire'],
      confidenceMin: 0.95, ruleId: 'nature'
    }
  },
  {
    name: 'Science · citation_doi 为 doi.org 完整 URL + 电子页码',
    url: 'https://www.science.org/doi/10.1126/science.abm1234',
    html: `
<html><head><title>Cryo-EM structure of the TOX–chromatin complex | Science</title>
<meta name="citation_title" content="Cryo-EM structure of the TOX–chromatin complex">
<meta name="citation_author" content="Smith, John A.">
<meta name="citation_author" content="Brown, Emily">
<meta name="citation_journal_title" content="Science">
<meta name="citation_publication_date" content="2022-07-15">
<meta name="citation_volume" content="377">
<meta name="citation_issue" content="6602">
<meta name="citation_firstpage" content="eabm1234">
<meta name="citation_doi" content="https://doi.org/10.1126/science.abm1234">
</head><body></body></html>`,
    expect: {
      doi: '10.1126/science.abm1234',
      title: 'Cryo-EM structure of the TOX–chromatin complex',
      journal: 'Science', year: '2022', volume: '377', issue: '6602',
      pages: 'eabm1234', authorsCount: 2,
      confidenceMin: 0.90, ruleId: 'science'
    }
  },
  {
    name: 'Cell · citation_date 年份回退 + 卷期页',
    url: 'https://www.cell.com/cell/fulltext/S0092-8674(20)30001-1',
    html: `
<html><head><title>Cell article page</title>
<meta name="citation_title" content="TOX is a critical regulator of exhausted T cells">
<meta name="citation_author" content="Alfei, Francesca">
<meta name="citation_journal_title" content="Cell">
<meta name="citation_date" content="2020/01/23">
<meta name="citation_volume" content="180">
<meta name="citation_issue" content="2">
<meta name="citation_firstpage" content="271">
<meta name="citation_lastpage" content="284">
<meta name="citation_doi" content="10.1016/j.cell.2020.01.001">
</head><body></body></html>`,
    expect: {
      doi: '10.1016/j.cell.2020.01.001',
      journal: 'Cell', year: '2020', volume: '180', issue: '2',
      pages: '271–284', confidenceMin: 0.90, ruleId: 'cell'
    }
  },
  {
    name: 'ACS · doi: 前缀 + URL 路径内 DOI',
    url: 'https://pubs.acs.org/doi/10.1021/acs.jmedchem.3c00123',
    html: `
<html><head><title>ACS Publications</title>
<meta name="citation_title" content="Structure–Activity Relationships of Platinum(II) Complexes">
<meta name="citation_author" content="Wang, Lei">
<meta name="citation_author" content="Xu, Hao">
<meta name="citation_journal_title" content="Journal of Medicinal Chemistry">
<meta name="citation_publication_date" content="2023/05/11">
<meta name="citation_volume" content="66">
<meta name="citation_issue" content="9">
<meta name="citation_firstpage" content="6001">
<meta name="citation_lastpage" content="6015">
<meta name="citation_doi" content="doi:10.1021/acs.jmedchem.3c00123">
</head><body></body></html>`,
    expect: {
      doi: '10.1021/acs.jmedchem.3c00123',
      title: 'Structure–Activity Relationships of Platinum(II) Complexes',
      journal: 'Journal of Medicinal Chemistry', year: '2023',
      volume: '66', issue: '9', pages: '6001–6015',
      confidenceMin: 0.95, ruleId: 'acs'
    }
  },
  {
    name: 'SpringerLink · 仅 Dublin Core 标签',
    url: 'https://link.springer.com/article/10.1186/s13321-019-0385-9',
    html: `
<html><head><title>SpringerLink article</title>
<meta name="DC.title" content="A graph-based model for enzyme reaction prediction">
<meta name="DC.creator" content="Keller, Anna">
<meta name="DC.creator" content="Nowak, Piotr">
<meta name="DC.issued" content="2019-11-08">
<meta name="DC.relation.ispartof" content="Journal of Cheminformatics">
<meta name="DC.citation.volume" content="11">
<meta name="DC.citation.issue" content="1">
<meta name="DC.citation.spage" content="62">
<meta name="DC.citation.epage" content="75">
<meta name="DC.identifier" scheme="doi" content="10.1186/s13321-019-0385-9">
</head><body></body></html>`,
    expect: {
      doi: '10.1186/s13321-019-0385-9',
      title: 'A graph-based model for enzyme reaction prediction',
      journal: 'Journal of Cheminformatics', year: '2019',
      volume: '11', issue: '1', pages: '62–75', authorsCount: 2,
      hitsIncludes: ['dublin-core'], confidenceMin: 0.90, ruleId: 'springer'
    }
  },
  {
    name: 'Wiley · schema.org JSON-LD @graph + PropertyValue identifier',
    url: 'https://onlinelibrary.wiley.com/doi/10.1002/bit.27412',
    html: `
<html><head><title>Wiley Online Library</title>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
  {"@type":"WebSite","name":"Wiley Online Library","url":"https://onlinelibrary.wiley.com/"},
  {"@type":"ScholarlyArticle",
   "headline":"Kinetic modeling of enzyme catalysis",
   "author":[{"@type":"Person","givenName":"Anna","familyName":"Muller"},
             {"@type":"Person","name":"T. Nakamura"}],
   "datePublished":"2020-08-01",
   "isPartOf":{"@type":"Periodical","name":"Biotechnology and Bioengineering","volumeNumber":"117","issueNumber":"8"},
   "pageStart":"2401","pageEnd":"2415",
   "identifier":[{"@type":"PropertyValue","propertyID":"doi","value":"10.1002/bit.27412"}],
   "url":"https://onlinelibrary.wiley.com/doi/10.1002/bit.27412"}
]}
</script>
</head><body></body></html>`,
    expect: {
      doi: '10.1002/bit.27412',
      title: 'Kinetic modeling of enzyme catalysis',
      journal: 'Biotechnology and Bioengineering', year: '2020',
      volume: '117', issue: '8', pages: '2401–2415',
      authorsCount: 2, authorsFirst: 'Muller, Anna',
      hitsIncludes: ['jsonld'], confidenceMin: 0.95, ruleId: 'wiley'
    }
  },
  {
    name: 'Elsevier ScienceDirect · JSON-LD + 正文 DOI 兜底 + og 标题清洗',
    url: 'https://www.sciencedirect.com/science/article/pii/S0006295224001234',
    html: `
<html><head>
<meta property="og:title" content="Platinum drug sensitivity across cell lines | ScienceDirect">
<meta property="og:site_name" content="ScienceDirect">
<meta property="article:published_time" content="2024-02-01">
<script type="application/ld+json">
{"@type":"ScholarlyArticle","headline":"Platinum drug sensitivity across cell lines",
 "author":"S. Ito","datePublished":"2024-02-01",
 "isPartOf":{"name":"Biochemical Pharmacology"},"volumeNumber":"220","pagination":"115980"}
</script>
</head><body><p>Correspondence. DOI: 10.1016/j.biopha.2024.115980.</p></body></html>`,
    expect: {
      doi: '10.1016/j.biopha.2024.115980',
      title: 'Platinum drug sensitivity across cell lines',
      journal: 'Biochemical Pharmacology', year: '2024',
      volume: '220', pages: '115980',
      hitsIncludes: ['jsonld', 'doi-text'], confidenceMin: 0.85,
      ruleId: 'sciencedirect'
    }
  },
  {
    name: '未列白名单站点 · 通用规则 + doi.org 链接兜底',
    url: 'https://journal.example.org/articles/76543',
    domValues: { title: ['A novel inhibitor of TOX'], journal: ['Example Journal'] },
    html: `
<html><head><title>Example Journal</title></head>
<body><h1>A novel inhibitor of TOX</h1>
<a href="https://doi.org/10.7554/eLife.76543">Read the DOI</a></body></html>`,
    expect: {
      doi: '10.7554/eLife.76543',
      title: 'A novel inhibitor of TOX',
      journal: 'Example Journal',
      hitsIncludes: ['site-rule', 'doi-text'], ruleId: 'generic'
    }
  },
  {
    name: '站点规则优先于通用 meta（可配置覆盖）',
    url: 'https://www.nature.com/articles/s12345-024-00001-1',
    domValues: { title: ['Correct DOM Title'] },
    html: `
<html><head><title>Article | Nature</title>
<meta name="citation_title" content="WRONG META TITLE">
<meta name="citation_doi" content="10.1038/s12345-024-00001-1">
</head><body></body></html>`,
    expect: {
      doi: '10.1038/s12345-024-00001-1',
      title: 'Correct DOM Title',
      source: { title: 'site-rule' }, hitsIncludes: ['site-rule'], ruleId: 'nature'
    }
  },
  {
    name: 'microdata itemprop 通用层',
    url: 'https://micro.example.org/article/42',
    itemprops: {
      headline: ['Microdata article title'],
      author: ['Doe, Jane', 'Roe, Richard'],
      datepublished: ['2018-06-01'],
      volumenumber: ['42'],
      issuenumber: ['3'],
      pagestart: ['11'],
      pageend: ['20'],
      doi: ['10.1000/microdata.42']
    },
    html: `<html><head><title>Microdata journal</title></head><body></body></html>`,
    expect: {
      doi: '10.1000/microdata.42',
      title: 'Microdata article title', year: '2018',
      volume: '42', issue: '3', pages: '11–20', authorsCount: 2,
      hitsIncludes: ['microdata']
    }
  },
  {
    name: '参考文献 citation_reference 不得误判为本文 DOI',
    url: 'https://www.nature.com/articles/s00000-000-00000-0',
    html: `
<html><head><title>Nature article</title>
<meta name="citation_reference" content="Smith J. Nature 2010; 466: 1-5. doi:10.9999/fake.reference.1">
<meta name="citation_doi" content="10.1038/nature12373">
</head><body></body></html>`,
    expect: { doi: '10.1038/nature12373' }
  },
  {
    name: '只有参考文献 DOI 时不应产出本文 DOI',
    url: 'https://www.nature.com/articles/s00000-000-00000-1',
    html: `
<html><head><title>Nature article without DOI meta</title>
<meta name="citation_reference" content="Jones A. Cell 2015; 160: 1-9. doi:10.9999/only.reference.2">
</head><body></body></html>`,
    expect: { doi: '' }
  },
  {
    name: '空页面 · 负例',
    url: 'https://empty.example.org/',
    html: `<html><head></head><body></body></html>`,
    expect: { doi: '', title: '', confidenceLabel: '未识别' }
  }
];
