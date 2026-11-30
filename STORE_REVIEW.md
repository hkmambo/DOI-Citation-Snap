# Chrome Web Store 审核自检与上架方案

> **结论**：按官方「Use of Permissions」最小权限原则，本扩展权限集合可自洽、无远程代码、无浏览历史收集，`clipboardWrite` 与 12 条白名单主机权限是唯一会产生安装警告的项，均可逐条给出功能必要性说明。**以下为提交方案，实际打包、上传与发布属于对外动作，须人工确认后执行。**

依据：Chrome Web Store Developer Program Policies（Use of Permissions / Protecting User Privacy / Disclosure Requirements / Deceptive Installation Tactics），https://developer.chrome.com/docs/webstore/program-policies/policies.md.txt

---

## 1. 单一用途（Single purpose 字段文案）

> 在学术期刊论文页面上，读取页面公开的引文元数据（DOI、题名、作者、刊名、年份、卷期页码），并允许用户一键复制 DOI 或规范化引文文本；内置 13 种学术期刊引文格式，用户可导入本机 CSL 样式文件以扩展更多格式，也可自行配置站点解析规则以适配更多期刊网站。扩展不收集、不上传、不共享浏览历史或页面正文。

要点：功能描述与 UI 完全一致；不存在「顺带」功能；无广告、无埋点、无遥测、无外链跳转诱导安装。

---

## 2. 权限逐项理由（提交时填写 Permission Justification）

| 权限 / 声明 | 安装警告（官方） | 必要性说明 | 更小替代为何不可行 |
|---|---|---|---|
| `storage` | 无 | 保存用户偏好与站点规则，并通过 `chrome.storage.sync` 跨设备同步；用户导入的 CSL 样式文件保存在本机 `chrome.storage.local`（单文件可达数十 KB，超过 `sync` 的 8KB/项配额） | `localStorage` 在 service worker 不可用，且内容脚本会与宿主页面共享存储 |
| `activeTab` | 无 | 用户点击图标 / 快捷键 / 右键后，临时获得当前标签页访问权，用于白名单外站点按需注入 | 换成 `<all_urls>` 会显著扩大权限，违反最小权限 |
| `scripting` | 无 | `chrome.scripting.executeScript` 注入提取器所必需 | 静态 `content_scripts` 无法覆盖未列入白名单的期刊站 |
| `clipboardWrite` | **「修改您复制和粘贴的数据」** | 复制 DOI / 引文是本扩展的唯一产出；弹窗与离屏文档写入剪贴板所必需 | `clipboardRead` 才能粘贴，本扩展明确不申请；无写入权限时快捷键路径无法写剪贴板 |
| `contextMenus` | 无 | 提供「右键 → 复制本页论文 DOI / 引文」 | 无替代 API |
| `offscreen` | 无 | service worker 无 DOM，快捷键/右键触发时通过离屏文档执行 `document.execCommand('copy')` | Chrome 157+ 可在 SW 直接写，但需兼容 `minimum_chrome_version=116`；未来版本可移除 |
| `host_permissions`（12 条白名单） | **「读取和更改您在所列网站上的数据」** | 在 Nature / Science / Cell / ACS / Springer / BMC / Wiley / ScienceDirect / Elsevier / RSC / PNAS 上声明式注入并显示 DOI 徽章 | 已按出版社域收敛，未使用 `<all_urls>`；其余站点交由 `activeTab` 按需访问 |
| `optional_host_permissions: https://api.crossref.org/*` | 按需（默认不请求） | 用户主动开启「Crossref 补全」后才请求，仅发送 DOI | 默认关闭、运行时请求，符合「不为未来功能预留权限」 |

红线自检：未申请 `clipboardRead`、`tabs`、`history`、`cookies`、`webRequest`、`declarativeNetRequest`、`debugger`；未申请 `<all_urls>`。**v1.1.0 未新增任何权限**：`storage` 权限同时覆盖 `sync` 与 `local` 两个存储区，CSL 导入不需要新的主机权限或网络权限（样式由用户从本机文件选择器导入，扩展不联网下载样式）。

