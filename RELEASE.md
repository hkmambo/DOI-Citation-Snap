# DOI引文速取 · Citation Snap — 发布与回滚手册

> 适用范围：Manifest V3 扩展 `hkmambo/DOI-Citation-Snap`，当前线上版本 **v1.3.2**。
> 创建日期：2026-12-08。本文是本地文档，未推送 GitHub。

## 0. 结论与硬约束

| 项目 | 结论 |
| --- | --- |
| 当前线上版本 | v1.3.2（`/releases/latest` 返回 v1.3.2） |
| 本次修复 | 后台 `service-worker.js` 缺少 `DC` 别名，导致设置页「立即检查」报 `DC is not defined` |
| 回滚原则 | **不改动任何已发布的 tag / Release / 附件**（v1.3.0、v1.3.1、v1.3.2 一律保持原样）；需要撤销时只新建更高版本 |
| 数据影响 | 用户偏好、CSL 样式、站点规则、忽略版本缓存分别存于 `storage.sync` / `storage.local`，版本切换不清除 |
| 安装方式 | 以「加载已解压的扩展程序」安装，**不会自动更新**；每次换版本都要手动覆盖目录并点「重新加载」 |

## 1. 线上发布坐标

| 项 | 值（口径：GitHub API + 直链实际下载） |
| --- | --- |
| 仓库 | <https://github.com/hkmambo/DOI-Citation-Snap> |
| v1.3.2 提交 | `747bc5f`；随后补 zip 副本的 `37756f6`（tag 未移动） |
| v1.3.2 tag | `v1.3.2` → `34c69ff6c2b24e2da77824b6e74121ec022d9f98` |
| v1.3.2 Release | id `472028040`，<https://github.com/hkmambo/DOI-Citation-Snap/releases/tag/v1.3.2> |
| v1.3.2 附件 | `DOI-Citation-Snap_v1.3.2.zip`，273938 字节，54 个文件，zip 根目录 `DOI-Citation-Snap/` |
| v1.3.2 SHA256 | `b0a094510ec1b9030ac7fdd371f79524d02ef4b2b429048b097fe06a73ad7194` |
| 下载直链 | <https://github.com/hkmambo/DOI-Citation-Snap/releases/download/v1.3.2/DOI-Citation-Snap_v1.3.2.zip> |
| 本机 Edge 加载目录 | `C:\Users\QHL\WorkBuddy\2026-11-27-10-47-21\doi-citation-copier\DOI-Citation-Snap_v1.3.0\DOI-Citation-Snap`（目录名刻意保留旧值，改动会使 Edge 加载路径失效） |

历史版本附件校验值（回滚时用来核对下载完整性）：

| 版本 | 附件 | 字节 | SHA256 | Release id | 已知问题 |
| --- | --- | --- | --- | --- | --- |
| v1.3.1 | `DOI-Citation-Snap_v1.3.1.zip` | 273235 | `fe05f2203e2cf4951dd28fab21f5cfb679f9d98f80fc030c2c5651f0dffc04f0` | `472009503` | **「立即检查 / 忽略此版本」报 `DC is not defined`** |
| v1.3.0 | `DOI-Citation-Snap_v1.3.0.zip` | 270252 | `6c4d3a8bd025b7e23ab1ec1c8159fe7d098e9d3df3155515319a6aa9dc9b83d9` | `471911848` | 桌面弹窗首帧被压窄；设置页徽标硬编码 v1.2.0 |

发布前后快照比对（证明旧版未改动）：v1.3.1 `updated_at 2026-12-07T08:41:45Z` / 正文 573 字 / asset `844656177`；v1.3.0 `updated_at 2026-12-07T06:53:44Z` / 正文 1247 字 / asset `844294168`。tag `eda72b3`（v1.3.0）、`1c6388e`（v1.3.1）均未移动。

## 2. v1.3.2 实际改了什么

| 文件 | 改动 |
| --- | --- |
| `src/background/service-worker.js` | `importScripts(...)` 之后新增 `var DC = globalThis.DoiCopier;`。必须在之后，否则共享模块尚未挂载到命名空间。三条消息 `DC_CHECK_UPDATE` / `DC_IGNORE_VERSION` / `DC_CLEAR_IGNORED` 因此全部恢复 |
| `tests/check-project.js` | 新增 4 条断言：别名位于 `importScripts` 之后、所有 `DC.*` 引用行号在别名之后、storage/update-check 挂载命名空间；版本断言改 1.3.2。静态自检 124 → 128 项 |
| `manifest.json` / `src/content/00-namespace.js` / `src/options/options.html` | 版本统一 1.3.2（徽标静态兜底值随 manifest 同步，运行时仍由 `chrome.runtime.getManifest().version` 覆盖） |
| `README.md` / `STORE_REVIEW.md` | 版本、包名、测试计数与升级说明同步；注释中保留的 `v1.3.1` 是历史说明，不是漏改 |
| `DOI-Citation-Snap_v1.3.2.zip` | 由 v1.3.1 包改名并逐条目覆盖重建 |

