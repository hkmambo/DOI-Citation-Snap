# 开发交接说明

> 交接方：UI 设计全栈专家团 → 接手方：扩展开发专家
> 交接日期：2026-12-11　｜　项目：DOI引文速取 · Citation Snap　｜　当前版本：**1.4.0（本地预览，未发布）**
> 适用对象：接手继续开发的工程师。本文面向"能跑起来、看懂结构、知道下一步做什么"，细节以 `README.md`、`RELEASE.md`、`STORE_REVIEW.md` 为准。

---

## 0. 先读这一条：发布硬约束

- **GitHub 上已发布的版本一律不得改动**：v1.3.0、v1.3.1、v1.3.2 的 tag、Release 正文、附件、历史提交全部保持原样；不删除、不编辑、不覆盖、不移动 tag。
- 任何修复或新功能，只能新建**更高版本号**并发新 Release，让旧版本继续保留。回滚也不能"原地更新"，只能发更高版本或在本地回退。
- 当前 1.4.0 只存在于本地工作区：源码与 Edge 加载目录已升版本号，**未 git commit、未 push、未打包发布**。线上仍是 1.3.2。
- 发布流程、版本号落点、回滚手册、踩坑记录见 `RELEASE.md`；对外发布属于需人工确认的动作，本文档不代为执行。

---

## 1. 本次交付了什么（包内清单）

| 目录 / 文件 | 内容 | 状态 |
| --- | --- | --- |
| `manifest.json` | MV3 清单，版本 1.4.0 | 已改 |
| `src/popup/popup.html/.css/.js` | **本轮重制的弹窗**：B 方案定稿界面 + 双平台适配 | 核心交付 |
| `src/options/options.html/.css/.js` | 设置页；标题与副标题品牌名已统一 | 已改 |
| `src/shared/i18n.js` | 中英文语言包（成对词条）+ 品牌名 + tooltip/aria 支持 | 核心交付 |
| `src/shared/ui.css` | 共享设计令牌（OKLCH、五套浅色主题、字号/间距阶梯） | 沿用 |
| `src/content/*`、`src/shared/*`、`src/background/*`、`src/offscreen/*` | 解析管线、格式引擎、CSL、存储、版本检测、后台 | 沿用（含审查修复） |
| `design-preview/` | 视觉方案 A/B/C、英文版 B、对比页 `index.html`、`tokens.css` | **UI 设计基准稿** |
| `tests/` | 五套验证脚本 + CSL 夹具 + 真实页面快照 | 已扩充断言 |
| `scripts/` | 图标生成、真实页面夹具构建 | 沿用 |
| `README.md` / `RELEASE.md` / `STORE_REVIEW.md` | 功能说明 / 发布回滚 / 商店审核方案 | 沿用 |
| `HANDOVER.md` | 本文件 | 新增 |

**未纳入交付包**：`.git/`、旧发布目录 `DOI-Citation-Snap_v1.3.0/`、历史发布包 `DOI-Citation-Snap_v1.3.2.zip`（如需旧包请从 GitHub Release 下载，勿用本地副本反向上传）。

---

## 2. 五分钟上手

```bash
# 在项目根目录执行；本机 Node 需先确认在 PATH
node tests/run-tests.js          # 预期 305/305
node tests/check-project.js      # 预期 138/138（静态自检，含弹窗宽度防自锁、后台命名空间等断言）
node tests/background-runtime.js # 预期 9/9（vm 模拟 MV3 后台，验证菜单 i18n / 离屏并发锁 / 清单兜底）
node tests/browser-smoke.js      # 预期 12/12（无本机 Chrome 时自动 SKIP）
node tests/repro-nature.js       # 真实 Nature 页面逐层诊断，预期 DOI 10.1038/s41557-026-02249-9、置信度 1.00
```

运行扩展：`chrome://extensions`（Edge 为 `edge://extensions`）→ 开发者模式 → 加载已解压的扩展程序 → 指向项目根目录。升级时点扩展卡片"刷新"，并重新打开论文页（已注入的旧内容脚本不会自动替换）。图标可用 `python scripts/make_icons.py` 重新生成（纯标准库）。