---

## 3. 隐私政策草案（需在开发者后台「隐私政策」字段提供可访问链接）

**DOI 引文速取 · Citation Snap 隐私政策**

1. **数据收集**：扩展不收集、不存储、不上传任何浏览历史、页面正文、Cookie、身份信息或位置信息。运行时仅在当前标签页内读取页面**已公开**的引文元数据（`<meta>` 标签、JSON-LD 结构化数据、可见文本中的 DOI），结果仅用于当场展示与复制到本机剪贴板。
2. **本地存储**：分两类，均只保存在用户本机、不发送给开发者或任何第三方服务器。① 引文格式偏好与自定义站点规则保存在 `chrome.storage.sync`，若用户启用 Chrome 同步，这些数据会同步到其本人登录的 Chrome 浏览器；② 用户通过文件选择器导入的 CSL 样式文件（XML 文本）保存在 `chrome.storage.local`，**不跨设备同步**，需要迁移时由用户主动导出为 JSON 备份再导入。扩展不会自动下载、请求或上传任何 CSL 样式。
3. **导入内容的处理**：CSL 文件仅作为**数据**被本地解析，不执行其中的任何代码；引擎不含 `eval`、`new Function`、`fetch`、`importScripts` 或 HTML 拼接，也不读取本机其他文件。导入前会校验 XML 结构、样式版本与文件大小，依赖样式和超限文件会被拒绝。
4. **可选联网（默认关闭）**：用户在设置页主动开启「Crossref 补全」并同意可选主机权限后，扩展才会向 `https://api.crossref.org/works/{DOI}` 发起请求，**请求中只包含 DOI 字符串**，不含页面正文、URL、身份或浏览记录。返回结果仅用于补齐缺失的引文字段。用户可随时关闭该开关并在扩展权限页撤销授权。CSL 样式导入不产生任何网络请求。
5. **第三方共享**：不与广告平台、数据中介、分析服务或任何第三方共享数据；无广告、无行为分析、无崩溃遥测。
6. **数据保留与删除**：本地设置一直保留到用户卸载扩展或在设置页主动删除；卸载后浏览器自动清除扩展存储。用户可通过「导出 / 导入 / 恢复内置默认」管理站点规则，通过「引文样式」面板的「删除 / 清空」管理已导入的 CSL 样式；导出的 JSON 备份（`citation-snap/2`）包含 CSL 样式，由用户自行保存。
7. **合规声明**：本扩展对用户数据的使用遵守 Chrome Web Store User Data Policy，包括 Limited Use 要求。

> 注意：官方政策要求「若产品处理任何用户数据，须发布准确且最新的隐私政策并在开发者后台提供链接」。本扩展最小化处理，但 `storage.sync` 中的用户自定义规则与 `storage.local` 中导入的 CSL 样式仍属于用户数据，因此仍需提供上述政策页面链接。

---

## 4. 商店文案

**简短描述（≤132 字符，与 `manifest.json` description 一致）**

> 一键提取期刊论文 DOI 与引文元数据，复制规范化引文；内置 13 种格式含 Nature/Science/Cell/ACS/Angewandte，支持导入 CSL 样式与站点规则。

**功能说明（商店详情）**

- 论文页识别 DOI、题名、作者、刊名、年份、卷 / 期 / 页码；逐字段标注来源与置信度。
- 内置 **13 种引文格式**：GB/T 7714-2015、APA 7、RIS、BibTeX、紧凑单行，以及 Nature / Science / Cell / PNAS、ACS / Angewandte Chemie / RSC、Vancouver（ICMJE）等期刊格式，一键复制 DOI 或引文。
- 支持**导入 CSL 样式文件**（`.csl`）扩展任意期刊格式；设置页可多文件导入、预览、设为默认、删除或清空。导入的样式仅保存在本机，不跨设备同步。
- 8 层通用解析：站点规则 → Highwire `citation_*` → schema.org JSON-LD → Dublin Core → microdata → Open Graph → DOI 正则兜底 → URL；参考文献区 DOI 不会被误判为本文 DOI。
- 设置页可新增 / 编辑 / 启停 / 导入导出站点规则，跨设备同步；内置规则随版本自动更新，手工修改过的规则不会被覆盖。
- 快捷键 `Alt+Shift+D / Alt+Shift+C` 与右键菜单，无需打开弹窗即可复制当前所选格式。
- 默认不联网、不收集数据；Crossref 补全为可选且需用户主动授权。CSL 导入不产生网络请求、不执行导入内容中的代码。
- 不破解付费墙、不绕过登录、不下载全文。