代码层面**只有**后台别名这一处修复，没有碰解析规则、引文格式、存储结构和 UI。

## 2.1 待发布的审查修复（本机已改，未提交 / 未发布）

外部代码审查提出 4 条，核实后 3 条属实并修复，第 4 条按建议做了低风险改进：

| # | 审查意见 | 核实结论 | 处理 |
| --- | --- | --- | --- |
| 1 | 右键菜单标题硬编码中文 | 属实：`onInstalled` 里直接写死中文，且语言切换后不更新 | 新增 `MENU_ITEMS` + `DC.I18n.translate()`，语言包补 `menuCopyDoi` / `menuCopyCitation`；`storage.onChanged` 里语言变化即重建菜单 |
| 2 | `ensureOffscreen()` 并发竞态 | 属实：两次并发都能通过 `getContexts` 检查 | 模块级 `offscreenCreating` Promise 锁，并发共享同一次创建，结束即释放 |
| 3 | `CONTENT_FILES` 缺少空值兜底 | 属实：后台与弹窗都是 `[0].js.slice()`，清单为空时抛 TypeError | 两处改为 `Array.isArray(first.js)` 判定，空则返回 `[]`，注入前给出可读错误 |
| 4 | `backgroundCheck()` fire-and-forget 可能被 SW 回收截断 | 属实但属权衡 | 改为返回 Promise；复制流程结束后 `withTimeout(bgCheck, 5000)` 给最多 5 秒收尾窗口，不阻塞用户 |

涉及文件：`src/background/service-worker.js`、`src/popup/popup.js`、`src/shared/i18n.js`、`tests/check-project.js`、`tests/run-tests.js`、新增 `tests/background-runtime.js`。

验证：`run-tests` 305/305、`check-project` 138/138、`background-runtime` 9/9、`browser-smoke` 12/12、`repro-nature` 通过。

**状态**：本地源码与 Edge 加载目录已升到 **1.4.0**（预览中），未提交、未推送、未打包；线上仍是 1.3.2，其附件为修复前内容。确认无其他问题后，按第 3 节流程打包 `DOI-Citation-Snap_v1.4.0.zip` 并新发 Release。

## 3. 发布流程（下次照此执行）

1. **统一版本号**：`manifest.json`、`src/content/00-namespace.js`、`src/options/options.html` 徽标、`tests/check-project.js` 版本断言、`README.md`、`STORE_REVIEW.md`。用 `grep -rn "旧版本号"` 复核，只保留历史说明性引用。
2. **重打包**：`git mv DOI-Citation-Snap_v<旧>.zip DOI-Citation-Snap_v<新>.zip`，再用 Python `zipfile` 按原条目列表逐项覆盖为源码当前内容。检查：文件数 54、`zip` 根目录 `DOI-Citation-Snap/`、无 `DOI-Citation-Snap/DOI-Citation-Snap/` 嵌套副本。
3. **同步 Edge 加载目录**：把新内容覆盖到 `DOI-Citation-Snap_v1.3.0/DOI-Citation-Snap`，**目录名不要改**。
4. **跑验证**：`tests/run-tests.js`（300）、`tests/check-project.js`（128）、`tests/browser-smoke.js`（12）、`tests/repro-nature.js`；源码目录与加载目录各跑一遍核心两套。涉及后台的改动，另外用 Node + `vm` 模拟 MV3 后台（stub `chrome` / `fetch` / `importScripts`）实发消息，不能只 `require` 共享模块。
5. **提交与推送**：显式 `git add <文件列表>`，**不要用 `git add -A`**（仓库里有 untracked 解压目录）。commit → `git tag -a vX.Y.Z` → `git -c http.version=HTTP/1.1 push origin main` 与 tag。
6. **发布 Release**：用本机 git credential helper 取 token，走 GitHub REST API 新建 Release、上传 zip、`make_latest=true`。Release 正文含反引号时用 Python `json.dumps` 提交，别用 shell 拼字符串。
7. **发布后核验**：`/releases/latest`、附件直链 GET 200 + SHA256 与本地包一致、真实 API 数据跑 `parseRelease()` / `safeDownloadUrl()` / `isNewer()`、旧 Release 快照前后比对。

## 4. 回滚手册

### 场景 A：本机 Edge 回退（最快，只影响这台机器）