> 测试数字以实际运行输出为准。若某套失败，先看错误行号对应的文件，不要直接改断言"让它通过"。

---

## 3. 本次 UI 交付详单

### 3.1 弹窗 B 方案（定稿）

经过多轮截图与几何测量收敛的最终形态，真实代码与设计稿一致：

- **两卡结构**：`元数据` / `引文` 两张主卡 + 按需出现的 `版本更新` 卡；每张卡左上角有模块名，卡片名加大加粗。
- **置信度小灯**：`#light` 按 `c.value` 数值分四档变色（阈值 0.85 / 0.60 / 0.30，严格对齐 `src/content/10-model.js` 的 `score()`，左闭右开）。默认只显示灯形；点击展开 `#confPanel` 显示数值、档位、规则与命中层；hover 显示置信度文字提示；`aria-expanded` / `aria-controls` / `aria-live` 齐备，Escape 收起。`!doi && !title` 优先按最低档处理。注意只比较数值，`c.label` 仅用于显示。
- **8 个元数据行**：DOI / 标题 / 作者 / 期刊为只读可拖拽 `textarea`（`autosize()` 按 `scrollHeight` 撑高，`data-user-resized` 跳过回弹，`.is-dragging` 保证矮框拖拽不中断），四项各带一个复制按钮；年代+卷、期+页码压缩成两行、**不带复制按钮**（桌面与手机统一）。复制按钮 `align-self:center`，垂直居中于所在行的上下分割线之间（Quetta 等多行文本手机上不再顶到上分割线）。8 个字段统一 14px、不加粗。
- **单字标签等宽**：合并行用固定标签列，中文 34px / 英文 50px（`html[lang="en"] .rows`），保证"卷""期"与"年代""页码"占位一致、值列对齐。
- **引文卡**：原生 `<select>` 下拉选格式（避免长列表铺陈）；`#preview` 为可拖拽引文槽；复制按钮 `#btnCopyCitation` 放在卡头、与模块名同行（原底部大按钮已删除）。
- **解释性语句全部移除**：无副标题、无引导句、无"内置格式 · 通用"提示；仅 CSL 子集差异与真实字段告警才显示一行提示。
- **tooltip**：复制按钮、小灯、设置按钮、页脚图标均有浅色 tooltip，向左弹出（卡头控件贴右缘，右弹会超出视口）；页脚两图标间距仅 2px，提示挂在 `.ft-actions` 上用 `:has(#help:hover)` / `:has(#feedback:hover)` 切换文案。依赖 Chromium 105+，MV3 环境满足。
- **品牌名**：中英文界面统一为 `Citation Snap引文速取`（单一词条 `extName`，不另设别名，避免漂移）。
- **安全**：页面数据一律走 `textContent` / `value` / `setAttribute`，禁止用 `innerHTML` 拼页面数据；图标用 SVG `<symbol>` 雪碧 + `<use href="#i-*">`，改状态只换 `href`。

### 3.2 设计稿（`design-preview/`）

| 文件 | 用途 |
| --- | --- |
| `index.html` | 三方案并排对比页；桌面 480px 折叠高度兜底 889px、展开 999px |
| `b.html` | 定稿方案 B（中文默认，`?lang=en` 切英文、`?theme=` 切主题、`?panel=open` 展开小灯） |
| `b-en.html` | 定稿方案 B 英文默认（`?lang=zh` 切回中文），格式标签已英文化 |
| `a.html` / `c.html` | 早期候选方案 A / C，仅作设计过程留档 |
| `tokens.css` | 从 `src/shared/ui.css` 复制的令牌副本，供静态稿独立预览 |

改动真实 UI 时，请以 `b.html` / `b-en.html` 为视觉基准做回归比对。

### 3.3 双平台适配机制（**重要：不要按平台或 UA 分支**）

这是本次最容易被误解、也最容易被改错的部分：

