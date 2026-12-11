# DOI引文速取 · Citation Snap

基于 **Manifest V3** 的 Chromium（Chrome / Edge）扩展：在期刊论文页一键提取 DOI 与引文元数据，复制 DOI 或规范化引文文本。面向生物医药 / 化学领域，内置 Nature、Science、Cell、ACS、Springer、Wiley、Elsevier(ScienceDirect) 等站点规则、**13 种引文格式**（含 Nature / Science / Cell / ACS / Angewandte / RSC / PNAS / Vancouver），并支持**导入 CSL 样式文件**扩展任意期刊格式与**可配置站点规则**。

> 交付状态：可直接「加载已解压的扩展程序」运行（当前 **v1.4.0**，本地预览版，未发布；相对线上 v1.3.2 的增量是一组代码审查修复：右键菜单国际化、离屏文档并发锁、清单空值兜底、后台检测收尾窗口。功能层面沿用全新界面、中英文界面语言、五种浅色配色、仓库与安装包改名后的版本检测适配、桌面弹窗宽度修复、设置页版本号动态读取与版本检测后台命名空间修复）；Node 验证用例 **305/305 通过**，项目静态自检 **138/138 通过**，后台运行时 **9/9 通过**，真实 Chrome DOM 烟测 **12/12 通过**，真实 Nature Chemistry 页面逐层诊断通过。发布到商店属于对外动作，仅提供方案（见 `STORE_REVIEW.md`），需人工确认后执行。



---

## 1. 运行方式

1. Chrome / Edge 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启「开发者模式」。
2. 选择「加载已解压的扩展程序」，指向仓库根目录（或分发包解压后的扩展目录）。
3. 打开任意论文页，点击工具栏图标 → 弹窗显示 DOI / 标题 / 作者 / 期刊 / 年份 / 卷期页 → 「复制 DOI」或选格式后「复制规范化引文」。
4. 其他入口：
   - 快捷键 `Alt+Shift+D`（复制 DOI）、`Alt+Shift+C`（复制引文），可在扩展快捷键页改键；
   - 页面右键菜单「复制本页论文 DOI / 引文」；
   - 单击图标打开弹窗；设置页可管理站点规则与偏好。
5. 图标资源随仓库提供，也可用 `scripts/make_icons.py` 重新生成（纯 Python 标准库，无需 Pillow）：`python scripts/make_icons.py`（Windows 可用 `C:/Python313/python.exe scripts/make_icons.py`）。
6. **从旧版本升级**：在 `chrome://extensions` 点击扩展卡片上的「刷新」图标，然后重新打开论文页；已注入的旧内容脚本不会自动替换。v1.0.2 起，未被手工编辑过的内置规则会随版本自动更新。v1.1.0 新增的 CSL 引擎会随刷新注入；已导入的样式保存在 `storage.local`，刷新不会丢失。v1.1.1 的作者清洗与内置规则更新同样在刷新后生效。v1.2.0 的检测偏好在 `storage.sync`、检测缓存在 `storage.local`；v1.3.0 的界面语言与色调偏好同样存于 `storage.sync`，刷新均不影响。v1.3.1 的桌面弹窗宽度与设置页版本号修复在刷新后即生效，不改动任何偏好数据。v1.3.2 修复了「立即检查 / 忽略此版本」报 `DC is not defined` 的后台命名空间缺失问题，刷新后即生效。

> 白名单内站点由 `content_scripts` 在 `document_idle` 自动注入；白名单外站点由 `activeTab` + `scripting.executeScript` 在**点击扩展图标**（用户手势）时按需注入，因此不需要 `<all_urls>`。

---

## 2. 项目结构

| 路径 | 作用 |
| --- | --- |
| `manifest.json` | MV3 清单：权限、主机匹配、脚本注入顺序（含 `65-csl.js`）、命令、CSP |
| `src/background/service-worker.js` | 事件驱动后台：命令 / 右键 / 徽章 / 可选 Crossref / 离屏剪贴板 / **GitHub 版本检测与缓存** |
| `src/content/00-namespace.js` | 扩展私有命名空间 + 解析层优先级常量 |
| `src/content/10-model.js` | 引文记录模型（含 `journalAbbr`）、字段合并（首个非空值获胜）、来源追溯、置信度 |
| `src/content/20-normalize.js` | DOI / 作者 / 年份 / 卷期页 / 标题 / 期刊缩写规范化；作者 ORCID / `na1` / 单位上标清洗（纯函数） |
| `src/content/30-readers.js` | DOM → 纯 JSON 快照；参考文献区排除；`doi`/`url` 字段链接取 href |
| `src/content/40-parsers.js` | 8 层解析器 + 分级 DOI 兜底（纯函数，可 Node 测试） |
| `src/content/50-site-rules.js` | 9 条内置规则（DOI 统一前置声明式 meta）+ 主机匹配 + 规则校验 |
| `src/content/60-formats.js` | **13 种内置引文格式**注册表、分组、渲染器，以及 CSL 格式分发与回落 |
| `src/content/65-csl.js` | **零依赖 CSL 1.0.x 子集渲染器**：XML 词法器 / 样式校验 / 渲染 / 安全限额 |
| `src/content/70-extractor.js` | 编排解析层、字段级校验、DOI 权威层纠偏、末端规范化、置信度 |
| `src/content/90-bridge.js` | 内容脚本入口：消息桥接、幂等保护、徽章上报、按当前格式生成复制文本 |
| `src/shared/update-check.js` | **版本检测纯逻辑**：版本比较、Release 解析、下载链接白名单、缓存时效判定（无网络请求） |
| `src/shared/i18n.js` | **中英文界面语言包**：跟随系统检测（zh*→中文，其余→英文）、手动 zh/en 覆盖、占位符替换、静态文案注入、格式标签英文化 |
| `src/shared/theme.js` | **浅色配色方案模块**：五种色调校验、`data-theme` 注入、偏好回落（不读页面、不联网） |
| `src/shared/storage.js` | `storage.sync` 规则合并 / 墓碑 / 导入导出；`storage.local` CSL 样式与更新缓存；双区配额保护 |
| `src/shared/ui.css` | **共享设计系统**：语义 token（字体 / 间距 / 圆角 / 色彩）、按钮/表单/标记/定义列表原语、五套浅色配色、减少动效 |
| `src/popup/{popup.html,popup.css,popup.js}` | 弹窗 UI：三段线性流（识别结果 / 生成引文 / 版本更新）、分组格式下拉、CSL 提示、一键复制、两步下载 |
| `src/options/{options.html,options.css,options.js}` | 设置页：五个 `data-module` 分区、桌面侧栏 / 手机横向导航、偏好 + 站点规则 + **CSL 样式管理** + 配置导入导出 + **自动/手动/关闭检测与忽略版本** |
| `src/offscreen/{clipboard.html,clipboard.js}` | 离屏文档，仅供 service worker 写剪贴板 |
| `assets/icon{16,32,48,128}.png` | 扩展图标 |
| `DOI-Citation-Snap_v1.3.2.zip` | v1.3.2 可直接加载的分发包（命名规则 `DOI-Citation-Snap_v<版本号>.zip`，仓库根目录同步提供） |
| `scripts/{make_icons.py,build_live_fixture.py,build_author_fixture.js}` | 图标生成；真实页面 HTML → 结构化快照夹具（DOI / 作者两例） |
| `tests/{run-tests.js,fixtures.js,html-scanner.js,check-project.js,background-runtime.js,repro-nature.js,browser-smoke.js}` | 验证用例、项目自检、后台运行时模拟、逐层诊断、真实 Chrome DOM 烟测 |
| `tests/csl/*.csl` | 11 个官方 CSL 样式夹具（10 独立 + 1 依赖），用于引擎离线回归 |
| `tests/live/nature-s41557-026-02249-9.json` | 2026-11-27 真实 Nature Chemistry 页面快照（DOI 线上缺陷回归夹具） |
| `tests/live/springer-nature-s41586-026-11141-y.json` | 2026-12-07 真实 Springer Nature 页面快照（作者 ORCID / `na1` 清洗回归夹具） |
| `STORE_REVIEW.md` | 商店审核自检、权限理由、隐私政策草案、烟测清单 |
| `LICENSE` | MIT 许可证（Copyright (c) 2026 hkmambo），第三方 CSL 夹具的 CC BY-SA 例外见第 11 节 |

