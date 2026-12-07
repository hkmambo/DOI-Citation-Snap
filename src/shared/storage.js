/* shared/storage.js —— chrome.storage.sync / .local 封装
 *
 * 官方配额：storage.sync 约 100KB 总量、约 8KB/项（QUOTA_BYTES_PER_ITEM）。
 * 因此每条站点规则单独存一个 key（rule.<id>），而不是整包塞进一个 key；
 * 偏好设置单独存 prefs。
 *
 * 导入的 .csl 文件单个可达数十 KB，远超 sync 的 8KB/项上限，
 * 因此统一放在 chrome.storage.local 的 csl.styles 一项（不跨设备同步，
 * 随「导出配置」一起备份）。CSL 只是数据文本，绝不作为脚本执行。
 *
 * v1.2.0 起，版本检测缓存与「忽略此版本」也放在 storage.local：
 *   更新检测结果随时效变化，且无需跨设备同步；每台设备独立检查即可。
 *
 * v1.0.2 规则合并语义（修复「保存一条规则导致其余内置规则全部消失」）：
 *   1. 内置规则（DC.SiteRules.DEFAULT_RULES）永远是基础，loadConfig() 每次都补齐；
 *   2. 用户在选项页显式编辑/停用/新增的规则带 userEdited:true，按 id 覆盖同 id 内置规则；
 *   3. 存储中「与当前默认一致」的内置规则取当前默认值，升级扩展即自动生效；
 *      内容不同的旧规则一律视为用户可能修改过而保留，绝不静默丢弃用户配置；
 *   4. 用户删除内置规则时写墓碑 deleted.<id>，否则下次 loadConfig 会把它补回来；
 *   5. 恢复默认 = 清空所有 rule.* / deleted.*，回落到纯默认值（不写回，避免再次固化）。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  var PREFIX = 'rule.';
  var TOMB = 'deleted.';
  var STYLE_KEY = 'csl.styles';
  var UPDATE_CACHE_KEY = 'update.cache';
  var UPDATE_IGNORED_KEY = 'update.ignored';
  var CROSSREF_ORIGIN = 'https://api.crossref.org/*';

  var STYLE_LIMITS = {
    maxFileBytes: 512 * 1024,
    maxTotalBytes: 2 * 1024 * 1024,
    maxCount: 40
  };

  var DEFAULT_PREFS = {
    format: 'gbt7714',
    authorNameOrder: 'auto',
    etAl: '等',
    autoBadge: true,
    crossref: false,
    updateCheck: 'auto',
    language: 'auto',
    theme: 'classic',
    layerOrder: (DC.LAYER_ORDER || []).slice()
  };

  var memory = {};
  var localMemory = {};
  var area = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) ? chrome.storage.sync : null;
  var localArea = (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) ? chrome.storage.local : null;

  function rawGet(keys) {
    if (area) return area.get(keys === null ? null : keys);
    var out = {};
    if (keys === null) return Promise.resolve(Object.assign({}, memory));
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) { if (k in memory) out[k] = memory[k]; });
    return Promise.resolve(out);
  }

  function rawSet(obj) {
    if (area) return area.set(obj);
    Object.assign(memory, obj);
    return Promise.resolve();
  }

  function rawRemove(keys) {
    if (area) return area.remove(keys);
    (Array.isArray(keys) ? keys : [keys]).forEach(function (k) { delete memory[k]; });
    return Promise.resolve();
  }

  function validLayerOrder(v) {
    if (!Array.isArray(v)) return null;
    var known = DC.LAYER_ORDER || [];
    var filtered = v.filter(function (x) { return known.indexOf(x) !== -1; });
    return filtered.length === known.length ? filtered : null;
  }

  /* 稳定序列化：对象键排序后比较，避免 JSON 键顺序不同导致误判「与默认规则相同」。
   * 只比较影响解析的业务字段，忽略 label / notes / verified / builtin 等展示字段。 */
  function stable(v) {
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    if (v && typeof v === 'object') {
      return '{' + Object.keys(v).sort().map(function (k) {
        return JSON.stringify(k) + ':' + stable(v[k]);
      }).join(',') + '}';
    }
    return JSON.stringify(v);
  }

  function businessKey(rule) {
    return stable({
      host: String(rule.host || '').toLowerCase().trim(),
      priority: typeof rule.priority === 'number' ? rule.priority : 50,
      enabled: rule.enabled !== false,
      selectors: rule.selectors || {}
    });
  }

  function defaultById() {
    var map = {};
    (DC.SiteRules.DEFAULT_RULES || []).forEach(function (r) { map[r.id] = r; });
    return map;
  }

  function managedKeys(items) {
    return Object.keys(items || {}).filter(function (k) {
      return k.indexOf(PREFIX) === 0 || k.indexOf(TOMB) === 0;
    });
  }

  function loadConfig() {
    return rawGet(null).then(function (items) {
      items = items || {};
      var prefs = Object.assign({}, DEFAULT_PREFS, items.prefs || {});
      var lo = validLayerOrder(prefs.layerOrder);
      prefs.layerOrder = lo || (DC.LAYER_ORDER || []).slice();
      if (!DC.UpdateCheck || !DC.UpdateCheck.validMode(prefs.updateCheck)) {
        prefs.updateCheck = DEFAULT_PREFS.updateCheck;
      }
      if (!DC.I18n || !DC.I18n.validMode(prefs.language)) {
        prefs.language = DEFAULT_PREFS.language;
      }
      if (!DC.Theme || !DC.Theme.validTheme(prefs.theme)) {
        prefs.theme = DEFAULT_PREFS.theme;
      }

      var stored = {};
      var deleted = {};
      Object.keys(items).forEach(function (key) {
        if (key.indexOf(PREFIX) === 0) {
          var check = DC.SiteRules.validateRule(items[key]);
          if (check.ok) {
            var r = DC.SiteRules.sanitizeRule(items[key]);
            stored[r.id] = r;
          }
        } else if (key.indexOf(TOMB) === 0 && items[key]) {
          deleted[key.slice(TOMB.length)] = true;
        }
      });

      var defaults = defaultById();
      var rules = [];
      // 1) 内置规则为基础。旧版本写入的规则没有 userEdited 标记，
      //    既可能是用户手工改过的，也可能是旧默认值被固化——绝不能静默丢弃：
      //    内容已与当前默认一致 → 用当前默认（后续升级自动生效）；
      //    内容不同 → 一律视作用户版保留，并在返回值上标记为「已改」。
      Object.keys(defaults).forEach(function (id) {
        if (deleted[id]) return;
        var s = stored[id];
        if (!s) { rules.push(DC.SiteRules.clone(defaults[id])); return; }
        if (!s.userEdited && businessKey(s) === businessKey(defaults[id])) {
          rules.push(DC.SiteRules.clone(defaults[id]));
        } else {
          if (!s.userEdited) s.userEdited = true;
          rules.push(s);
        }
      });
      // 2) 自定义规则（id 不属于内置集合）
      Object.keys(stored).forEach(function (id) {
        if (!defaults[id] && !deleted[id]) rules.push(stored[id]);
      });
      rules.sort(function (a, b) { return (b.priority || 0) - (a.priority || 0); });
      return { prefs: prefs, rules: rules };
    });
  }

  function savePrefs(prefs) {
    var next = Object.assign({}, DEFAULT_PREFS, prefs || {});
    var lo = validLayerOrder(next.layerOrder);
    next.layerOrder = lo || (DC.LAYER_ORDER || []).slice();
    if (!DC.UpdateCheck || !DC.UpdateCheck.validMode(next.updateCheck)) {
      next.updateCheck = DEFAULT_PREFS.updateCheck;
    }
    if (!DC.Theme || !DC.Theme.validTheme(next.theme)) {
      next.theme = DEFAULT_PREFS.theme;
    }
    return rawSet({ prefs: next });
  }

  /* 选项页的每次写入（新增 / 编辑 / 启停）都是用户显式意图，打 userEdited 标记。 */
  function saveRule(rule) {
    var check = DC.SiteRules.validateRule(rule);
    if (!check.ok) return Promise.reject(new Error(check.errors.join('；')));
    var r = DC.SiteRules.sanitizeRule(rule);
    r.userEdited = true;
    var payload = {};
    payload[PREFIX + r.id] = r;
    // 重新添加同名规则时清除删除墓碑
    return rawRemove(TOMB + r.id).then(function () { return rawSet(payload); });
  }

  function deleteRule(id) {
    var payload = {};
    payload[TOMB + id] = true;
    return rawRemove(PREFIX + id).then(function () { return rawSet(payload); });
  }

  function resetRules() {
    return rawGet(null).then(function (items) {
      var keys = managedKeys(items);
      return keys.length ? rawRemove(keys) : Promise.resolve();
    });
  }

  function exportConfig() {
    return Promise.all([loadConfig(), readStyles()]).then(function (both) {
      return JSON.stringify({
        schema: 'citation-snap/2',
        exportedAt: new Date().toISOString(),
        prefs: both[0].prefs,
        rules: both[0].rules,
        cslStyles: both[1]
      }, null, 2);
    });
  }

  function importConfig(data) {
    var obj = typeof data === 'string' ? JSON.parse(data) : data;
    if (!obj || typeof obj !== 'object' || !Array.isArray(obj.rules)) {
      return Promise.reject(new Error('配置文件缺少 rules 数组'));
    }
    var errors = [];
    var clean = [];
    obj.rules.forEach(function (r, i) {
      var check = DC.SiteRules.validateRule(r);
      if (check.ok) clean.push(DC.SiteRules.sanitizeRule(r));
      else errors.push('第 ' + (i + 1) + ' 条：' + check.errors.join('；'));
    });
    if (errors.length) return Promise.reject(new Error(errors.join('\n')));

    // cslStyles 为可选字段：老版本备份没有它时保持本机已导入样式不变
    var stylePayload = null;
    if (obj.cslStyles !== undefined) {
      if (!Array.isArray(obj.cslStyles)) return Promise.reject(new Error('cslStyles 必须是数组'));
      if (!DC.Csl) return Promise.reject(new Error('CSL 引擎未加载，无法导入样式'));
      stylePayload = [];
      obj.cslStyles.forEach(function (s) {
        if (!s || typeof s.xml !== 'string' || stylePayload.length >= STYLE_LIMITS.maxCount) return;
        var check = DC.Csl.validateStyle(s.xml);
        if (!check.ok) return; // 跳过损坏或依赖样式，不影响规则导入
        stylePayload.push({
          id: DC.Csl.styleId(s.id || check.style.rawId || check.style.title),
          title: s.title || check.style.title,
          titleShort: s.titleShort || check.style.titleShort || '',
          xml: s.xml,
          source: s.source || '',
          addedAt: s.addedAt || new Date().toISOString(),
          warnings: check.style.warnings || [],
          version: check.style.version || ''
        });
      });
    }

    return rawGet(null).then(function (items) {
      var keys = managedKeys(items);
      return keys.length ? rawRemove(keys) : Promise.resolve();
    }).then(function () {
      var defaults = defaultById();
      var imported = {};
      var payload = {};
      clean.forEach(function (r) {
        imported[r.id] = true;
        var d = defaults[r.id];
        // 与当前内置默认完全一致且未被用户编辑的规则不落盘，避免把默认值固化成旧版本
        if (d && !r.userEdited && businessKey(r) === businessKey(d)) return;
        payload[PREFIX + r.id] = r;
      });
      // 导入是「替换全部规则」：导入集中缺少的内置规则写墓碑，避免被默认值补回
      Object.keys(defaults).forEach(function (id) {
        if (!imported[id]) payload[TOMB + id] = true;
      });
      if (obj.prefs) payload.prefs = Object.assign({}, DEFAULT_PREFS, obj.prefs);
      return rawSet(payload);
    }).then(function () {
      return stylePayload ? writeStyles(stylePayload).then(function () { return stylePayload.length; })
        : Promise.resolve(0);
    }).then(function (styleCount) {
      return { imported: clean.length, styles: styleCount };
    });
  }

  /* ---------------- 导入的 CSL 样式（chrome.storage.local） ---------------- */

  function readStyles() {
    if (localArea) {
      return localArea.get(STYLE_KEY).then(function (items) {
        return (items && Array.isArray(items[STYLE_KEY])) ? items[STYLE_KEY] : [];
      });
    }
    return Promise.resolve((localMemory[STYLE_KEY] || []).slice());
  }

  function writeStyles(list) {
    if (localArea) {
      var payload = {};
      payload[STYLE_KEY] = list;
      return localArea.set(payload);
    }
    localMemory[STYLE_KEY] = list.slice();
    return Promise.resolve();
  }

  function loadCslStyles() {
    return readStyles().then(function (list) {
      return list.filter(function (s) {
        return s && typeof s.id === 'string' && typeof s.xml === 'string';
      }).sort(function (a, b) {
        return String(a.title || a.id).localeCompare(String(b.title || b.id));
      });
    });
  }

  function saveCslStyle(xml, filename) {
    if (!DC.Csl) return Promise.reject(new Error('CSL 引擎未加载'));
    if (typeof xml !== 'string' || !xml.trim()) return Promise.reject(new Error('CSL 文件内容为空'));
    if (xml.length > STYLE_LIMITS.maxFileBytes) {
      return Promise.reject(new Error('CSL 文件超过 ' +
        Math.round(STYLE_LIMITS.maxFileBytes / 1024) + ' KB 上限'));
    }
    var check = DC.Csl.validateStyle(xml);
    if (!check.ok) return Promise.reject(new Error(check.errors.join('；')));
    var st = check.style;
    var entry = {
      id: DC.Csl.styleId(st.rawId || st.title),
      title: st.title,
      titleShort: st.titleShort || '',
      xml: xml,
      source: String(filename || ''),
      addedAt: new Date().toISOString(),
      warnings: st.warnings || [],
      version: st.version || ''
    };
    return readStyles().then(function (list) {
      var next = list.filter(function (s) { return s.id !== entry.id; });
      next.push(entry);
      if (next.length > STYLE_LIMITS.maxCount) {
        return Promise.reject(new Error('导入样式数量上限 ' + STYLE_LIMITS.maxCount + ' 个'));
      }
      var total = next.reduce(function (n, s) { return n + String(s.xml || '').length; }, 0);
      if (total > STYLE_LIMITS.maxTotalBytes) {
        return Promise.reject(new Error('导入样式总大小超过 ' +
          Math.round(STYLE_LIMITS.maxTotalBytes / 1024 / 1024) + ' MB 上限'));
      }
      return writeStyles(next).then(function () { return entry; });
    });
  }

  function deleteCslStyle(id) {
    return readStyles().then(function (list) {
      return writeStyles(list.filter(function (s) { return s.id !== id; }));
    });
  }

  function clearCslStyles() { return writeStyles([]); }

  /* ---------------- 版本更新检测缓存（chrome.storage.local） ---------------- */

  function readUpdateCache() {
    if (!localArea) {
      var m = localMemory[UPDATE_CACHE_KEY];
      return Promise.resolve(m && typeof m.checkedAt === 'number' ? m : null);
    }
    return localArea.get(UPDATE_CACHE_KEY).then(function (items) {
      var v = items && items[UPDATE_CACHE_KEY];
      return (v && typeof v === 'object' && typeof v.checkedAt === 'number') ? v : null;
    });
  }

  function writeUpdateCache(cache) {
    if (!localArea) {
      localMemory[UPDATE_CACHE_KEY] = cache;
      return Promise.resolve();
    }
    var payload = {};
    payload[UPDATE_CACHE_KEY] = cache;
    return localArea.set(payload);
  }

  function readIgnoredVersions() {
    if (!localArea) {
      var m = localMemory[UPDATE_IGNORED_KEY];
      return Promise.resolve(Array.isArray(m) ? m.filter(function (x) { return typeof x === 'string'; }) : []);
    }
    return localArea.get(UPDATE_IGNORED_KEY).then(function (items) {
      var v = items && items[UPDATE_IGNORED_KEY];
      return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : [];
    });
  }

  function writeIgnoredVersions(list) {
    var next = (Array.isArray(list) ? list : []).filter(function (x) { return typeof x === 'string'; });
    if (!localArea) {
      localMemory[UPDATE_IGNORED_KEY] = next;
      return Promise.resolve(next);
    }
    var payload = {};
    payload[UPDATE_IGNORED_KEY] = next;
    return localArea.set(payload).then(function () { return next; });
  }

  function addIgnoredVersion(version) {
    var v = String(version == null ? '' : version).trim();
    if (!v) return Promise.resolve([]);
    return readIgnoredVersions().then(function (list) {
      var next = list.filter(function (x) { return x !== v; });
      next.push(v);
      return writeIgnoredVersions(next);
    });
  }

  function clearIgnoredVersions() { return writeIgnoredVersions([]); }

  function getLocalBytesInUse() {
    if (localArea && localArea.getBytesInUse) return localArea.getBytesInUse(null);
    return Promise.resolve(JSON.stringify(localMemory).length);
  }

  function getBytesInUse() {
    if (area && area.getBytesInUse) return area.getBytesInUse(null);
    return Promise.resolve(JSON.stringify(memory).length);
  }

  function hasCrossrefPermission() {
    if (typeof chrome === 'undefined' || !chrome.permissions) return Promise.resolve(false);
    return chrome.permissions.contains({ origins: [CROSSREF_ORIGIN] });
  }

  function requestCrossrefPermission() {
    if (typeof chrome === 'undefined' || !chrome.permissions) return Promise.resolve(false);
    // 必须在用户手势（选项页开关点击）中调用
    return chrome.permissions.request({ origins: [CROSSREF_ORIGIN] });
  }

  var api = {
    PREFIX: PREFIX,
    TOMB: TOMB,
    STYLE_KEY: STYLE_KEY,
    STYLE_LIMITS: STYLE_LIMITS,
    UPDATE_CACHE_KEY: UPDATE_CACHE_KEY,
    UPDATE_IGNORED_KEY: UPDATE_IGNORED_KEY,
    CROSSREF_ORIGIN: CROSSREF_ORIGIN,
    DEFAULT_PREFS: DEFAULT_PREFS,
    loadConfig: loadConfig,
    savePrefs: savePrefs,
    saveRule: saveRule,
    deleteRule: deleteRule,
    resetRules: resetRules,
    exportConfig: exportConfig,
    importConfig: importConfig,
    loadCslStyles: loadCslStyles,
    saveCslStyle: saveCslStyle,
    deleteCslStyle: deleteCslStyle,
    clearCslStyles: clearCslStyles,
    readUpdateCache: readUpdateCache,
    writeUpdateCache: writeUpdateCache,
    readIgnoredVersions: readIgnoredVersions,
    writeIgnoredVersions: writeIgnoredVersions,
    addIgnoredVersion: addIgnoredVersion,
    clearIgnoredVersions: clearIgnoredVersions,
    getBytesInUse: getBytesInUse,
    getLocalBytesInUse: getLocalBytesInUse,
    hasCrossrefPermission: hasCrossrefPermission,
    requestCrossrefPermission: requestCrossrefPermission
  };
  DC.Storage = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
