/* src/shared/i18n.js —— 弹窗 / 设置页的中英文界面
 *
 * 职责边界：
 *   - 只保存语言包、检测浏览器语言、解析偏好、查表替换；
 *   - 静态文案通过 data-i18n* 属性写入 textContent / placeholder / title / aria-label，
 *     不拼接 HTML 字符串；
 *   - 不读取页面内容、不联网、不依赖 chrome.i18n（后者无法覆盖用户选择）。
 *
 * 跟随系统判定：navigator.languages[0] || navigator.language，
 * 以 zh 开头（zh、zh-CN、zh-Hans、zh-Hant…）→ 中文；其余一律英文（含 ja、fr、de、ru 等）。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  var MODES = ['auto', 'zh', 'en'];
  var DEFAULT_MODE = 'auto';
  var LOCALES = ['zh', 'en'];

  var MESSAGES = {
    zh: {
      extName: 'Citation Snap 引文速取',
      brandSub: 'Citation Snap · 论文元数据提取',
      settings: '设置',
      loading: '正在读取当前页面…',
      readFail: '读取失败：{msg}\n\n若页面不在白名单内，请确认已点击扩展图标（activeTab 需用户手势）；\n也可在设置中添加该站点的规则。',
      doi: 'DOI',
      copy: '复制',
      notRecognized: '未识别',
      titleLabel: '标题',
      authorsLabel: '作者',
      publicationInfo: '出版信息',
      doiOpen: '在 doi.org 打开 ↗',
      checkUpdate: '检查更新',
      menuCopyDoi: '复制本页论文 DOI',
      menuCopyCitation: '复制本页论文引文',

      confidence: '置信度 {label} ({value})',
      ruleLabel: '规则 {rule}',
      generic: '通用',
      layers: '命中层 {layers}',
      verifyWarn: '⚠ 建议人工核对',
      copyDoiOk: 'DOI 已复制',
      copyCitationOk: '引文已复制',
      copyFail: '复制失败，请手动选择文本',

      metaSection: '识别结果',
      citationSection: '生成引文',
      format: '格式',
      copyCitation: '复制规范化引文',
      cslHint: '导入的 CSL · 子集渲染：序号固定 1，斜体/粗体等富文本忽略',
      diff: '差异：{items}',
      builtinFormat: '内置格式 · {group}',

      /* ---- 弹窗「卡片台」：模块名 / 8 个字段 / 置信度灯与面板 ---- */
      modMeta: '元数据',
      modCite: '引文',
      journalLabel: '期刊',
      yearLabel: '年代',
      volumeLabel: '卷',
      issueLabel: '期',
      pagesLabel: '页码',
      copyField: '复制 {label}',
      copyFieldOk: '已复制 {label}',
      openDoi: '在 doi.org 打开',
      fmtLabel: '引文格式',
      previewLabel: '引文预览',
      confDetails: '置信度详情',
      /* ruleLabel / layers 是「标签 + 值」整句，面板两列布局需要拆开的纯标签 */
      ruleKey: '规则',
      layersKey: '命中层',
      tipConfidence: '置信度 {value} · {tier}',
      lightOpen: '置信度 {value}，{tier}。展开详情',
      manualCheck: '需人工核对',
      /* 置信度档位名（10-model.js 以中文给出，这里只做界面层映射） */
      tierFull: '完整',
      tierUsable: '可用',
      tierPartial: '部分',
      tierFragment: '片段',
      tierNone: '未识别',

      updateSection: '版本更新',
      newVersion: '新版本',
      currentVersion: '当前 v{version}',
      updateAsk: '发现新版本，是否下载更新？',
      updateYes: '是，查看下载',
      updateNo: '忽略此版本',
      downloadZip: '下载 zip 文件',
      openRelease: '打开 Release 页 ↗',
      back: '返回',
      updateTip: '下载后覆盖扩展目录，再到 chrome://extensions 点「刷新」。',
      noReleaseNotes: '（该版本未提供更新说明）',
      updateCheckFail: '检查更新失败：{msg}',
      upToDate: '已是最新版本',
      checkFailed: '检查失败',
      ignoredVersion: '已忽略版本 {v}',

      settingsDocTitle: 'Citation Snap 引文速取 · 设置',
      settingsTitle: '设置与站点规则',
      settingsSub: 'Citation Snap 引文速取 · 设置仅存本地与同步存储，不上传页面内容',
      navGeneral: '基本设置',
      navUpdate: '版本更新',
      navCsl: '引文样式',
      navRules: '站点规则',
      navFormat: '规则格式',

      localeLabel: '界面语言',
      localeAuto: '跟随系统',
      localeZh: '中文',
      localeEn: '英文',
      localeHint: '跟随系统根据浏览器语言自动选择：中文环境显示中文，其他语言一律显示英文。',

      themeLabel: '界面色调',
      themeClassic: '暖纸朱砂',
      themeBlue: '靛蓝',
      themeGreen: '青碧',
      themeViolet: '紫藤',
      themeGraphite: '石墨',
      themeHint: '只改变扩展界面的配色，不影响引文内容；全部为浅色方案。',

      defaultFormat: '默认引文格式',
      authorNameOrder: '无逗号作者名',
      authorAuto: '保留原样（推荐）',
      authorSplit: '按「姓 名」拆分为「姓, 名」',
      authorHint: '仅影响 citation_author 等未提供「姓, 名」格式的来源。',
      etAlLabel: 'GB/T 7714 省略后缀',
      etAlPlaceholder: '等 或 et al',
      etAlHint: '作者超过 3 位时，取前 3 位并追加该后缀。',
      badgeLabel: '工具栏徽章',
      badgeDesc: '白名单站点识别到 DOI 时显示 DOI 徽章',
      badgeHint: '只读取当前页面 DOM，不记录浏览历史。',
      crossrefLabel: 'Crossref 补全',
      crossrefDesc: '缺失字段时查询 Crossref 补全',
      crossrefHint: '首次开启会请求可选主机权限 https://api.crossref.org/*；仅发送 DOI，不发送页面内容。',
      quota: '同步存储占用：{sync} B / 约 102400 B（单条约 8192 B 上限）　·　本机 CSL 样式占用：{local} B（上限约 2 MB）',

      checkNow: '立即检查',
      clearIgnored: '清除忽略',
      updateMode: '检测方式',
      modeAuto: '自动检测（每次使用前）',
      modeManual: '仅手动检测',
      modeOff: '关闭',
      modeHint: '自动模式每 6 小时最多请求一次 GitHub API；快捷键 / 右键复制时也会顺带刷新缓存，但不弹提示。',
      statusCurrent: '当前版本 {v}',
      statusCached: '缓存的最新版：{v}（来自缓存）',
      statusNoCheck: '尚无检测记录',
      statusHasUpdate: '有新版本可下载',
      statusReadFail: '更新状态读取失败：{msg}',
      updateNotice: '检测到新版本只提供下载按钮，不会自动下载、安装或覆盖文件。下载后需覆盖扩展目录，并在 chrome://extensions 点「刷新」。',
      ignoredList: '已忽略版本：{v}',

      cslSection: '引文样式',
      importCsl: '＋ 导入 .csl',
      clearAll: '清空全部',
      cslHint: '从 Zotero Style Repository 或 CSL 官方仓库下载独立样式后导入，可一次选多个文件。文件作为纯文本保存在本机 chrome.storage.local，不跨设备同步、不联网、绝不作为脚本执行；「导出配置」会一并备份。',
      thStyleName: '样式名称',
      thId: 'ID',
      thSize: '大小',
      thDiff: '已知差异',
      thOps: '操作',
      noDiff: '无',
      nDiff: '{n} 项差异',
      preview: '预览',
      setDefault: '设为默认',
      delete: '删除',
      cslEmpty: '尚未导入任何 CSL 样式。弹窗与设置页的「默认引文格式」会自动列出已导入的样式。',
      close: '关闭',
      samplePreview: '示例预览',
      renderScope: '渲染范围：只生成一条参考文献条目，序号固定为 1。不支持排序、同名消歧、ibid、文内引用、页码范围压缩；斜体/粗体/上下标等富文本在纯文本里被忽略；依赖样式会被拒绝。逐条样式差异见上表。',

      rulesSection: '站点规则',
      add: '＋ 新增',
      import: '导入',
      export: '导出',
      reset: '恢复内置默认',
      rulesHint: '规则按 priority 降序匹配；同一主机仅应用优先级最高的一条。所有字段均回落到通用解析层。',
      thName: '名称',
      thHost: '主机',
      thPriority: '优先级',
      thState: '状态',
      thSource: '来源',
      enabled: '启用',
      disabled: '停用',
      builtin: '内置',
      builtinEdited: '内置·已改',
      custom: '自定义',
      edit: '编辑',

      docsSection: '规则格式',
      docsHint: '每条规则以 rule.<id> 单独存入 chrome.storage.sync，跨设备同步。selectors 的键必须取自引文字段白名单；值为 CSS 选择器数组，命中第一组有值的选择器即停止。host 支持 nature.com（含子域）、*.springer.com、link.*.org、*。',
      fieldsHint: '可用字段：doi, title, authors, journal, year, volume, issue, pages, url, pmid。内置规则的 CSS 选择器为启发式示例（verified:false），出版社改版后请按当前 DOM 调整。',

      editorTitle: '编辑规则',
      newRule: '新增规则',
      cancel: '取消',
      save: '校验并保存',
      ruleSizeHint: '单条规则 ≤ 约 8KB（storage.sync QUOTA_BYTES_PER_ITEM）',

      saved: '设置已保存',
      checking: '正在检查更新…',
      foundNew: '发现新版本 {v}',
      clearedIgnored: '已清除忽略版本',
      permissionDenied: '权限被拒绝，未开启 Crossref 补全',
      importedRules: '已导入 {n} 条规则',
      ruleSaved: '规则已保存',
      ruleEnabled: '规则已启用',
      ruleDisabled: '规则已停用',
      ruleDeleted: '规则已删除',
      exported: '已导出配置',
      importedCsl: '已导入 {n} 个 CSL 样式',
      importedCslPartial: '已导入 {ok} 个；失败 {bad} 个：\n{errors}',
      cslDefaultSet: '默认引文格式已设为 {v}',
      cslDeleted: '已删除样式',
      cslCleared: '已清空导入的 CSL 样式',
      rulesReset: '已恢复内置默认',
      opFailed: '操作失败：{msg}',
      jsonParseFail: 'JSON 解析失败：{msg}',
      ruleDeleteConfirm: '删除规则 {id}？\n这是内置规则，删除后可用「恢复默认」找回。',
      customRuleDeleteConfirm: '删除规则 {id}？',
      resetConfirm: '恢复内置默认规则？自定义规则与对内置规则的修改都会被清除，未修改过的内置规则将随扩展版本自动更新。',
      cslDeleteConfirm: '删除导入的样式「{v}」？',
      cslClearConfirm: '清空全部 {n} 个导入样式？内置格式不受影响；该操作不可撤销。',
      knownDiff: '── 已知差异 ──'
    },

    en: {
      extName: 'Citation Snap 引文速取',
      brandSub: 'Citation Snap · Paper metadata extractor',
      settings: 'Settings',
      loading: 'Reading the current page…',
      readFail: 'Could not read this page: {msg}\n\nIf the site is not allowlisted, click the extension icon first (activeTab needs a user gesture);\nyou can also add a rule for this site in Settings.',
      doi: 'DOI',
      copy: 'Copy',
      notRecognized: 'Not found',
      titleLabel: 'Title',
      authorsLabel: 'Authors',
      publicationInfo: 'Publication',
      doiOpen: 'Open at doi.org ↗',
      checkUpdate: 'Check for updates',
      menuCopyDoi: 'Copy paper DOI (this page)',
      menuCopyCitation: 'Copy paper citation (this page)',

      confidence: 'Confidence {label} ({value})',
      ruleLabel: 'Rule {rule}',
      generic: 'Generic',
      layers: 'Layers {layers}',
      verifyWarn: '⚠ Verify manually',
      copyDoiOk: 'DOI copied',
      copyCitationOk: 'Citation copied',
      copyFail: 'Copy failed — please select the text manually',

      metaSection: 'Detected metadata',
      citationSection: 'Citation',
      format: 'Format',
      copyCitation: 'Copy formatted citation',
      cslHint: 'Imported CSL · subset rendering: index fixed at 1; rich text such as italics/bold is ignored',
      diff: 'Differences: {items}',
      builtinFormat: 'Built-in · {group}',

      /* ---- Popup "desk" layout: module names / 8 fields / confidence lamp ---- */
      modMeta: 'Metadata',
      modCite: 'Citation',
      journalLabel: 'Journal',
      yearLabel: 'Year',
      volumeLabel: 'Volume',
      issueLabel: 'Issue',
      pagesLabel: 'Pages',
      copyField: 'Copy {label}',
      copyFieldOk: '{label} copied',
      openDoi: 'Open at doi.org',
      fmtLabel: 'Citation format',
      previewLabel: 'Citation preview',
      confDetails: 'Confidence details',
      ruleKey: 'Rule',
      layersKey: 'Layers',
      tipConfidence: 'Confidence {value} · {tier}',
      lightOpen: 'Confidence {value}, {tier}. Show details',
      manualCheck: 'Manual check required',
      tierFull: 'Complete',
      tierUsable: 'Usable',
      tierPartial: 'Partial',
      tierFragment: 'Fragment',
      tierNone: 'Unrecognized',

      updateSection: 'Update',
      newVersion: 'New version',
      currentVersion: 'Current v{version}',
      updateAsk: 'A newer version is available. Download it?',
      updateYes: 'Yes, show download',
      updateNo: 'Ignore this version',
      downloadZip: 'Download zip',
      openRelease: 'Open release page ↗',
      back: 'Back',
      updateTip: 'After downloading, replace the extension files and click “Reload” at chrome://extensions.',
      noReleaseNotes: '(No release notes provided)',
      updateCheckFail: 'Update check failed: {msg}',
      upToDate: 'You are up to date',
      checkFailed: 'Check failed',
      ignoredVersion: 'Ignored version {v}',

      settingsDocTitle: 'Citation Snap 引文速取 · Settings',
      settingsTitle: 'Settings & site rules',
      settingsSub: 'Citation Snap 引文速取 · Settings stay local/synced; page content is never uploaded',
      navGeneral: 'General',
      navUpdate: 'Update',
      navCsl: 'Styles',
      navRules: 'Site rules',
      navFormat: 'Rule format',

      localeLabel: 'Interface language',
      localeAuto: 'Follow system',
      localeZh: 'Chinese',
      localeEn: 'English',
      localeHint: 'Follow system uses the browser language: Chinese environments show Chinese; all other languages show English.',

      themeLabel: 'Color theme',
      themeClassic: 'Warm paper',
      themeBlue: 'Indigo blue',
      themeGreen: 'Teal green',
      themeViolet: 'Violet',
      themeGraphite: 'Graphite',
      themeHint: 'Changes only the extension’s colors, not citation content. All themes are light.',

      defaultFormat: 'Default citation format',
      authorNameOrder: 'Author names without commas',
      authorAuto: 'Keep as-is (recommended)',
      authorSplit: 'Split “Last First” into “Last, First”',
      authorHint: 'Only affects sources such as citation_author that do not use a “Last, First” form.',
      etAlLabel: 'GB/T 7714 truncation suffix',
      etAlPlaceholder: '等 or et al',
      etAlHint: 'When there are more than 3 authors, the first 3 are kept and this suffix is appended.',
      badgeLabel: 'Toolbar badge',
      badgeDesc: 'Show a DOI badge when a DOI is found on allowlisted sites',
      badgeHint: 'Reads only the current page DOM; browsing history is not recorded.',
      crossrefLabel: 'Crossref enrichment',
      crossrefDesc: 'Query Crossref for missing fields',
      crossrefHint: 'Enabling this requests optional host access to https://api.crossref.org/*; only the DOI is sent, never page content.',
      quota: 'Synced storage: {sync} B / ~102400 B (~8192 B per item)　·　Local CSL styles: {local} B (~2 MB limit)',

      checkNow: 'Check now',
      clearIgnored: 'Clear ignored',
      updateMode: 'Check mode',
      modeAuto: 'Automatic (on every use)',
      modeManual: 'Manual only',
      modeOff: 'Off',
      modeHint: 'Automatic checks hit the GitHub API at most once every 6 hours; shortcut / context-menu copies also refresh the cache silently.',
      statusCurrent: 'Current version {v}',
      statusCached: 'Latest cached: {v} (from cache)',
      statusNoCheck: 'No check yet',
      statusHasUpdate: 'Update available',
      statusReadFail: 'Could not read update status: {msg}',
      updateNotice: 'When a newer version is found, only a download link is shown — nothing is downloaded, installed or overwritten automatically. Replace the extension files and click “Reload” at chrome://extensions.',
      ignoredList: 'Ignored versions: {v}',

      cslSection: 'Citation styles',
      importCsl: '+ Import .csl',
      clearAll: 'Clear all',
      cslHint: 'Download standalone styles from the Zotero Style Repository or the official CSL repository, then import one or more files. Files are stored as plain text in chrome.storage.local on this device — not synced, never fetched, never executed; “Export config” includes them.',
      thStyleName: 'Style name',
      thId: 'ID',
      thSize: 'Size',
      thDiff: 'Differences',
      thOps: 'Actions',
      noDiff: 'None',
      nDiff: '{n} differences',
      preview: 'Preview',
      setDefault: 'Set default',
      delete: 'Delete',
      cslEmpty: 'No CSL styles imported yet. Imported styles appear automatically in the “Default citation format” lists.',
      close: 'Close',
      samplePreview: 'Sample preview',
      renderScope: 'Rendering scope: one bibliography entry only, with a fixed index of 1. Sorting, disambiguation, ibid, in-text citations, page-range compression and rich text (italics/bold/superscript) are not supported; dependent styles are rejected. See the table above for per-style differences.',

      rulesSection: 'Site rules',
      add: '+ Add',
      import: 'Import',
      export: 'Export',
      reset: 'Reset to built-in',
      rulesHint: 'Rules are matched by descending priority; only the highest-priority rule applies to a host. Every field falls back to the generic parsers.',
      thName: 'Name',
      thHost: 'Host',
      thPriority: 'Priority',
      thState: 'State',
      thSource: 'Source',
      enabled: 'Enabled',
      disabled: 'Disabled',
      builtin: 'Built-in',
      builtinEdited: 'Built-in · edited',
      custom: 'Custom',
      edit: 'Edit',

      docsSection: 'Rule format',
      docsHint: 'Each rule is stored separately as rule.<id> in chrome.storage.sync and synced across devices. Keys in selectors must come from the citation-field allowlist; values are CSS selector arrays and the first non-empty match wins. host supports nature.com (including subdomains), *.springer.com, link.*.org and *.',
      fieldsHint: 'Allowed fields: doi, title, authors, journal, year, volume, issue, pages, url, pmid. Built-in CSS selectors are heuristic examples (verified:false); adjust them to the current DOM after a publisher redesign.',

      editorTitle: 'Edit rule',
      newRule: 'New rule',
      cancel: 'Cancel',
      save: 'Validate & save',
      ruleSizeHint: 'One rule ≤ ~8KB (storage.sync QUOTA_BYTES_PER_ITEM)',

      saved: 'Settings saved',
      checking: 'Checking for updates…',
      foundNew: 'New version {v} found',
      clearedIgnored: 'Ignored versions cleared',
      permissionDenied: 'Permission denied — Crossref enrichment was not enabled',
      importedRules: 'Imported {n} rules',
      ruleSaved: 'Rule saved',
      ruleEnabled: 'Rule enabled',
      ruleDisabled: 'Rule disabled',
      ruleDeleted: 'Rule deleted',
      exported: 'Configuration exported',
      importedCsl: 'Imported {n} CSL styles',
      importedCslPartial: 'Imported {ok}; failed {bad}:\n{errors}',
      cslDefaultSet: 'Default citation format set to {v}',
      cslDeleted: 'Style deleted',
      cslCleared: 'Imported CSL styles cleared',
      rulesReset: 'Built-in defaults restored',
      opFailed: 'Operation failed: {msg}',
      jsonParseFail: 'JSON parse failed: {msg}',
      ruleDeleteConfirm: 'Delete rule {id}?\nThis is a built-in rule; you can restore it with “Reset to built-in”.',
      customRuleDeleteConfirm: 'Delete rule {id}?',
      resetConfirm: 'Reset to built-in rules? Custom rules and edits to built-ins will be removed; untouched built-ins update automatically with future extension versions.',
      cslDeleteConfirm: 'Delete imported style “{v}”?',
      cslClearConfirm: 'Clear all {n} imported styles? Built-in formats are unaffected; this cannot be undone.',
      knownDiff: '── Known differences ──'
    }
  };

  function validMode(m) { return MODES.indexOf(m) !== -1; }
  function validLocale(l) { return LOCALES.indexOf(l) !== -1; }

  /* 从浏览器语言标签推断中文 / 英文；非中文一律英文。 */
  function detectFromNavigator(nav) {
    var n = nav || (typeof navigator !== 'undefined' ? navigator : {});
    var raw = '';
    if (Array.isArray(n.languages) && n.languages.length) raw = n.languages[0];
    else if (typeof n.language === 'string') raw = n.language;
    raw = String(raw).trim().toLowerCase().replace(/_/g, '-');
    return /^zh(?:-|$)/.test(raw) ? 'zh' : 'en';
  }

  /* mode: auto / zh / en；nav 可注入以便测试。 */
  function resolve(mode, nav) {
    if (mode === 'zh' || mode === 'en') return mode;
    return detectFromNavigator(nav);
  }

  function translate(locale, key, vars) {
    var dict = MESSAGES[locale] || MESSAGES.en;
    var s = Object.prototype.hasOwnProperty.call(dict, key)
      ? dict[key]
      : (Object.prototype.hasOwnProperty.call(MESSAGES.en, key) ? MESSAGES.en[key] : key);
    if (!vars) return s;
    return String(s).replace(/\{(\w+)\}/g, function (all, name) {
      return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : all;
    });
  }

  /* 格式下拉框的分组名与标签由 60-formats.js 以中文定义，这里只做界面层映射，
   * 不改变引文渲染结果，也不修改原格式注册表。 */
  var GROUP_EN = {
    '通用': 'General', '化学': 'Chemistry', '生命科学 / 综合': 'Life sciences / General',
    '医学': 'Medicine', '导入的 CSL': 'Imported CSL'
  };
  var LABEL_EN = {
    'RIS（导入 EndNote / Zotero）': 'RIS (EndNote / Zotero import)',
    '紧凑单行': 'Compact one-line',
    'ACS（JACS 等，ACS Guide 2026）': 'ACS (JACS etc., ACS Guide 2026)',
    'RSC（Chem. Commun. 等）': 'RSC (Chem. Commun. etc.)',
    'Nature / Nature 系列': 'Nature / Nature family',
    'Vancouver / ICMJE（生物医学）': 'Vancouver / ICMJE (biomedical)'
  };
  var WARN_EN = {
    '所选 CSL 样式已不存在，已回落到 GB/T 7714；请在设置页重新导入。':
      'The selected CSL style no longer exists; fell back to GB/T 7714. Please re-import it in Settings.'
  };
  function groupLabel(group) {
    return current === 'en' && GROUP_EN[group] ? GROUP_EN[group] : group;
  }
  function formatLabel(label) {
    return current === 'en' && LABEL_EN[label] ? LABEL_EN[label] : label;
  }
  function warningText(text) {
    return current === 'en' && WARN_EN[text] ? WARN_EN[text] : text;
  }

  var current = 'zh';
  function setLocale(locale) { current = validLocale(locale) ? locale : 'en'; return current; }
  function getLocale() { return current; }
  function t(key, vars) { return translate(current, key, vars); }

  /* 静态文案：只写 textContent / placeholder / title / aria-label，绝不拼 HTML。 */
  function applyStatic(doc, locale) {
    var d = doc || (typeof document !== 'undefined' ? document : null);
    if (!d) return 0;
    var loc = validLocale(locale) ? locale : current;
    var count = 0;
    function fill(attr, prop) {
      var nodes = d.querySelectorAll('[' + attr + ']');
      for (var i = 0; i < nodes.length; i++) {
        nodes[i][prop] = translate(loc, nodes[i].getAttribute(attr));
        count++;
      }
    }
    /* aria-label 不是可赋值的同名属性（nodes[i].ariaLabel 无效），必须走 setAttribute。
       这里只统计真正实现了 setAttribute 的节点：applyStatic 可能拿到最小测试桩，
       桩上的缺失方法应当安静跳过，而不是让计数口径失真。 */
    function fillAttr(attr, name) {
      var nodes = d.querySelectorAll('[' + attr + ']');
      for (var i = 0; i < nodes.length; i++) {
        if (typeof nodes[i].setAttribute !== 'function') continue;
        nodes[i].setAttribute(name, translate(loc, nodes[i].getAttribute(attr)));
        count++;
      }
    }
    fill('data-i18n', 'textContent');
    fill('data-i18n-placeholder', 'placeholder');
    fill('data-i18n-title', 'title');
    fillAttr('data-i18n-aria', 'aria-label');
    if (d.documentElement) d.documentElement.lang = loc === 'zh' ? 'zh-CN' : 'en';
    return count;
  }

  var api = {
    MODES: MODES, LOCALES: LOCALES, DEFAULT_MODE: DEFAULT_MODE, MESSAGES: MESSAGES,
    validMode: validMode, validLocale: validLocale,
    detectFromNavigator: detectFromNavigator, resolve: resolve,
    translate: translate, setLocale: setLocale, getLocale: getLocale,
    t: t, applyStatic: applyStatic,
    groupLabel: groupLabel, formatLabel: formatLabel, warningText: warningText
  };
  DC.I18n = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