核心 JS 采用「IIFE + `globalThis.DoiCopier` 命名空间」写法：既能在内容脚本的 ISOLATED world 中按 `manifest.json` 顺序注入，也能被 Node `require` 直接测试；无打包步骤、无第三方依赖、无远程代码。CSL 引擎同样按此形态编写，且**零 DOM 依赖**，内容脚本、弹窗页、设置页、Node 四条路径共用同一份实现。

### 界面设计与模块扩展

界面采用「学术编辑台」风格：衬线展示字配系统正文，用细线、编号与留白建立层次，不用卡片套卡片。默认配色为暖纸 / 墨色 / 朱砂印章色，另提供靛蓝、青碧、紫藤、石墨四种浅色基调。

- **弹窗**：`01 识别结果 → 02 生成引文 → 03 版本更新（按需出现）` 三段线性流。DOI 等宽呈现并支持点选，元数据按「标题 / 作者 / 出版行」排列，复制按钮是唯一的强引导操作。
- **设置页**：五个 `data-module` 分区（基本设置 / 版本更新 / 引文样式 / 站点规则 / 规则格式）。桌面为 sticky 侧栏，手机改为可横向滚动的分区标签；表格用滚动容器承载，**不隐藏列**。
- **触屏适配**：点击目标 ≥ 44px、正文 16px、避开刘海安全区、不依赖 hover；尊重 `prefers-reduced-motion`，界面固定为浅色，不跟随系统深色模式。
- **跨平台宽度**：桌面版 Chrome / Edge 的 action popup 宽度由内容 shrink-to-fit 反推，首帧视口可能只有约 190px。**禁止用 `(max-width: …)` 媒体查询把宽度交还视口**——首帧一旦命中，`html` 变成 100% 的窄视口，`body.scrollWidth` 也随之变窄，弹窗会被永久锁死（表现为标题与 DOI 逐字竖排）。`popup.css` 在 `html` 与 `body` 上同时写死 `480px` 绝对宽度（Chrome 按 `body` 尺寸定宽，只写 `html` 不够），`popup.js` 再用行内样式兜底；仅 `@media (pointer: coarse) and (hover: none)` 的触屏浏览器把宽度交还浏览器外壳。`check-project.js` 有专门的防回归断言。宽度不使用 `vw`（同样会形成循环依赖）。
- **界面语言**：设置页「基本设置 → 界面语言」提供跟随系统 / 中文 / 英文三选一，偏好存于 `storage.sync`。跟随系统读取 `navigator.languages[0] || navigator.language`，以 `zh` 开头显示中文，其余（en / ja / fr / de…）一律英文；手动选择可覆盖系统语言，切换后立即生效，无需重开页面。语言包集中在 `src/shared/i18n.js`，静态文案通过 `data-i18n` 注入，动态提示统一走 `t(key, vars)`。
- **界面色调**：设置页「基本设置 → 界面色调」提供暖纸朱砂 / 靛蓝 / 青碧 / 紫藤 / 石墨五选一，偏好存于 `storage.sync`，选择后弹窗与设置页立即生效。方案只覆盖纸面、墨色、分割线与强调色，状态色（成功 / 警告 / 危险）保持一致；新增方案只需在 `ui.css` 加一个 `[data-theme="…"]` 令牌块，并在 `theme.js` 的 `THEMES` 中登记。
- **新增模块**：在设置页 `nav` 增加一条 `data-nav` 链接和一个带 `id` 的 `<section data-module="…">` 即可自动获得导航与高亮；样式复用 `ui.css` 的 token 与 `.ui-*` 原语，无需改动现有事件绑定。扩展页 CSP 禁止远程字体与内联脚本，全部资源均为包内文件。

---

## 3. 权限配置