- **一个界面，浏览器决定容器**：`manifest.json` 只有一个 `action.default_popup`。浏览器外壳（桌面浮层 / 移动面板 / 标签页）自行决定如何展示并给定视口；扩展页面**不判断平台、不判断 UA、不加载两套 UI**。
- **桌面宽度自锁陷阱**：桌面 Chrome/Edge 按 `body.scrollWidth` 反推 popup 宽度，首帧视口约 190px。任何 `@media (max-width: …)` 或 `vw` 让 `html/body` 跟随视口，都会把弹窗永久锁死在 190px（表现为文字逐字竖排）。因此 `popup.css` 在 `html, body` 上同时写死 `width/min-width/max-width: 480px`，`popup.js` 的 `lockPopupWidth()` 再用行内样式兜底；**禁止用视口宽度媒体查询改 `html/body`、禁止用 `vw`**。`check-project.js` 有防回归断言。
- **触屏交还视口**：仅 `@media (pointer: coarse) and (hover: none)` 把宽度交还浏览器外壳；`lockPopupWidth()` 另有 coarse + 小屏兜底，防止某些移动外壳把 `screen.width` 报成物理像素时仍锁 480px。
- **窄屏 `is-phone` 类**：`syncPhoneClass()` 在"纯触屏 + 无悬停 + 视口 ≤ 469px"时给 `<html>` 加 `is-phone`，CSS 用 `html.is-phone …` 保持合并行两行两列（标签列收窄到 34px、列间距 5px）、标签压到 12px、前四项按钮放大到 44px 热区、长引文内部滚动。用类覆盖而非 `max-width` 媒体查询，是为了不触发桌面自锁。
- **为何是 469**：独立 CDP 实测，431–440px 触屏英文版页码 `8231–8245` 会折两行（`pagesH=45`），466px 起自然恢复单行；阈值取 469 覆盖整个残留带，470px 及以上与桌面 480px 不受影响。
- **能力检测而非系统判断**：移动外壳对 `chrome.tabs.query`、`chrome.scripting.executeScript`、`navigator.clipboard` 的支持可能不同，一律用 `typeof chrome.tabs.query === 'function'` 这类特性检测并留降级路径，不要写 `if (isAndroid)` 之类的分支。
- **热区**：合并行已无复制按钮，原先 `html.is-phone .row--pair .copy` 的 `-3px` 负边距规则相应删除；前四项按钮在触屏下为 44px 热区且垂直居中。
- 已验证口径：桌面 480px 折叠 889 / 展开 999 逐像素不变；320/360/390/414px 中英文触屏无横向溢出、无热区相交、按钮 ≥44px。

### 3.4 DOM ID 契约（改结构时不可破坏）

`popup.js` 依赖下列 ID 与 `data-*` 钩子，重命名会静默失效：`app / msg / card / light / confPanel / rows / evidence / fmt / fmtHint / preview / updatePanel / updateVersion / updateCurrent / updateAsk / updateStep1 / updateStep2 / updateNotes / linkDownload / linkRelease / btnUpdateYes / btnUpdateNo / btnUpdateCancel / btnOptions / btnCopyCitation / btnCheckUpdate / linkDoi / host / ver / toast`，以及字段行上的 `data-copy` + `data-key="doi|title|authors|journal|year|volume|issue|pages"`。i18n 静态注入走 `data-i18n` / `data-i18n-placeholder` / `data-i18n-title` / `data-i18n-aria`，新增文案必须中英成对（测试会断言两侧键集合一致）。

---

## 4. 架构地图与数据流