**类别**：生产力工具 / 学术研究辅助。**语言**：简体中文。

---

## 5. 审核自检清单

| # | 检查项 | 状态 | 证据 |
|---|---|---|---|
| 1 | 仅申请实现已发布功能所需的最窄权限 | ✅ | 第 2 节逐项理由；`tests/check-project.js` 权限断言 |
| 2 | 未为「未来可能用到」的功能预留权限 | ✅ | Crossref 走 `optional_host_permissions`，默认不请求 |
| 3 | 无远程托管代码 / 无运行时下载 JS 或配置 | ✅ | 全部脚本本地打包；站点规则为用户录入的 JSON 数据，CSL 样式为用户从本机导入的 XML 数据，均不联网获取；CSP `script-src 'self'` |
| 4 | 无代码混淆 / 无 eval / 无内联脚本 | ✅ | `tests/check-project.js` 检查 3 个扩展页 HTML、21 个 JS 语法编译通过，并静态断言 CSL 引擎不含 `eval` / `new Function` / `fetch` / `importScripts`、不拼 HTML |
| 5 | 不收集浏览历史，不绕过付费墙或登录 | ✅ | 只读公开元数据；无网络拦截权限；无下载行为 |
| 6 | 单一用途描述与 UI / 功能一致 | ✅ | 第 1 节文案；无诱导安装、无捆绑 |
| 7 | 数据处理透明，隐私政策与 Limited Use 声明齐备 | ⚠️ 待人工 | 第 3 节为草案（已含 `storage.local` CSL 样式披露），需在自有域名发布为可访问页面并填入后台 |
| 8 | 提交前功能与崩溃测试 | ⚠️ 待人工 | Node 用例 **213/213**（含规则存储合并、13 种格式、11 个官方 CSL 样式）、静态自检 **41/41**、Chrome headless DOM 烟测 **12/12**、真实 Nature 页面逐层诊断已过；安装后的端到端烟测见第 6 节 |
| 9 | 权限警告文案在商店页明确解释 | ⚠️ 待人工 | 使用第 2 节表格填写 Permission Justification 字段 |
| 10 | 图标、截图、分类、联系信息准确 | ⚠️ 待人工 | 图标已生成；截图/联系方式需发布者补充 |
| 11 | v1.1.0 未因 CSL 功能扩大权限或引入远程代码 | ✅ | 权限数组与 v1.0.2 完全一致；CSL 引擎零第三方依赖；`tests/check-project.js` 的「CSL 导入链路」10 项检查全通过 |

---

## 6. 浏览器烟测清单（人工执行；DOM 行为已有 Chrome headless 自动烟测覆盖，此处验证安装后的端到端链路）