| 清单项                         | 值                                                                    | 用途                                                                                                         | 安装警告              |
| --------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------- |
| `permissions`               | `storage`                                                            | 偏好与站点规则跨设备同步（`storage.sync`）；导入的 CSL 样式存本机（`storage.local`）                                  | 无                 |
|                             | `activeTab`                                                          | 用户手势后临时访问当前标签页                                                                                             | 无                 |
|                             | `scripting`                                                          | 白名单外站点按需注入提取器                                                                                              | 无                 |
|                             | `clipboardWrite`                                                     | 写入剪贴板（复制 DOI / 引文）                                                                                         | **「修改您复制和粘贴的数据」** |
|                             | `contextMenus`                                                       | 右键一键复制                                                                                                     | 无                 |
|                             | `offscreen`                                                          | service worker 通过离屏文档写剪贴板                                                                                  | 无                 |
| `host_permissions`          | 12 条期刊白名单模式                                                          | 声明式注入 + 徽章（Nature / Science / Cell / ACS / Springer / BMC / Wiley / ScienceDirect / Elsevier / RSC / PNAS） | 「读取和更改您在所列网站上的数据」 |
|                             | `https://api.github.com/*`                                               | **v1.2.0 新增**：读取本仓库最新 Release 以检测新版本；不注入内容脚本                                                             | 「读取和更改您在所列网站上的数据」（含该域） |
| `optional_host_permissions` | `https://api.crossref.org/*`                                             | **默认关闭**的 Crossref 补全，用户在设置页开启时才请求                                                                         | 按需弹出              |
| 未申请                         | `<all_urls>`、`clipboardRead`、`tabs`、`webRequest`、`history`、`cookies`、`downloads` | 最小权限；下载由浏览器原生 `<a>` 链接完成，扩展不接管下载                                                   | —                 |

`content_security_policy.extension_pages = "script-src 'self'; object-src 'self'"`；所有扩展页仅引用本地脚本，无内联脚本、无内联事件处理器、无 `eval`。

> v1.1.0 **未新增任何权限**：`storage` 权限同时覆盖 `chrome.storage.sync` 与 `chrome.storage.local`。导入的 `.csl` 样式文件单份可达数十 KB，远超 `sync` 的 8KB/项配额，因此只写入本机 `local`、不跨设备同步；需要迁移时通过「设置页 → 导出配置」生成包含 `cslStyles` 的 JSON 备份再导入。导入的 CSL 只作为**数据**解析，引擎内无 `eval` / `new Function` / `fetch` / `importScripts` / `innerHTML`，符合 MV3 禁止远程托管代码的要求（静态检查见 `tests/check-project.js`）。

> v1.2.0 **新增一项主机权限** `https://api.github.com/*`，仅用于读取固定的 `releases/latest` 公开接口。请求只有 GET，不含页面正文、DOI、身份或浏览记录；检测结果写入 `storage.local`，自动模式每 6 小时最多请求一次。用户可在设置页选择「仅手动检测」或「关闭」，关闭后不产生任何请求。**未申请 `downloads` 权限**：下载通过浏览器原生链接触发，扩展不读取下载内容、不执行任何文件。

`minimum_chrome_version = "116"`：覆盖 `runtime.getContexts`、`offscreen`、`scripting.world`、`storage.session` 等能力；Edge 同版本 Chromium 内核适用。Chrome 157+ 可直接在 service worker 调用 `navigator.clipboard.writeText()`，届时可移除离屏文档（官方文档：迁移到 Service Worker）。

---

## 4. 解析管线

按 `DC.LAYER_ORDER` 顺序写入，**首个非空值获胜**；每个字段记录来源层，弹窗显示置信度与命中层。合并前逐层做字段级校验：无效 DOI 不占位；若 `site-rule` 的 DOI 与声明式元数据冲突，以声明式层为准（v1.0.1，见 8.1）。

| 顺序 | 层             | 依据                                                                                                                                                                                 | 主要字段           |
| -- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| 1  | `site-rule`   | 用户/内置 CSS 选择器（DOI 首选 `citation_doi` / `doi` / `prism.doi` / `dc.identifier` meta）                                                                                                     | 全部（DOI 冲突时以声明式 meta 为准） |
| 2  | `highwire`    | `citation_title / citation_author / citation_journal_title / citation_journal_abbrev / citation_publication_date / citation_volume / citation_issue / citation_firstpage / citation_lastpage / citation_doi` | 全部             |
| 3  | `jsonld`      | schema.org `ScholarlyArticle`（含 `@graph`、`PropertyValue` identifier）                                                                                                               | 全部             |
| 4  | `dublin-core` | `DC.title / DC.creator / DC.issued / DC.relation.ispartof / DC.citation.* / DC.identifier`                                                                                         | 全部             |
| 5  | `microdata`   | `itemprop`                                                                                                                                                                         | 全部             |
| 6  | `opengraph`   | `og:title / og:site_name / article:published_time`                                                                                                                                 | 标题、期刊（低置信度）、年份 |
| 7  | `doi-text`    | 分级：声明式 meta → 非参考文献链接 → 正文（已移除参考文献区）→ URL，正则 `10.\d{4,9}/…`                                                                                                            | DOI 兜底         |
| 8  | `url`         | 页面 URL                                                                                                                                                                             | 落地页            |

关键防错：

- `citation_reference*`（参考文献 meta）中的 DOI **被明确排除**，不会误判为本文 DOI；
- 参考文献容器（`section[data-title="References"]`、`[data-container-section="references"]`、`.c-article-references`、`data-track*="reference"` 等）中的链接与正文在快照阶段被剔除；
- `doi` / `url` 字段对 `<a>` 取 `href` 而非锚文本，避免 `"Article"` / `"DOI"` 之类的值污染字段；
- DOI 清洗支持 `https://doi.org/`、`dx.doi.org/`、`doi:` 前缀、`%2F` 等百分号编码、查询串/`&` 截断、句末标点剥离，并保留平衡的括号后缀（历史型 DOI）；
- 单层解析抛错被捕获，其余层继续执行；
- 规范化只在末端做一次，避免多层重复清洗丢失信息。

**MV3 隔离世界**：内容脚本运行在 `ISOLATED`（`world` 显式声明），页面 JS 变量不可访问，但 DOM 共享。因此提取只读 `<meta>`、`<script type="application/ld+json">` 的 `textContent`、`itemprop`、`<a href>` 和可见文本；不注入 `MAIN` world、不执行页面代码、不修改页面 DOM。

**置信度**：doi 0.30 / title 0.20 / authors 0.15 / journal 0.12 / year 0.10 / volume 0.05 / issue 0.02 / pages 0.06；≥0.85「完整」、≥0.60「可用」、≥0.30「部分」。低于 0.60 时弹窗提示人工核对。`journalAbbr` 是 v1.1.0 为短刊名格式新增的辅助字段（来自 `citation_journal_abbrev` / `citation_journal_abbreviation`），**不计入置信度权重**；缺失时所有短刊名格式自动回落到期刊全称。