1. 从历史 Release 下载目标版本 zip，用下表校验 SHA256（PowerShell：`Get-FileHash -Algorithm SHA256 <文件>`）。

   | 想回到 | 后果 |
   | --- | --- |
   | v1.3.1 | 撤销本次修复，但**会带回 `DC is not defined`**，「立即检查」不可用 |
   | v1.3.0 | 同时带回弹窗过窄与徽标 v1.2.0 两个问题；版本检测仍可提示更新 |

2. 完全退出 Edge，解压覆盖 `C:\Users\QHL\WorkBuddy\2026-11-27-10-47-21\doi-citation-copier\DOI-Citation-Snap_v1.3.0\DOI-Citation-Snap`。
3. 打开 `edge://extensions` → 该扩展点「重新加载」→ 点开设置确认右上角版本号。
4. 偏好数据不会丢，无需备份 `storage.sync` / `storage.local`。

### 场景 B：线上发现 v1.3.2 有重大问题

按硬约束，**不删除 / 不编辑 v1.3.2 的 Release、tag、附件**。做法：

1. 新建 v1.3.3：若只是撤销本次修复，就把 `service-worker.js` 的别名改动和对应断言回滚到 v1.3.1 状态；若问题来自代码本身，则在 v1.3.2 基础上修。
2. 版本号改 1.3.3，重打包 `DOI-Citation-Snap_v1.3.3.zip`，重复第 3 节全部验证。
3. 新建 v1.3.3 Release 并设为 latest。v1.3.0 / v1.3.1 / v1.3.2 全部保持原样。
4. 客户端升级链路：v1.3.0 / v1.3.1 / v1.3.2 都能检测到 v1.3.3 并显示下载按钮。**但 v1.3.1 用户点「立即检查」仍会报错**，只能自行到 Release 页手动下载——这是 v1.3.1 的已知限制，v1.3.2 短暂存在后会被 v1.3.3 接替。

### 场景 C：Git 层撤销提交

用新提交撤销，**不要 `reset --hard`、不要 force push、不要移动任何已发布 tag**：

```bash
# 撤销 zip 副本提交与代码提交，各自生成一个反向提交
git revert 37756f6
git revert 747bc5f
git -c http.version=HTTP/1.1 push origin main
```

注意：Release 绑定的是 tag 名，`revert` 不会改变已发布 tag 指向的树；已上传附件也不受影响。因此 Git 层 revert 只影响 `main`，不能替代场景 B 的新版本发布。

## 5. 本次踩过的坑（下次务必避开）

| 坑 | 现象 | 规避 |
| --- | --- | --- |
| `git mv` 后覆盖文件未 `git add` | zip 内容已是 273938，但 commit `747bc5f` 里仍是旧 273235 副本 | 改名 + 覆盖内容后，必须再次 `git add <zip>`；下次提交前用 `git show HEAD:<zip> \| wc -c` 核对字节数 |
| 只在 Node 里 `require` 共享模块 | 纯逻辑测试全绿，但后台真实运行报 `DC is not defined` | 后台改动必须模拟 MV3 上下文执行 `service-worker.js` 本体 |
| 弹窗首帧视口宽度媒体查询 | `@media (max-width:26rem)` 在 190px 首帧把 `html/body` 锁死为 190px | `html/body` 固定 480px，仅触屏回退 100%，并保留 JS 行内兜底 |
| 设置页徽标硬编码 | 升到 v1.3.0 仍显示 v1.2.0 | 运行时读 manifest，静态值只作兜底并由自检断言约束 |
| 误收 untracked 解压目录 | `git add -A` 会把 `DOI-Citation-Snap_v1.3.0/` 整个塞进提交 | 始终显式列文件；工作区当前只剩这一项 untracked，保持原样 |
| HTTP/2 push 502 | `git push` 偶发 502 | `git -c http.version=HTTP/1.1 push origin main` |
| Release 正文反引号被 shell 吞掉 | 用 shell 拼 JSON 时正文变形 | Python `json.dumps(ensure_ascii=False)` 走 API |

## 6. 快速判断脚本

```bash
# 线上最新版本与更新检测链路（在仓库根目录执行）
node -e 'const U=require("./src/shared/update-check.js");(async()=>{const j=await(await fetch("https://api.github.com/repos/hkmambo/DOI-Citation-Snap/releases/latest")).json();const p=U.parseRelease(j);console.log(j.tag_name,p.zip.name,U.safeDownloadUrl(p.zip.url));console.log("1.3.1 需更新:",U.isNewer(p,"1.3.1"),"| 1.3.2 需更新:",U.isNewer(p,"1.3.2"));})()'

# 本地包完整性
powershell Get-FileHash -Algorithm SHA256 DOI-Citation-Snap_v1.3.2.zip
```