- **核心写法**：IIFE + `globalThis.DoiCopier` 命名空间，按 `manifest.json` 顺序注入内容脚本，也能被 Node `require` 直接测试。无打包步骤、无第三方依赖、无远程代码、无 `eval`。CSL 引擎零 DOM 依赖，内容脚本 / 弹窗 / 设置页 / Node 四条路径共用。
- **解析管线**（首个非空值获胜）：`site-rule → highwire → jsonld → dublin-core → microdata → opengraph → doi-text → url`。参考文献区 DOI 被显式排除，`doi`/`url` 字段取 `<a href>` 而非锚文本。置信度权重见 `README.md` 第 4 节。
- **注入策略**：12 个期刊域由 `content_scripts` 在 `document_idle` 声明式注入；白名单外站点走 `activeTab` + `scripting.executeScript` 在用户手势时按需注入，因此不需要 `<all_urls>`。内容脚本运行在 `ISOLATED` world，只读 DOM、不改页面。
- **三条复制路径一致**：弹窗、快捷键（`Alt+Shift+D/C`）、右键菜单都经 `DC.Formats.render()` 生成文本，CSL 与内置格式共用分发与回落逻辑。
- **存储**：偏好与站点规则在 `storage.sync`；导入的 CSL 样式（大文件）与版本检测缓存、忽略列表在 `storage.local`。CSL 不跨设备同步，迁移走"导出/导入配置"（`citation-snap/2` schema）。
- **后台**：`service-worker.js` 事件驱动，负责命令、右键、徽章、可选 Crossref、离屏剪贴板、GitHub 版本检测。**注意**：`importScripts(...)` 之后必须有 `var DC = globalThis.DoiCopier;`，否则"立即检查/忽略此版本"会报 `DC is not defined`（v1.3.2 的线上问题，本地已修）。并发离屏创建用 `offscreenCreating` Promise 锁。`CONTENT_FILES` 已加 `Array.isArray` 兜底。
- 模块逐项职责见 `README.md` 第 2 节；权限理由与隐私政策见 `STORE_REVIEW.md` 第 2、3 节。

---

## 5. 关于"后端代码开发"：现状与建议

### 5.1 现状澄清

**当前项目没有服务器后端**——它是纯前端 MV3 扩展，全部逻辑在浏览器内完成：页面解析在内容脚本，格式与 CSL 渲染在共享 JS，持久化在 `chrome.storage`，联网只有两个可选只读 GET（GitHub 版本检测、用户主动开启的 Crossref）。所以"后端开发"需要先确认指向哪一种：

### 5.2 若"后端"指扩展的核心逻辑（解析 / 格式 / 存储 / 后台）

这部分已经完整且经过大量回归，可继续扩展的点：

- 新增站点：在 `50-site-rules.js` 加规则，并在 `README.md` 白名单、`manifest.json` 的 `host_permissions` / `content_scripts.matches` 同步；新选择器标 `verified:false`，用真实页面核对后再改 `true`。
- 新增引文格式：在 `60-formats.js` 注册并补测试；短刊名走 `journalAbbr` 回落。
- 增强 CSL：在 `65-csl.js` 补子集节点与映射，注意保留安全限额（XML ≤512KB、节点 ≤20000、深度 ≤64、宏递归 ≤24、输出 ≤20000 字符）与"无 eval / fetch / innerHTML"约束。
- 解析层增强：新增 reader 或 parser 时保持纯函数、可被 Node 单测，避免引入 DOM 依赖。

### 5.3 若"后端"指真正的服务端（建议先确认需求再做）

按投入产出与隐私影响排序，可选方向：

1. **集中式 CSL 样式库**：让用户不必手工导入。样式是"数据"不是代码，可远程获取后走现有 `validateStyle()` + 安全限额；需新增主机权限、缓存与失败降级，并在隐私政策披露。
2. **元数据补全代理**：服务端聚合 Crossref / PubMed / OpenAlex，规避浏览器 CORS 与限流，并让用户的 DOI 不直接暴露给第三方。当前 Crossref 是默认关闭的可选直连，代理化要重写权限与隐私说明。
3. **账号与云同步**：把 CSL 样式和站点规则跨设备同步（当前 CSL 只存本机）。需要 OAuth、数据库、服务端存储加密，属于产品形态变更。
4. **智能解析服务**：把 8 层解析搬到服务端并用模型提升覆盖率。**这条会破坏现有"不上传页面正文"的隐私承诺**，是重大决策，必须重写隐私政策并重新评估商店审核，不建议在未明确需求前启动。

### 5.4 不能碰的红线

- 扩展页 CSP 为 `script-src 'self'`：**不得远程托管/下载可执行代码**，不得 `eval` / `new Function` / 内联脚本 / 内联事件处理器。远程内容只能作为数据严格校验后使用。
- 最小权限：不要轻易申请 `<all_urls>`；`clipboardRead`、`tabs`、`history`、`cookies`、`downloads` 目前都未申请，新增前先论证必要性。
- 任何联网功能必须可关闭、有缓存节流、有明确隐私披露；不收集浏览历史、不破解付费墙、不下载全文。