---

## 5. 可配置站点规则

设置在 `chrome.storage.sync` 中，每条规则独占一个 `rule.<id>` key（官方配额约 100KB 总量、**8KB/项**），因此跨设备同步且不会撑爆单项配额。

```json
{
  "id": "my-journal",
  "label": "示例期刊",
  "host": "journal.example.org",
  "priority": 95,
  "enabled": true,
  "selectors": {
    "title":   ["h1.article-title", "meta[name='citation_title']"],
    "authors": ["ul.authors li", "meta[name='citation_author']"],
    "journal": ["meta[name='citation_journal_title']"],
    "journalAbbr": ["meta[name='citation_journal_abbrev']"],
    "year":    ["meta[name='citation_publication_date']"],
    "volume":  ["meta[name='citation_volume']"],
    "issue":   ["meta[name='citation_issue']"],
    "pages":   ["meta[name='citation_pagination']"],
    "doi":     ["a[href*='doi.org']", "meta[name='citation_doi']"]
  }
}
```

- `host` 支持 `acs.org`（含子域）、`*.springer.com`、`link.*.org`、`*`（通用回退）；同主机只应用 `priority` 最高的一条。
- `selectors` 键限于 `doi, title, authors, journal, journalAbbr, year, volume, issue, pages, url, pmid`；值为 CSS 选择器数组，命中第一组有值的选择器即停止；非法选择器静默跳过并回落通用层。`journalAbbr` 只影响短刊名格式的输出，不影响置信度。
- 设置页支持新增 / 编辑 / 启停 / 删除 / JSON 导入导出 / 恢复内置默认，并在保存前做字段白名单与 8KB 体积校验。
- 规则**只作为本地 JSON 数据**随包发布或由用户手工录入，绝不从远程下载可执行配置（MV3 禁止远程托管代码）。

---

## 6. 引文格式

弹窗与设置页的下拉按 **5 个分组**显示：`通用` / `化学` / `生命科学 / 综合` / `医学` / `导入的 CSL`（无导入样式时最后一组不出现）。切换后预览即时刷新；快捷键 `Alt+Shift+C` 与右键菜单复制的同样是当前所选格式——复制文本由 `90-bridge.js` 统一按 `DC.Formats.render()` 生成，因此**弹窗、快捷键、右键三条路径完全一致**。

### 6.1 内置 13 种格式（v1.1.0）

| 分组 | ID | 输出样例 |
| --- | --- | --- |
| 通用 | `gbt7714` | `SMITH J A, JONES A B, 等. 题名[J]. 刊名, 年, 卷(期): 起–止页. DOI:10.…` |
| 通用 | `apa7` | `Smith, J. A., & Jones, A. B. (2021). Title. Journal, 591(7851), 512–518. https://doi.org/…` |
| 通用 | `ris` | `TY/AU/TI/JO/JF/PY/VL/IS/SP/EP/DO/UR/AN/ER`（导入 EndNote / Zotero） |
| 通用 | `bibtex` | `@article{…, pages = {512--518}, doi = {…}}` |
| 通用 | `compact` | 题名. 作者. 刊名, 年;卷(期):页码. doi:… |
| 化学 | `acs` | `(1) Smith, A. B.; Jones, C. D. Title. J. Am. Chem. Soc. 2026, 142, 123–130. https://doi.org/…` |
| 化学 | `angewandte` | `1. A. Smith, B. Jones, "Title", Angew. Chem. Int. Ed. 59 (2026): 123–130.` |
| 化学 | `rsc` | `1 A. Smith, B. Jones, Chem. Commun., 2026, 58, 123–130.` |
| 生命科学 / 综合 | `nature` | `1. Smith, J. A. & Jones, B. B. Title. Nat. Chem. 18, 1694–1707 (2026).` |
| 生命科学 / 综合 | `science` | `1. J. A. Smith, B. B. Jones, Title. Science 375, 123–130 (2022).` |
| 生命科学 / 综合 | `cell` | `1. Smith, J.A., Jones, B.B. (2021). Title. Cell 184, 123–135. https://doi.org/…` |
| 生命科学 / 综合 | `pnas` | `1. Smith, J. A., Jones, B. B., Title. Proc. Natl. Acad. Sci. U.S.A. 118, 123–130 (2021).` |
| 医学 | `vancouver` | `1. Smith JA, Jones BB. Title. Nat Med. 2026;18(10):1694–1707. doi:10.1038/…` |

短刊名优先使用 `journalAbbr`（`citation_journal_abbrev`），缺失时自动回落期刊全称；`endSentence()` 统一处理缩写末尾句点，避免 `Chen, W..` / `Nat. Chem..` 这类重复标点。

### 6.2 导入 CSL 样式（任意期刊格式）

样式来源：<https://github.com/citation-style-language/styles> 或 Zotero Style Repository（CC BY-SA）。**设置页 → 「引文样式（导入 CSL）」 → ＋ 导入 .csl**，支持一次选多个文件。

导入链路：

1. `DC.Csl.validateStyle()` 校验：根元素必须是 `<style>`、版本须为 `1.0.x`、必须含 `<bibliography><layout>`；**拒绝依赖样式**（dependent style 只有 `<info>` 且带 `rel="independent-parent"`，会提示改导入其独立父样式）；XML 未闭合或超过 512KB 直接拒绝。
2. 通过校验后写入 `chrome.storage.local` 的 `csl.styles` key，格式 id 为 **`csl:<styleId>`**（`<info><id>`；Zotero 样式 URL 会归一为 id）。同 id 重复导入为覆盖而非新增。
3. 样式表列出「名称 / ID / 大小 / 已知差异」，并支持 **预览**（用示例记录渲染一条真实条目）、**设为默认**、**删除**、**清空全部**；设置页同时显示 `sync` 与 `local` 两个存储区的占用量。
4. 限额：单文件 ≤ 512KB、总大小 ≤ 2MB、最多 40 个样式，超限给出明确报错。
5. 导出配置的 schema 升级为 `citation-snap/2`，包含 `cslStyles` 字段；导入旧版备份（无该字段）时**不清除本机已有样式**。
6. 若默认格式指向已被删除的样式，`DC.Formats.resolve()` 自动回落到 `gbt7714` 并在弹窗显示警告，复制的仍是有效引文文本而非错误提示。