| # | 步骤 | 期望 |
|---|---|---|
| 1 | `chrome://extensions` 加载已解压目录 | 无清单错误、无缺失资源报错，图标正常显示 |
| 2 | 打开 `tests/fixtures.js` 中任一夹具保存为本地 HTML 打开，点击扩展图标 | 弹窗显示字段；或按预期显示「读取失败」提示（白名单外需用户手势） |
| 3 | 打开 `https://www.nature.com/articles/s41557-026-02249-9`（v1.0.1 解析回归页），再各开一页 ACS / ScienceDirect | Nature 页应识别 `10.1038/s41557-026-02249-9`、*Nature Chemistry* 2026, 18(10): 1694–1707、置信度 1.00；工具栏显示 `DOI` 徽章；来源行显示声明式层 |
| 4 | 分别点击「复制 DOI」「复制规范化引文」 | 系统剪贴板内容正确；toast 提示成功 |
| 5 | 切换 13 种内置引文格式（下拉按 5 个分组显示），并用 `Alt+Shift+C` 复制其中一种期刊格式 | 预览框即时更新，无脚本错误；剪贴板内容与预览一致（弹窗 / 快捷键 / 右键三条路径同格式） |
| 6 | `Alt+Shift+D` / `Alt+Shift+C`、右键菜单 | 剪贴板写入成功，工具栏短暂显示 `✓` |
| 7 | 设置页新增一条规则 / 修改内置规则 / 停用单条 / 删除内置规则 / 导入导出 / 恢复默认 | 保存后重新打开弹窗生效；**停用或新增单条后，其余 8 条内置规则仍在列表中**（v1.0.2 回归点）；删除的内置规则可用「恢复默认」找回；非法 JSON 或未知字段被拒绝并提示 |
| 8 | 开启 Crossref 补全 | 弹出可选主机权限请求；拒绝后开关回退；同意后仅补齐缺失字段 |
| 9 | 打开 DevTools Console（页面与扩展页） | 无 CSP 违规、无未处理 `runtime.lastError`、无异常 |
| 10 | 在无关网站（如空白页）点击图标 | 显示「未识别」而非报错、不误抓参考文献 DOI |
| 11 | 设置页「引文样式」导入 1 个独立 CSL（如官方 `nature.csl`）与 1 个依赖 CSL（如 `icmje.csl`），一次多选 | 独立样式校验通过并出现在表格与弹窗下拉「导入的 CSL」分组；依赖样式被拒绝并提示导入其独立父样式；预览框渲染出一条真实条目；「已知差异」列有内容 |
| 12 | 把导入样式「设为默认」→ 回到论文页复制引文 → 删除该样式 → 再次复制 | 默认格式生效且预览/剪贴板一致；删除后自动回落 GB/T 7714 并显示警告文案，复制的仍是有效引文而非错误文本 |
| 13 | 导出配置 → 在另一浏览器配置文件导入；再导入一份旧版备份（无 `cslStyles` 字段） | 备份含 CSL 样式并可完整恢复；导入旧版备份不会清空本机已有样式；设置页 `sync` / `local` 占用量显示正确 |
| 14 | 尝试导入超大 / 结构损坏 / 非 CSL 的 XML 文件 | 被明确拒绝并给出原因，扩展不崩溃、不执行文件内容；DevTools 无 CSP 违规 |

---

## 7. 提交前必须由人工确认的事项

1. 将第 3 节隐私政策发布为公开可访问页面，并把链接填入开发者后台。
2. 按第 2 节逐条填写权限理由，特别是 `clipboardWrite` 与 12 条白名单主机权限。
3. 逐站核对内置 CSS 选择器（`verified:false`）：Nature Portfolio 的声明式 meta 已于 2026-11-27 用真实页面核对并修复，其余出版社仍是启发式选择器，改版后需复核；声明式 meta 层始终兜底。
4. 补齐商店截图、分类、联系邮箱，并确认 `manifest.json` 的 `version`（当前 **1.1.0**）与后台一致；商店详情与截图需体现 13 种格式与 CSL 导入，与第 1 节单一用途描述一致。
5. `tests/csl/` 下的 11 个官方 CSL 样式采用 **CC BY-SA** 许可，仅作为本地回归测试夹具，不参与扩展运行时。正式提交商店的压缩包建议排除 `tests/` 与 `scripts/`（保留 `manifest.json`、`src/`、`assets/` 及两份文档）；若决定随包内置任何 CSL 样式，须按其许可补充署名与相同方式共享声明。
6. 由发布者本人执行打包、上传与发布；本方案不代为执行任何对外发布动作。