---

## 6. 待办、已知问题与遗留决策

| 事项 | 状态 / 建议 |
| --- | --- |
| 触屏窄屏阈值 | 已收尾为 469（见 3.3）。阈值逻辑未变；合并行改为两行两列、去按钮后，320/360px 实测值列 92/112px，`8231–8245` 仍单行。改动文件：`popup.html`、`popup.css`、`design-preview/b.html`、`b-en.html`。 |
| **品牌名不一致** | `manifest.json` 的 `name` 仍是 `DOI引文速取 · Citation Snap`、`short_name` 为 `CitationSnap`；而弹窗、设置页 title / 副标题已统一为 `Citation Snap引文速取`。**需你决定**是否把 manifest 展示名也统一（会改变扩展管理页与商店列表显示名）。 |
| 设置页页眉主标题 | 仍是"设置与站点规则"，未改成双语大字标；仅 title 与副标题改了名。是否要改，待定。 |
| 真机验证 | 双平台适配结论来自无头 Chrome / CDP 模拟，**未在 Quetta、Edge Android 真机验证**。建议加载后实测容器形态与视口；如真机表现与模拟不符，用能力检测兜底，不要加平台分支。 |
| 展开高度口径 | 折叠 889px、点开小灯展开 999px（设计稿对比页兜底值与此一致）。过程中出现过 973px，是另一面板数据状态，不是定稿值。 |
| 版本状态 | 1.4.0 未提交、未打包、未发布；本地 zip 与 Edge 加载目录仍是 1.3.x 旧包。 |
| CSL 引擎边界 | 子集实现，不等于 citeproc-js；不支持文内引用、排序、消歧、页码范围压缩等。若要完整支持，需评估 `citeproc-js` 的 CPAL/AGPL 双许可合规风险。 |

---

## 7. 给接手专家的建议

1. **先跑起来再动手**：加载扩展，用 `tests/fixtures.js` 的夹具页或 `README.md` 第 8 节的真实回归页走一遍，确认现状再改代码。交付包未含真实站点截图，请自行复现。
2. **保留视觉基准**：`design-preview/b.html` / `b-en.html` 是定稿稿，每次改弹窗都用它做并排比对；改动前先看 3.1 的设计决策，很多"看起来多余"的写法（固定标签列、垂直居中、hint 文案抑制）都是实测换来的，别顺手简化。
3. **先明确"后端"范围再开工**：按 5.1–5.3 选择方向。若涉及上传页面正文或引入账号体系，先重写隐私政策并重新评估商店审核，不要先实现后补说明。
4. **保持零依赖与可测性**：核心 JS 继续用 IIFE + 命名空间，能被 Node 直接 `require`；非必要不引入构建步骤和第三方包，这既是测试基础，也是商店审核"无远程代码"的有利证据。
5. **每次改动跑两套验证**：`run-tests.js` + `check-project.js` 是必跑项；涉及后台改动要额外跑 `background-runtime.js`（模拟真实 MV3 上下文，纯 `require` 共享模块抓不到 `DC is not defined` 这类问题）。
6. **发布走流程**：先统一版本号落点 → 重打包 → 跑全部验证 → 显式 `git add`（**不要 `git add -A`**，仓库里有 untracked 解压目录）→ commit + tag → push → 新建 Release 上传附件 → 发布后核验 SHA256。完整步骤与回滚见 `RELEASE.md`。
7. **设计稿纳入版本管理**：`design-preview/` 目前是未跟踪目录，建议随源码一起纳入，作为 UI 回归的视觉基准长期保留。

---

## 8. 交接检查清单

- [ ] 已加载扩展，五套验证命令全部通过，数字与预期一致
- [ ] 已阅读 3.1 UI 交付详单与 3.3 双平台机制，理解"不按平台分支"
- [ ] 已确认 manifest 展示名是否统一（6 节遗留决策）
- [ ] 已明确"后端开发"的具体范围（5.1–5.3）
- [ ] 已阅读 `RELEASE.md` 第 0 节发布硬约束
- [ ] 真机（Quetta / Edge Android）验证已排期
- [ ] 任何后续发布都是新版本号，旧 tag / Release / 附件保持原样