`chrome.storage.onChanged` 同时监听 `sync.prefs` 与 `local.csl.styles`：在设置页改动格式或样式后，已打开的弹窗会即时刷新下拉与预览。

### 6.3 CSL 子集引擎的能力边界

**未引入 citeproc-js**：官方 npm 包为 `CPAL-1.0 OR AGPL-1.0` 双许可、解压约 976KB，放进扩展会带来强著佐权合规风险与「每个白名单页面都注入约 1MB」的开销。`65-csl.js` 自写轻量 XML 词法器，零第三方依赖、零 DOM 依赖、纯文本输出，浏览器与 Node 均可直接运行。

已支持：`macro` / `layout` / `text` / `group` / `choose`（`if` / `else-if` / `else`）/ `names` / `name` / `et-al` / `label` / `substitute` / `date` / `date-part` / `number` / `term`、affixes、delimiter、`text-case`、`form`、变量映射与 `<locale><terms>`；含 CSL 规范的 `group` 隐式变量抑制与 `match` 默认 `all` 语义。

已知差异（`collectWarnings()` 逐条检测，最多 8 条，显示在设置页「已知差异」列）：

- 只渲染 `<bibliography><layout>`，**不渲染文内引用**，不做排序 / 同名消歧 / ibid；`position`、`locator`、`disambiguate`、`is-uncertain-date` 条件按 false 处理；
- 一次只复制一条文献，`citation-number` 固定为 `1`；
- 不支持 `cs:name-part` 姓名粒子、`subsequent-author-substitute`、`page-range-format` 页码范围压缩；
- 斜体 / 粗体 / 上下标等富文本标记在纯文本输出中被忽略；
- 注释类（note）样式按文献条目渲染。

安全限额（防止恶意或损坏的 XML 卡死内容脚本）：XML ≤ 512KB、节点数 ≤ 20000、嵌套深度 ≤ 64、宏递归深度 ≤ 24、输出 ≤ 20000 字符。引擎内**无** `eval` / `new Function` / `fetch` / `importScripts` / `innerHTML` / `insertAdjacentHTML`，导入内容始终只作为数据处理。

> **内置格式与 CSL 均为工程可用简化实现**（姓名转写、团体作者、增刊标识、复杂条件分支等未完整覆盖）。正式投稿前请以期刊官方《作者指南》或 Zotero / EndNote 的最终输出复核。官方 `nature.csl` 与内置 `nature` 格式已做一致性回归。

---

## 7. 新版本检测（v1.2.0 起，v1.3.0 适配新仓库名）

以「加载已解压的扩展程序」方式安装时，Chrome 不会自动更新扩展（详见第 9 节限制）。本功能只做**检测 + 提供下载入口**，不会自动下载、安装或覆盖任何文件。

**三种模式**（设置页 → 版本更新检测）：

| 模式 | 行为 |
| --- | --- |
| 自动检测（默认） | 每次打开弹窗时检查；快捷键 / 右键复制时顺带刷新缓存但不弹提示；每 6 小时最多请求一次 API |
| 仅手动检测 | 只有点击弹窗页脚「检查更新」或设置页「立即检查」时才请求 |
| 关闭 | 不产生任何网络请求 |

**交互流程**：弹窗打开 → 后台读取 `releases/latest` → 比较 `manifest.version` 与 `tag_name` → 若有更新且未被忽略，弹窗显示「发现新版本 vX.Y.Z，是否下载更新？」→ 用户点「是，查看下载」后才出现下载按钮 → 点击由浏览器下载 zip。点「忽略此版本」后该版本不再提示，可在设置页清除忽略列表。

**安全与隐私边界**：

- API 地址固定为 `https://api.github.com/repos/hkmambo/DOI-Citation-Snap/releases/latest`，只有一个只读 GET，不含页面正文、DOI、身份或浏览记录。
- Release 说明只作为纯文本截取（1200 字符）并用 `textContent` 写入，不拼 HTML、不执行。
- 下载链接必须匹配 `https://github.com/hkmambo/DOI-Citation-Snap/releases/download/` 前缀且无查询串 / 片段，否则该附件被丢弃，只显示 Release 页链接。
- 只识别命名符合 `DOI-Citation-Snap_v<版本号>.zip` 的附件（优先与当前 Release 版本号完全一致的文件）；旧命名 `doi-citation-copier*.zip` 被忽略，避免误下载历史包。
- 未申请 `downloads` 权限；扩展不读取、不解压、不执行下载的文件。
- 检测失败静默，不影响提取与复制；手动检测时显示错误原因。

**存储**：检测偏好在 `storage.sync`（跨设备一致），缓存与忽略版本在 `storage.local`（每台设备独立，换设备不继承忽略列表）。

---

## 8. 验证用例

```bash
node tests/run-tests.js        # 305 项：13 个出版社夹具 + 两个真实页面回归 + 作者清洗 + 13 种格式 + 官方 CSL 样式 + 规则/样式存储 + 版本检测（含新仓库/包名）+ 中英文界面（含右键菜单文案）+ 五色主题
node tests/check-project.js    # 138 项：清单、文件引用、CSP、权限最小化、CSL / 更新链路、UI / i18n / 主题链路、弹窗宽度防自锁、设置页版本号、后台命名空间、菜单国际化、离屏并发锁、清单兜底、JS 语法
node tests/background-runtime.js  # 9 项：Node + vm 模拟 MV3 后台，验证菜单跟随语言、语言变化即时重建、并发复制只建一次离屏文档、清单缺失仍能启动
node tests/repro-nature.js     # 真实 Nature 页面逐层诊断（含 v1.0.0 缺陷对照）
node tests/browser-smoke.js    # 真实 Chrome headless DOM 烟测 12 项（无 Chrome 则自动 SKIP）
```

已执行结果（本机源码，含待发布的审查修复）：`run-tests.js` 通过 305 / 失败 0；`check-project.js` 通过 138 / 失败 0；`background-runtime.js` 通过 9 / 失败 0；`repro-nature.js` 输出 DOI `10.1038/s41557-026-02249-9`、置信度 1.00；`browser-smoke.js` 通过 12 / 失败 0。界面另在 190–1280px 九档桌面首帧视口（含 190px 窄首帧回归）、320–414px 四档触屏视口、五种配色与中英文模式下完成浏览器几何与渲染核对（桌面恒为 480px、触屏贴合视口、无横向溢出、点击目标与对比度达标）。

`tests/html-scanner.js` 用轻量 HTML 扫描器构造与生产环境同形状的纯 JSON 快照，因此无需 jsdom。**真实页面回归夹具**由 `scripts/build_live_fixture.py` 从 curl 保存的原始 HTML 生成（`tests/live/nature-s41557-026-02249-9.json`），保留 196 个 meta、150 个链接与 110 条参考文献锚文本污染，可在 Node 端离线复现线上问题。**作者清洗夹具**由 `scripts/build_author_fixture.js` 从 2026-12-07 抓取的 Springer Nature 页面生成（`tests/live/springer-nature-s41586-026-11141-y.json`），同时保留修复后规则命中的 12 条 `data-test="author-name"` 锚文本与旧规则命中的 13 段整段 `li` 脏文本（含 ORCID、`na1`、单位上标），分别验证规则层与通用清洗层。`tests/browser-smoke.js` 用该夹具的 meta 加 Nature 参考文献 DOM 结构重建页面，内联内容脚本后调用本机 Chrome `--headless --dump-dom`，验证 `querySelectorAll` / `closest` / 参考文献剔除 / `cloneNode` 等真实 DOM 行为，并额外验证 **CSL 校验与渲染、内置 Nature / ACS 格式**在真实浏览器内可用；无需 Playwright 或联网。**扩展安装后的端到端人工烟测仍需执行**（清单见 `STORE_REVIEW.md` 第 6 节）。

覆盖要点：Nature / Science / Cell / ACS / Springer(DC) / Wiley(JSON-LD @graph) / Elsevier(正文 DOI 兜底) / 通用站点 / 站点规则覆盖 / microdata / 参考文献 DOI 防误判 / 空页面负例 / **13 种内置引文格式** / **11 个官方 CSL 样式夹具（10 独立 + 1 依赖）** / **CSL 引擎 XML 安全与格式分发** / Crossref 只补缺失字段 / `%2F` 编码 / 查询参数粘连 / 脏值隔离 / DOI 纠偏 / 规则存储合并与升级迁移 / **`storage.local` CSL 样式增删改与备份恢复** / **Springer Nature 作者 ORCID / `na1` / 单位上标清洗（新规则锚文本 + 旧规则整段 li 双路径）** / **版本检测：版本比较 / Release 解析 / 下载链接白名单 / 三种模式缓存策略 / `storage.local` 缓存与忽略版本**。

### 8.1 v1.0.1 线上缺陷修复（Nature Portfolio）

用户反馈 `https://www.nature.com/articles/s41557-026-02249-9` 无法提取 DOI。抓取真实 HTML 核对后发现页面元数据齐全（`citation_doi`、`doi`、`prism.doi`、`dc.identifier`、全套 `citation_*` / `prism.*`），**不是页面缺数据、不是规则没覆盖 nature.com、也不是反爬**，而是插件自身的解析缺陷：

| # | 缺陷 | 修复 |
|---|---|---|
| 1 | 内置 nature 规则把 `a[href*='doi.org']` 排在 meta 之前；该页 110 条 doi.org 链接全部位于 `<section data-title="References">`，锚文本是 `"Article"` | 所有内置规则的 DOI 选择器统一前置 `meta[name='citation_doi']` 等 4 个声明式 meta |
| 2 | `Model.merge` 是「首个非空值获胜」，`site-rule`（最高优先级）把 `"Article"` 写入 `doi`，挡住 `citation_doi`；末端 `cleanDoi` 再把脏值清成空串 | 合并前逐层做字段级校验，无效 DOI 直接丢弃、不占位；`fromSiteRule` 只校验首个候选 |
| 3 | 站点规则可能在候选列表里挑到「格式合法但属于参考文献」的 DOI（如 `10.1002/14356007.o09_o04`） | 站点规则 DOI 与声明式 meta 冲突时，以 `highwire` / `jsonld` / `dublin-core` 等权威层为准 |
| 4 | `valueOf` 对 `<a>` 取锚文本而非 href | `doi` / `url` 字段优先取 href；参考文献区元素在站点选择器、锚点、正文文本三处统一排除 |
| 5 | `cleanDoi` 不解码 `%2F`；DOI 正则把 `%26subjmeta%3D...` 查询参数一起吞掉 | 先解码百分号编码再匹配，正则排除 `?` `&` `#` |
| 6 | `fromDoiText` 把全部锚点/正文平铺成一个字符串，首个 DOI 可能是参考文献 | 改为「声明式 meta → 非参考文献链接 → 正文 → URL」四级，并用 URL 文章 ID 做候选排序 |
| 7 | 测试夹具的 `domValues` 为空，未覆盖站点规则命中脏值这一真实场景 | 加入真实页面快照夹具与 22 项针对性断言 |

修复后该页结果：DOI `10.1038/s41557-026-02249-9`，*Nature Chemistry*, 2026, **18**(10): 1694–1707，置信度 1.00。旧版用户需在 `chrome://extensions` 刷新扩展后重开页面。

### 8.2 v1.0.2 规则合并缺陷修复

**旧行为**：`loadConfig()` 只有在存储中一条 `rule.*` 都没有时才补内置规则，而选项页的「停用 / 编辑 / 新增 / 删除」每次只写单个 `rule.<id>` key。实测：初始 9 条 → 停用 nature 后只剩 1 条 → `pickRule('www.nature.com')` 返回 `null`，其余站点的规则层集体失效；`seedIfEmpty()` 定义了却从未被调用。连带影响是，凡是动过规则的用户，改内置规则发新版也拿不到更新（旧默认值固化在 `storage.sync` 里）。

**新语义**（`src/shared/storage.js`）：

| 情形 | 结果 |
|---|---|
| 存储为空 | 每次 `loadConfig()` 补齐全部 9 条内置规则 |
| 选项页编辑 / 停用 / 新增规则 | 写入 `rule.<id>` 并打 `userEdited:true`，按 id 覆盖同 id 内置规则，其余内置规则照常存在 |
| 删除内置规则 | 写墓碑 `deleted.<id>`，避免下次被默认值补回；重新添加同名规则时自动清除墓碑 |
| 存储中内容与当前默认一致的旧规则 | 取当前默认值，升级扩展自动带上新版内置规则 |
| 存储中内容与当前默认不同的旧规则（可能是用户手工改过） | 原样保留并标记为「内置·已改」，**绝不静默丢弃**；点「恢复默认」可取回新版内置规则 |
| 恢复默认 | 清空所有 `rule.*` / `deleted.*`，回落到纯默认值（不再写回，避免再次固化） |
| 导入配置 | 「替换全部规则」语义；与当前默认完全一致的内置规则不落盘，导入集中缺少的内置 id 写墓碑 |

设置页「来源」列显示 `内置` / `内置·已改` / `自定义`。回归用例新增 25 项，覆盖空存储、停用单条、新增自定义、删除与恢复内置、导入替换、「模拟升级内置规则后仍生效」、旧规则迁移不丢配置，以及 `chrome.storage.sync` 的 Promise API 分支。

### 8.3 v1.1.0 引文格式扩展与 CSL 导入

**新增内容**：内置格式由 5 种扩到 **13 种**（化学 3 / 生命科学·综合 4 / 医学 1），下拉改为 5 个 `<optgroup>` 分组；新增 `65-csl.js` CSL 1.0.x 子集渲染器与设置页「引文样式（导入 CSL）」面板（多文件导入 / 校验 / 预览 / 设为默认 / 删除 / 清空 / 配额显示）；`90-bridge.js` 提取时同时加载配置与本机样式，使弹窗、快捷键、右键三条复制路径一致。

**三个关键设计决策**：

| 决策 | 理由 |
| --- | --- |
| 自研 CSL 子集引擎，不打包 `citeproc-js` | 官方 npm 包 `CPAL-1.0 OR AGPL-1.0` 双许可、解压约 976KB，强著佐权合规风险 + 每个白名单页面都注入约 1MB；自研实现零依赖、零 DOM 依赖、可 Node 离线回归 |
| 样式存 `storage.local` 而非 `storage.sync` | `.csl` 单文件可达数十 KB，远超 `sync` 的 8KB/项、约 100KB 总量配额；`storage` 权限已覆盖两个存储区，**v1.1.0 未新增权限** |
| 格式 id 用 `csl:<styleId>` + `resolve()` 回落 | 内置格式与导入样式共用一条渲染链路；样式被删除时自动回落 GB/T 7714 并给出警告，保证「复制」永远产出有效引文 |

**用官方样式仓库真实文件试跑时修正的 CSL 语义问题**（全部有回归断言）：

1. `choose` 的 `match` 默认值错设为 `any`，规范默认值应为 `all`；
2. `group` 未按 CSL 规范做**隐式变量抑制**，导致变量缺失时仍输出前后缀；
3. `choose` 分支未继承最近祖先 `delimiter`，字段粘连；
4. `number` 变量被错误映射为「期号」，使 APA / AMA 走进 `<if variable="number">` 分支、输出 `10` 或 `no. 10` 并丢失完整页码 → 改为 `number: ''`、`page-first` 取首页码；
5. `cs:names` 内 `label` 未继承父级变量名，`author` 术语误渲染出多余的 `, p.`；
6. `second-field-align="flush"` 样式出现 `1.Smith` / `[1]Smith` 粘连 → 首字段为序号时补空格；
7. 内置 Nature / ACS / Vancouver 输出 `Chen, W..`、`Nat. Chem..` 重复句点 → 新增 `endSentence()`；`cleanJournalAbbrev()` 保留 `Nat. Chem.` 末尾的缩写句点；
8. `storage.importConfig()` 检查 `DC.Csl` 时，测试脚本的 require 列表未加载新引擎导致 `CSL 引擎未加载` → 三个测试入口统一补上 `65-csl.js`。

**夹具说明**：`tests/csl/` 保留 11 个官方样式（10 个独立 + 1 个依赖 `icmje-dependent.csl` 用于验证「依赖样式被拒绝并提示父样式」）。直接猜测 URL 下载的 `vancouver.csl`、`new-england-journal-of-medicine.csl` 等均返回 404，改通过 GitHub tree API 定位真实路径，用 `elsevier-vancouver.csl` / `american-medical-association.csl` 作为医学独立样式夹具。RSC 官方样式本身按规范省略文章标题，ACS 使用 Title Case，相关断言据此按规范放宽。

### 8.4 作者字段清洗（v1.1.1，2026-12-07，Springer Nature）

用户反馈 `https://link.springer.com/article/10.1038/s41586-026-11141-y` 的作者被提取成 `Naixin Qian1 na1 ,`、`Xin Gao ORCID: orcid.org/0000-0002-0911-36561 ,` 这类脏串。抓取真实页面核对后确认：**页面 `citation_author` meta 是干净的**（`Qian, Naixin` 等 12 条），问题出在站点规则读取了整段 `<li>` 的 `textContent`，把 ORCID 链接、单位上标与 `na1`（共同第一作者脚注）一起当成姓名；而合并策略「首个非空值获胜」让脏值挡住了干净的 meta。

| 层 | 修改 | 效果 |
|---|---|---|
| 站点规则（`50-site-rules.js`） | nature / springer 的 `authors` 选择器由 `ul.c-article-author-list li` 改为 `a[data-test='author-name']` 优先，`meta[name='citation_author']` 兜底 | 直接命中纯姓名锚文本，不再读到 ORCID / 脚注 |
| 通用清洗（`20-normalize.js`） | 新增 `cleanAuthorName()`：删 ORCID 标记与 URL、`naN` 脚注、单位上标编号、尾随 `, & …`、省略号占位；保留连字符姓名与中文姓名 | 任何站点规则读到整段文本时也能兜底，无需逐站改规则 |

两条路径都有真实页面回归断言：新规则命中 12 位作者、旧规则整段 `li` 文本同样还原为 12 位作者，且所有姓名不含 `ORCID` / `naN` / 数字 / `&`。测试数由 213 增至 **227**。此修复作为补丁版本 **v1.1.1** 发布，未新增任何权限；v1.2.0 加入版本检测后总数增至 **252**，加入中英文界面后增至 **279**，加入五种配色后增至 **294**，改名与安装包规则后增至 **300**，代码审查修复（菜单国际化 / 离屏并发锁 / 清单兜底）后增至 **305**。

---

## 9. 关键假设与限制（务必阅读）

1. **内置 CSS 选择器仍标 `verified:false`（Nature 的声明式 meta 除外）**：2026-11-27 已对 Nature Chemistry 一例的真实 HTML 逐标签核对，并据此修复 DOI 链路（见 8.1）；其余出版社的选择器仍是依据常见结构归纳的启发式，未逐站实时校验。出版社改版后请在设置页调整；声明式 meta / JSON-LD / DOI 正则始终兜底。
2. **Highwire `citation_*` 字段名**：依据 Google Scholar 收录指南在业界实现中的一致记录（如 Drupal `metatag_google_scholar`、2025 Redalyc 技术报告对指南的引用）+ 本项目夹具。本次尝试获取 Google 官方页面返回 404，未取得一手文档；建议发布前按目标站点实际 HTML 复核字段集合。
3. **DOI 正则** `10.\d{4,9}/…` 是面向期刊论文的保守启发式，不是 ISO 26324 全量语法（DOI 前缀恒以 `10.` 开头、前缀与后缀以 `/` 分隔，见 DOI Foundation《DOI URI Scheme》doi:10.1000/292）。含尖括号的极少数历史 DOI 需靠 meta 标签或站点规则兜底。
4. **Crossref 补全默认关闭**：开启后仅向 `api.crossref.org` 发送 DOI 字符串，不发送页面正文或浏览记录；需在设置页由用户手势授予可选主机权限。
5. **快捷键/右键的剪贴板写入**依赖离屏文档 `document.execCommand('copy')` 与 `clipboardWrite` 权限；Chrome 157+ 可简化为 service worker 直写。
6. 不破解付费墙、不绕过登录、不下载全文 PDF（商店审核红线）。
7. **用户显式编辑过的内置规则不会随扩展升级自动更新**：设置页显示为「内置·已改」；如需取回新版内置选择器，点「恢复默认」（会清除全部自定义规则与修改，操作前请先导出备份）。
8. **导入的 CSL 样式不跨设备同步**：存放在 `chrome.storage.local`，换设备或重装需先导出配置（`citation-snap/2` schema 含 `cslStyles`）再导入；单文件 ≤ 512KB、总量 ≤ 2MB、最多 40 个样式。依赖样式（dependent style）会被拒绝，需改导入其独立父样式。
9. **CSL 引擎是子集实现，不等于 citeproc-js**：不渲染文内引用、不做排序 / 消歧 / ibid、不支持 `cs:name-part` 与页码范围压缩、富文本标记被忽略、`citation-number` 固定为 1。设置页「已知差异」列会逐条提示；正式投稿请以期刊官方指南或文献管理工具复核（详见 6.3）。
10. **新版本检测只能下载 zip，不能自动升级**：解压加载的扩展不受 Chrome 自动更新管理；检测到新版后需手动下载、覆盖扩展目录并在 `chrome://extensions` 点「刷新」。GitHub API 未认证请求有限速，自动模式以 6 小时缓存节流，且只在用户确认后提供下载链接。关闭检测后不产生任何请求。

---

## 10. 官方依据

- Chrome for Developers, *Manifest file format* — <https://developer.chrome.com/docs/extensions/reference/manifest>
- Chrome for Developers, *Content scripts / isolated worlds* — <https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts>
- Chrome for Developers, *chrome.scripting* — <https://developer.chrome.com/docs/extensions/reference/api/scripting>
- Chrome for Developers, *chrome.storage*（sync ≈100KB，8KB/项）— <https://developer.chrome.com/docs/extensions/reference/api/storage>
- Chrome for Developers, *Permissions list / warnings* — <https://developer.chrome.com/docs/extensions/reference/permissions-list>
- Chrome for Developers, *Migrate to service workers*（Chrome 157+ 剪贴板、offscreen CLIPBOARD）— <https://developer.chrome.com/docs/extensions/develop/migrate/to-service-workers>
- Chrome Web Store, *Developer Program Policies / Use of Permissions* — <https://developer.chrome.com/docs/webstore/program-policies/policies.md.txt>
- Chrome for Developers, *Extension update lifecycle* — <https://developer.chrome.com/docs/extensions/develop/concepts/extensions-update-lifecycle>
- GitHub REST API, *Get the latest release* — <https://docs.github.com/en/rest/releases/releases#get-the-latest-release>
- DOI Foundation, *DOI URI Scheme* — <https://doi.org/10.1000/292>
- Citation Style Language, *CSL 1.0.2 Specification* — <https://docs.citationstyles.org/en/stable/specification.html>
- Citation Style Language, *Official CSL style repository*（CC BY-SA）— <https://github.com/citation-style-language/styles>

---

## 11. 仓库与第三方许可

- **项目中文名**：**DOI引文速取**（扩展名、文档与仓库描述统一使用）。GitHub 仓库名只允许 ASCII，因此仓库网址为 <https://github.com/hkmambo/DOI-Citation-Snap>；旧地址 `hkmambo/doi-citation-copier` 由 GitHub 自动重定向。
- **源码仓库**：<https://github.com/hkmambo/DOI-Citation-Snap>，包含 v1.3.2 完整源码、测试、文档、图标及根目录的 `DOI-Citation-Snap_v1.3.2.zip` 分发包。克隆后可直接执行第 8 节的五套验证用例。
- **项目许可**：**MIT**（见仓库根目录 `LICENSE`，Copyright (c) 2026 hkmambo）。MIT 授予源码与文档的复用、修改与再分发权利；`tests/csl/*.csl` 等第三方夹具按下列 CC BY-SA 条款单独处理，不在 MIT 授权范围内。
- **第三方 CSL 样式夹具**：`tests/csl/*.csl` 共 11 个文件来自官方仓库 <https://github.com/citation-style-language/styles>，按 **CC BY-SA** 许可提供，**仅用于本地回归测试**，不参与扩展运行时、不随 Chrome Web Store 分发包发布；版权归各自作者与 CSL 项目所有。
- **图标**：`assets/icon{16,32,48,128}.png` 由 `scripts/make_icons.py`（纯标准库）生成并随仓库提供。
- **分发包**：根目录 `DOI-Citation-Snap_v1.3.2.zip` 解压后即为可「加载已解压的扩展程序」的完整目录。
