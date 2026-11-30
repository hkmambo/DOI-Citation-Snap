/* 65-csl.js —— CSL 1.0.x 子集渲染器（纯函数、零第三方依赖、零 DOM 依赖）
 *
 * 目标：把用户导入的 .csl（XML）渲染成「一条可复制的参考文献条目」。
 * 与完整 CSL 处理器（citeproc-js）的区别见 collectWarnings()/README：
 *   - 只渲染 <bibliography><layout>，不渲染文内引用、不做排序/消歧/ibid；
 *   - 输出纯文本，斜体/粗体/上下标等富文本标记被忽略；
 *   - 一次只复制一条文献，因此 citation-number 固定为 1；
 *   - 依赖样式（rel="independent-parent"）没有排版指令，validateStyle() 直接拒绝。
 *
 * 之所以自研而非打包 citeproc-js：官方 npm 包为 CPAL-1.0 OR AGPL-1.0 双许可、
 * 解压约 976KB，放进扩展会带来强著佐权合规与「每个白名单页面都注入 ~1MB」的开销。
 * 本文件用自写的轻量 XML 词法器，浏览器与 Node 都能直接跑，便于离线回归测试。
 *
 * 规范依据：CSL 1.0.2 Specification https://docs.citationstyles.org/en/stable/specification.html
 * 样式来源：https://github.com/citation-style-language/styles （CC BY-SA）
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});

  var LIMITS = {
    xmlBytes: 512 * 1024,
    nodes: 20000,
    depth: 64,
    macroDepth: 24,
    output: 20000
  };

  /* ---------------- 1. 轻量 XML 词法器（只取元素 / 属性 / 文本，不执行任何内容） ---------------- */

  function decodeEntities(s) {
    return String(s == null ? '' : s).replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, function (all, e) {
      if (e === 'amp') return '&';
      if (e === 'lt') return '<';
      if (e === 'gt') return '>';
      if (e === 'quot') return '"';
      if (e === 'apos') return "'";
      if (e.charAt(0) === '#') {
        var code = e.charAt(1) === 'x' || e.charAt(1) === 'X'
          ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        if (isFinite(code) && code > 0 && code <= 0x10FFFF) {
          try { return String.fromCodePoint(code); } catch (err) { return all; }
        }
      }
      return all;
    });
  }

  function local(name) {
    var s = String(name || '');
    var i = s.indexOf(':');
    return (i === -1 ? s : s.slice(i + 1)).toLowerCase();
  }

  function parseAttrs(s) {
    var out = {};
    var re = /([A-Za-z_:][\w:.\-]*)\s*=\s*("([^"]*)"|'([^']*)')/g;
    var m;
    while ((m = re.exec(s)) !== null) {
      out[m[1]] = decodeEntities(m[3] !== undefined ? m[3] : (m[4] || ''));
    }
    return out;
  }

  function child(node, name) {
    if (!node) return null;
    for (var i = 0; i < node.children.length; i++) {
      if (local(node.children[i].name) === name) return node.children[i];
    }
    return null;
  }

  function children(node, name) {
    var out = [];
    if (!node) return out;
    for (var i = 0; i < node.children.length; i++) {
      if (local(node.children[i].name) === name) out.push(node.children[i]);
    }
    return out;
  }

  function collapse(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function textOf(node) { return node ? collapse(decodeEntities(node.text)) : ''; }

  function parseXml(xml) {
    if (typeof xml !== 'string' || !xml.trim()) throw new Error('CSL 内容为空');
    if (xml.length > LIMITS.xmlBytes) {
      throw new Error('CSL 文件过大（上限 ' + Math.round(LIMITS.xmlBytes / 1024) + ' KB）');
    }
    var rootNode = null, stack = [], count = 0, i = 0, len = xml.length;
    function appendText(s) {
      if (!s || !stack.length) return;
      stack[stack.length - 1].text += decodeEntities(s);
    }
    while (i < len) {
      var lt = xml.indexOf('<', i);
      if (lt === -1) { appendText(xml.slice(i)); break; }
      if (lt > i) appendText(xml.slice(i, lt));

      if (xml.substr(lt, 4) === '<!--') {
        var ce = xml.indexOf('-->', lt + 4);
        if (ce === -1) throw new Error('XML 注释未闭合');
        i = ce + 3; continue;
      }
      if (xml.substr(lt, 2) === '<?') {
        var pe = xml.indexOf('?>', lt + 2);
        i = pe === -1 ? len : pe + 2; continue;
      }
      if (xml.substr(lt, 9).toUpperCase() === '<![CDATA[') {
        var cde = xml.indexOf(']]>', lt + 9);
        if (cde === -1) throw new Error('CDATA 未闭合');
        appendText(xml.slice(lt + 9, cde));
        i = cde + 3; continue;
      }
      if (xml.substr(lt, 2) === '<!') {
        var de = xml.indexOf('>', lt + 2);
        i = de === -1 ? len : de + 1; continue;
      }

      // 找标签结束位置，跳过引号内的 '>'
      var j = lt + 1, quote = null, ch;
      while (j < len) {
        ch = xml.charAt(j);
        if (quote) { if (ch === quote) quote = null; }
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '>') break;
        j++;
      }
      if (j >= len) throw new Error('XML 标签未闭合');
      var body = xml.slice(lt + 1, j).replace(/\s+$/, '');
      i = j + 1;

      if (body.charAt(0) === '/') {
        var closing = body.slice(1).trim();
        var top = stack.pop();
        if (!top) throw new Error('多余的结束标签 </' + closing + '>');
        if (local(top.name) !== local(closing)) {
          throw new Error('XML 标签不匹配：<' + top.name + '> 与 </' + closing + '>');
        }
        continue;
      }
      var selfClose = /\/$/.test(body);
      if (selfClose) body = body.slice(0, -1).replace(/\s+$/, '');
      var sp = body.search(/\s/);
      var tagName = sp === -1 ? body : body.slice(0, sp);
      if (!tagName) throw new Error('XML 标签名为空');
      var node = {
        name: tagName,
        attrs: parseAttrs(sp === -1 ? '' : body.slice(sp)),
        children: [],
        text: ''
      };
      if (++count > LIMITS.nodes) throw new Error('CSL 节点数超过上限 ' + LIMITS.nodes);
      if (stack.length >= LIMITS.depth) throw new Error('CSL 嵌套层级超过上限');
      if (stack.length) stack[stack.length - 1].children.push(node);
      else {
        if (rootNode) throw new Error('CSL 存在多个根元素');
        rootNode = node;
      }
      if (!selfClose) stack.push(node);
    }
    if (stack.length) throw new Error('XML 存在未闭合标签：' + stack[stack.length - 1].name);
    if (!rootNode) throw new Error('CSL 缺少根元素');
    return rootNode;
  }

  /* ---------------- 2. 样式解析 / 校验 ---------------- */

  function styleId(raw) {
    var s = String(raw || '').trim();
    if (/^https?:\/\//i.test(s)) s = s.replace(/\/+$/, '').split('/').pop() || s;
    s = s.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
    return s || 'custom-style';
  }

  function parseLocaleTerms(rootNode) {
    var out = {};
    children(rootNode, 'locale').forEach(function (loc) {
      var terms = child(loc, 'terms');
      if (!terms) return;
      children(terms, 'term').forEach(function (t) {
        var name = (t.attrs.name || '').toLowerCase();
        if (!name) return;
        var form = t.attrs.form || 'long';
        var entry = out[name] || (out[name] = { long: '', short: '', symbol: '' });
        var txt = collapse(decodeEntities(t.text));
        if (form === 'short') entry.short = txt;
        else if (form === 'symbol') entry.symbol = txt;
        else entry.long = txt;
      });
    });
    return out;
  }

  function parseStyle(xml) {
    var rootNode = parseXml(xml);
    if (local(rootNode.name) !== 'style') {
      throw new Error('根元素应为 <style>，实际为 <' + rootNode.name + '>');
    }
    var info = child(rootNode, 'info');
    if (!info) throw new Error('CSL 缺少 <info> 元素');
    var title = textOf(child(info, 'title')) || '未命名样式';
    var titleShort = textOf(child(info, 'title-short')) || '';
    var rawId = textOf(child(info, 'id')) || title;
    var dependentParent = '';
    children(info, 'link').forEach(function (l) {
      if ((l.attrs.rel || '').toLowerCase() === 'independent-parent') {
        dependentParent = l.attrs.href || '未知父样式';
      }
    });
    var macros = {};
    children(rootNode, 'macro').forEach(function (m) {
      if (m.attrs.name) macros[m.attrs.name] = m;
    });
    var bib = child(rootNode, 'bibliography');
    var layout = bib ? child(bib, 'layout') : null;
    var citation = child(rootNode, 'citation');
    var style = {
      root: rootNode,
      info: info,
      id: styleId(rawId),
      rawId: rawId,
      title: title,
      titleShort: titleShort,
      version: rootNode.attrs.version || '',
      styleClass: rootNode.attrs['class'] || '',
      defaultLocale: rootNode.attrs['default-locale'] || '',
      dependentParent: dependentParent,
      macros: macros,
      bib: bib,
      layout: layout,
      citationLayout: citation ? child(citation, 'layout') : null,
      rootOpts: rootNode.attrs || {},
      bibOpts: bib ? (bib.attrs || {}) : {},
      terms: parseLocaleTerms(rootNode)
    };
    style.warnings = collectWarnings(style);
    return style;
  }

  function collectWarnings(style) {
    var w = [], seen = {};
    function mark(key, msg) { if (!seen[key]) { seen[key] = 1; w.push(msg); } }
    function walk(node) {
      if (!node) return;
      var a = node.attrs || {}, n = local(node.name);
      if (a.position) mark('position', '含 position 条件（首次/再次引用判定），按 false 处理');
      if (a.disambiguate) mark('disambiguate', '含 disambiguate 同名消歧，本引擎不支持');
      if (a['is-uncertain-date']) mark('uncertain', '含 is-uncertain-date 条件，本引擎不支持');
      if (a.locator) mark('locator', '含 locator 页码定位符条件，按 false 处理');
      if (n === 'name-part') mark('name-part', '含 cs:name-part 姓名粒子，本引擎不支持');
      if (n === 'key' || n === 'sort') mark('sort', '含 cs:sort 排序，单条引文渲染时忽略');
      if (/\bcitation-number\b/.test(a.variable || '')) mark('number', '条目序号固定按 1 渲染');
      if (a['font-style'] || a['font-weight'] || a['font-variant'] || a['text-decoration']) {
        mark('format', '斜体 / 粗体 / 上下标等富文本在纯文本输出中被忽略');
      }
      if (a['subsequent-author-substitute']) mark('substitute', '后续作者替换规则不支持');
      for (var i = 0; i < node.children.length; i++) walk(node.children[i]);
    }
    walk(style.root);
    if (style.root.attrs['page-range-format']) mark('page-range', '页码范围压缩（page-range-format）未实现');
    if (style.styleClass === 'note') mark('note', '注释类样式按文献条目渲染');
    return w.slice(0, 8);
  }

  function validateStyle(xml) {
    try {
      var st = parseStyle(xml);
      var errors = [];
      if (st.dependentParent) {
        errors.push('这是依赖样式（dependent style），只有元数据、没有排版指令。请先导入其独立父样式：' +
          st.dependentParent);
      }
      if (!st.layout) errors.push('CSL 缺少 <bibliography><layout>，无法生成参考文献条目');
      if (st.version && !/^1\.0(\.\d+)?$/.test(st.version)) {
        errors.push('CSL 版本 ' + st.version + ' 未经本引擎验证（支持 1.0.x）');
      }
      if (errors.length) return { ok: false, errors: errors, style: st };
      return { ok: true, errors: [], style: st, warnings: st.warnings };
    } catch (e) {
      return { ok: false, errors: [String((e && e.message) || e)] };
    }
  }

  /* ---------------- 3. 记录 → CSL item ---------------- */

  function person(s) {
    var str = collapse(s);
    var i = str.indexOf(',');
    if (i !== -1) {
      return { family: str.slice(0, i).trim(), given: str.slice(i + 1).trim(), literal: str };
    }
    var parts = str.split(/\s+/).filter(Boolean);
    if (parts.length > 1) {
      var family = parts.pop();
      return { family: family, given: parts.join(' '), literal: str };
    }
    return { family: str, given: '', literal: str };
  }

  function toItem(rec) {
    rec = rec || {};
    var year = String(rec.year || '').replace(/[^\d]/g, '').slice(0, 4);
    var pages = String(rec.pages || '');
    // CSL 的 number 指「文章号 / e-locator」，不是期号；误填会让 APA、AMA 等样式
    // 走进 <if variable="number"> 分支，输出 "no. 10" 而丢掉页码范围。
    return {
      id: 'citation-snap', type: 'article-journal',
      title: rec.title || '', 'title-short': '',
      'container-title': rec.journal || '',
      'container-title-short': rec.journalAbbr || rec.journal || '',
      'collection-title': '',
      author: (rec.authors || []).map(person),
      editor: [], translator: [], 'collection-editor': [],
      issued: year ? { year: year, month: '', day: '' } : {},
      accessed: {}, 'event-date': {}, 'original-date': {},
      volume: rec.volume || '', issue: rec.issue || '', number: '',
      page: pages,
      'page-first': pages.split(/[–—-]/)[0].trim(),
      DOI: rec.doi || '',
      URL: rec.doi ? 'https://doi.org/' + rec.doi : (rec.url || ''),
      PMID: rec.pmid || '', publisher: '', 'publisher-place': '',
      genre: '', edition: '', version: '', status: '', note: '', language: '',
      abstract: '', keyword: '', 'citation-number': '1'
    };
  }

  var NAME_VARS = ['author', 'editor', 'translator', 'collection-editor', 'contributor'];
  var DATE_VARS = ['issued', 'accessed', 'event-date', 'original-date', 'submitted'];

  function isNameVar(v) { return NAME_VARS.indexOf(v) !== -1; }
  function isDateVar(v) { return DATE_VARS.indexOf(v) !== -1; }

  function hasVar(item, v) {
    if (isNameVar(v)) return Array.isArray(item[v]) && item[v].length > 0;
    if (isDateVar(v)) return !!(item[v] && item[v].year);
    return !!String(item[v] == null ? '' : item[v]).trim();
  }

  function nameLiteral(p) {
    return p.given ? p.given + ' ' + p.family : (p.family || p.literal || '');
  }

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  function dateString(d, form) {
    if (!d || !d.year) return '';
    if (form === 'numeric' || !d.month) return String(d.year);
    var m = parseInt(d.month, 10);
    var month = (m >= 1 && m <= 12) ? MONTHS[m - 1] : String(d.month);
    return d.day ? month + ' ' + d.day + ', ' + d.year : month + ' ' + d.year;
  }

  function getVar(item, v, form) {
    if (isNameVar(v)) {
      var arr = item[v] || [];
      return arr.map(nameLiteral).filter(Boolean).join(', ');
    }
    if (isDateVar(v)) return dateString(item[v], form);
    if (v === 'container-title' && form === 'short') {
      return item['container-title-short'] || item['container-title'] || '';
    }
    if (v === 'title' && form === 'short') return item['title-short'] || item.title || '';
    return String(item[v] == null ? '' : item[v]);
  }

  /* ---------------- 4. 术语表（CSL 默认 locale 的常用英文词条） ---------------- */

  var TERMS = {
    'et-al': { long: 'et al.', short: 'et al.', symbol: 'et al.' },
    'and': { long: 'and', short: 'and', symbol: '&' },
    'and others': { long: 'and others', short: 'and others' },
    'in': { long: 'in', short: 'in' },
    'at': { long: 'at', short: 'at' },
    'of': { long: 'of', short: 'of' },
    'accessed': { long: 'accessed', short: 'accessed' },
    'retrieved': { long: 'retrieved', short: 'retrieved' },
    'available at': { long: 'available at', short: 'available at' },
    'no date': { long: 'no date', short: 'n.d.' },
    'no-date': { long: 'no date', short: 'n.d.' },
    'preprint': { long: 'preprint', short: 'preprint' },
    'article': { long: 'article', short: 'article' },
    'thesis': { long: 'thesis', short: 'thesis' },
    'patent': { long: 'patent', short: 'patent' },
    'version': { long: 'version', short: 'version' },
    'edition': { long: 'edition', short: 'ed.' },
    'volume': { long: 'volume', short: 'vol.' },
    'volumes': { long: 'volumes', short: 'vols.' },
    'issue': { long: 'issue', short: 'no.' },
    'number': { long: 'number', short: 'no.' },
    'page': { long: 'page', short: 'p.', plural: 'pages' },
    'pages': { long: 'pages', short: 'pp.' },
    'chapter': { long: 'chapter', short: 'chap.' },
    'editor': { long: 'editor', short: 'ed.', plural: 'editors' },
    'editors': { long: 'editors', short: 'eds.' },
    'translator': { long: 'translator', short: 'trans.', plural: 'translators' },
    'doi': { long: 'DOI', short: 'DOI' },
    'url': { long: 'URL', short: 'URL' },
    'online': { long: 'online', short: 'online' },
    'forthcoming': { long: 'forthcoming', short: 'forthcoming' },
    'supplement': { long: 'supplement', short: 'suppl.' },
    'interview': { long: 'interview', short: 'interview' },
    'personal communication': { long: 'personal communication', short: 'personal communication' },
    'reference': { long: 'reference', short: 'ref.' },
    'references': { long: 'references', short: 'refs.' }
  };

  function termValue(name, form, plural, ctx) {
    var key = String(name || '').trim().toLowerCase();
    var override = ctx.style.terms[key];
    var t = TERMS[key];
    var val = '';
    if (override) {
      val = (form === 'short' ? override.short : form === 'symbol' ? override.symbol : override.long) ||
        override.long || override.short || '';
    }
    if (!val && t) {
      val = (form === 'short' ? t.short : form === 'symbol' ? t.symbol : t.long) || t.long || t.short || '';
      if (plural === 'always' && t.plural) val = t.plural;
    }
    return val;
  }

  /* ---------------- 5. 渲染 ---------------- */

  /* rendered  是否有任何输出；varCalls 是否引用了变量；varHit 是否有变量成功取值。
   * cs:group 规范：组内引用过变量且所有变量都为空时，整组（含 term / value）被抑制。 */
  function empty() { return { text: '', rendered: false, varCalls: 0, varHit: 0 }; }
  function result(text, rendered, calls, hits) {
    return { text: text || '', rendered: !!rendered, varCalls: calls || 0, varHit: hits || 0 };
  }
  function num(v, fallback) {
    var n = parseInt(v, 10);
    return isFinite(n) ? n : fallback;
  }

  function affixText(text, attrs) {
    if (!text) return '';
    attrs = attrs || {};
    return (attrs.prefix || '') + text + (attrs.suffix || '');
  }

  function textCase(s, mode) {
    if (!s || !mode) return s;
    if (mode === 'lowercase') return s.toLowerCase();
    if (mode === 'uppercase') return s.toUpperCase();
    if (mode === 'capitalize-first') return s.charAt(0).toUpperCase() + s.slice(1);
    if (mode === 'capitalize-all') {
      return s.replace(/\b\w/g, function (c) { return c.toUpperCase(); });
    }
    if (mode === 'sentence') return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
    if (mode === 'title') {
      var small = /^(a|an|and|as|at|but|by|for|in|nor|of|on|or|per|the|to|vs|via)$/i;
      return s.replace(/[A-Za-z]+/g, function (w, offset) {
        return (offset > 0 && small.test(w)) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
      });
    }
    return s;
  }

  function initialsWith(given, sep) {
    var parts = String(given || '').replace(/\./g, ' ').split(/[\s\-­‑]+/).filter(Boolean);
    if (!parts.length) return '';
    return parts.map(function (w) { return w.charAt(0).toUpperCase() + sep; })
      .join('').replace(/\s+$/, '');
  }

  function ordinal(v) {
    var n = parseInt(String(v).replace(/[^\d]/g, ''), 10);
    if (!isFinite(n)) return String(v);
    var mod100 = n % 100;
    if (mod100 >= 11 && mod100 <= 13) return n + 'th';
    return n + ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th');
  }

  function roman(v) {
    var n = parseInt(String(v).replace(/[^\d]/g, ''), 10);
    if (!isFinite(n) || n < 1 || n > 3999) return String(v);
    var map = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'],
      [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
    var out = '';
    for (var i = 0; i < map.length; i++) {
      while (n >= map[i][0]) { out += map[i][1]; n -= map[i][0]; }
    }
    return out;
  }

  function testList(list, test, match) {
    var any = list.some(test);
    if (match === 'none') return !any;
    if (match === 'all') return list.every(test);
    return any;
  }

  /* CSL 1.0.2 规范：match 默认 "all"，"any" 为任一条件成立，
   * "none" 为所有条件均不成立；同时作用于条件组与每个条件里的多个测试值。 */
  function conditionTrue(node, ctx) {
    var a = node.attrs || {};
    var match = (a.match || 'all').toLowerCase();
    var results = [];
    if (a.variable) {
      results.push(testList(a.variable.split(/\s+/), function (v) { return hasVar(ctx.item, v); }, match));
    }
    if (a.type) {
      results.push(testList(a.type.split(/\s+/), function (t) { return ctx.item.type === t; }, match));
    }
    if (a['is-numeric']) {
      results.push(testList(a['is-numeric'].split(/\s+/), function (v) {
        return /^\s*\d/.test(getVar(ctx.item, v));
      }, match));
    }
    if (a['is-uncertain-date'] || a.locator || a.position || a.disambiguate) results.push(false);
    if (!results.length) return true;
    if (match === 'any') return results.some(Boolean);
    return results.every(Boolean);
  }

  function pickAttr(parts, names, fallback) {
    for (var p = 0; p < parts.length; p++) {
      for (var n = 0; n < names.length; n++) {
        if (parts[p] && parts[p][names[n]] !== undefined) return parts[p][names[n]];
      }
    }
    return fallback;
  }

  function nameOptions(ctx, namesEl, nameEl) {
    var nameA = nameEl ? nameEl.attrs : {};
    var namesA = namesEl ? namesEl.attrs : {};
    var parts = [nameA, namesA, ctx.style.bibOpts, ctx.style.rootOpts];
    return {
      initializeWith: pickAttr(parts, ['initialize-with'], undefined),
      nameAsSortOrder: pickAttr(parts, ['name-as-sort-order'], ''),
      sortSeparator: pickAttr(parts, ['sort-separator'], ', '),
      delimiter: nameA.delimiter !== undefined ? nameA.delimiter
        : pickAttr([ctx.style.rootOpts], ['name-delimiter'], ', '),
      and: pickAttr(parts, ['and'], ''),
      delimiterPrecedesLast: pickAttr(parts, ['delimiter-precedes-last'], 'contextual'),
      delimiterPrecedesEtAl: pickAttr(parts, ['delimiter-precedes-et-al'], 'contextual'),
      etAlMin: pickAttr(parts, ['et-al-min'], ''),
      etAlUseFirst: pickAttr(parts, ['et-al-use-first'], ''),
      form: pickAttr(parts, ['form'], 'long')
    };
  }

  function formatPerson(p, o, idx) {
    var family = p.family || '', given = p.given || '';
    if (!family && !given) return p.literal || '';
    var gi = o.initializeWith !== undefined ? initialsWith(given, o.initializeWith) : given;
    var sort = o.nameAsSortOrder === 'all' || (o.nameAsSortOrder === 'first' && idx === 0);
    if (sort) return family + (gi ? (o.sortSeparator || ', ') + gi : '');
    return gi ? gi + ' ' + family : family;
  }

  function formatNames(people, o, namesEl, ctx) {
    var min = num(o.etAlMin, 0);
    var useFirst = num(o.etAlUseFirst, 1);
    var truncated = min > 0 && people.length >= min && useFirst < people.length;
    var shown = truncated ? people.slice(0, useFirst) : people;
    var arr = shown.map(function (p, idx) { return formatPerson(p, o, idx); });
    var delim = o.delimiter !== undefined ? o.delimiter : ', ';
    var andStr = o.and === 'symbol' ? '&' : (o.and === 'text' ? 'and' : '');
    var text;
    if (arr.length <= 1) text = arr.join('');
    else if (!andStr) text = arr.join(delim);
    else {
      var last = arr.pop();
      var sep = (arr.length > 1 && o.delimiterPrecedesLast === 'never') ? ' ' : delim;
      text = arr.join(delim) + sep + andStr + ' ' + last;
    }
    if (truncated) {
      var etEl = child(namesEl, 'et-al');
      var et = etEl
        ? termValue(etEl.attrs.term || 'et-al', etEl.attrs.form || 'short', 'never', ctx)
        : termValue('et-al', 'short', 'never', ctx);
      if (et) text += (o.delimiterPrecedesEtAl === 'always' ? delim : ' ') + et;
    }
    return text;
  }

  /* cs:label 在 cs:names 内不带 variable，必须沿用父级 names 的变量。
   * CSL locale 中 "author" 的 long/short 词条为空，因此作者名后不会多出 ", p."。 */
  function labelText(node, ctx, inheritedVar) {
    var a = node.attrs || {};
    var v = a.variable || inheritedVar || 'page';
    var t = termValue(v, a.form || 'long', a.plural || 'contextual', ctx);
    if (!t) return '';
    return affixText(textCase(t, a['text-case']), a);
  }

  function datePartValue(dp, d) {
    var a = dp.attrs || {};
    var v = '';
    if (a.name === 'year') v = d.year || '';
    else if (a.name === 'month') {
      var m = parseInt(d.month, 10);
      v = (m >= 1 && m <= 12) ? (a.form === 'long' ? MONTHS[m - 1] : String(m)) : (d.month || '');
    } else if (a.name === 'day') v = d.day || '';
    if (!v) return '';
    if (a.name === 'year' && a.form === 'short') v = String(v).slice(-2);
    return (a.prefix || '') + v + (a.suffix || '');
  }

  function renderChildren(node, ctx, delimiter) {
    var parts = [], any = false, calls = 0, hits = 0;
    for (var i = 0; i < node.children.length; i++) {
      var r = renderNode(node.children[i], ctx);
      calls += r.varCalls; hits += r.varHit;
      if (r.text) { parts.push(r.text); if (r.rendered) any = true; }
    }
    return result(parts.join(delimiter || ''), any, calls, hits);
  }

  function renderNode(node, ctx) {
    if (!node) return empty();
    if (ctx.depth > 40) return empty();
    ctx.depth++;
    try {
      var a = node.attrs || {};
      var name = local(node.name);
      switch (name) {
        case 'text': {
          var val = '', rendered = false, calls = 0, hits = 0;
          if (a.macro) {
            var macro = ctx.style.macros[a.macro];
            if (macro && ctx.macroStack.indexOf(a.macro) === -1 &&
                ctx.macroStack.length < LIMITS.macroDepth) {
              ctx.macroStack.push(a.macro);
              var mr = renderChildren(macro, ctx, macro.attrs.delimiter || '');
              ctx.macroStack.pop();
              val = mr.text; rendered = mr.rendered;
              calls = mr.varCalls; hits = mr.varHit;
            }
          } else if (a.value !== undefined) {
            val = a.value; rendered = true;
          } else if (a.term) {
            val = termValue(a.term, a.form, a.plural, ctx); rendered = !!val;
          } else if (a.variable) {
            calls = 1;
            var vars = a.variable.split(/\s+/);
            for (var k = 0; k < vars.length; k++) {
              var v = getVar(ctx.item, vars[k], a.form);
              if (v) { val = v; rendered = true; hits = 1; break; }
            }
          } else {
            val = collapse(decodeEntities(node.text)); rendered = !!val;
          }
          if (a['strip-periods'] === 'true') val = val.replace(/\./g, '');
          val = textCase(val, a['text-case']);
          if (a.quotes === 'true' && val) val = '"' + val + '"';
          if (val) val = affixText(val, a);
          return result(val, rendered, calls, hits);
        }
        case 'group': {
          // cs:choose 内的分支继承最近祖先的分隔符（CSL 1.0.2 "Choose"）
          ctx.delims.push(a.delimiter || '');
          var g;
          try { g = renderChildren(node, ctx, a.delimiter || ''); }
          finally { ctx.delims.pop(); }
          if (!g.text || (g.varCalls > 0 && g.varHit === 0)) return empty();
          return result(affixText(g.text, a), true, g.varCalls, g.varHit);
        }
        case 'choose': {
          var branches = node.children.filter(function (c) {
            var n = local(c.name);
            return n === 'if' || n === 'else-if' || n === 'else';
          });
          var inherited = ctx.delims.length ? ctx.delims[ctx.delims.length - 1] : '';
          for (var b = 0; b < branches.length; b++) {
            var br = branches[b];
            if (local(br.name) === 'else' || conditionTrue(br, ctx)) {
              return renderChildren(br, ctx, br.attrs.delimiter !== undefined
                ? br.attrs.delimiter : inherited);
            }
          }
          return empty();
        }
        case 'names': {
          var nvars = (a.variable || 'author').split(/\s+/);
          var people = [], usedVar = nvars[0];
          for (var q = 0; q < nvars.length; q++) {
            if (Array.isArray(ctx.item[nvars[q]]) && ctx.item[nvars[q]].length) {
              people = ctx.item[nvars[q]]; usedVar = nvars[q]; break;
            }
          }
          var nameEl = child(node, 'name');
          var o = nameOptions(ctx, node, nameEl);
          var nr;
          if (people.length) {
            var txt = formatNames(people, o, node, ctx);
            var lab = child(node, 'label');
            if (lab) {
              var lt = labelText(lab, ctx, usedVar);
              if (lt) txt += lt;
            }
            nr = result(txt, true, 1, 1);
          } else {
            nr = empty();
            var sub = child(node, 'substitute');
            if (sub) {
              for (var s = 0; s < sub.children.length; s++) {
                var sr = renderNode(sub.children[s], ctx);
                if (sr.text) { nr = sr; break; }
              }
            }
            nr.varCalls = 1;
          }
          if (!nr.text) return nr;
          return result(affixText(nr.text, a), nr.rendered, nr.varCalls, nr.varHit);
        }
        case 'date': {
          var d = ctx.item[a.variable || 'issued'] || {};
          var dps = children(node, 'date-part');
          var bits = [];
          if (dps.length) {
            dps.forEach(function (dp) { var t = datePartValue(dp, d); if (t) bits.push(t); });
          } else {
            var allow = a['date-parts'] || 'year-month-day';
            if (d.year && allow.indexOf('year') !== -1) bits.push(String(d.year));
            if (d.month && allow.indexOf('month') !== -1) bits.push(datePartValue({ attrs: { name: 'month' } }, d));
            if (d.day && allow.indexOf('day') !== -1) bits.push(String(d.day));
          }
          var dt = bits.filter(Boolean).join(a.delimiter || ' ');
          if (!dt) return result('', false, 1, 0);
          return result(affixText(dt, a), true, 1, 1);
        }
        case 'number': {
          var nv = getVar(ctx.item, a.variable || 'number');
          if (!nv) return result('', false, 1, 0);
          if (a.form === 'ordinal' || a.form === 'long-ordinal') nv = ordinal(nv);
          else if (a.form === 'roman') nv = roman(nv);
          return result(affixText(String(nv), a), true, 1, 1);
        }
        case 'label': {
          var l = labelText(node, ctx);
          return result(l, !!l, 1, l ? 1 : 0);
        }
        case 'et-al': {
          var e = termValue(a.term || 'et-al', a.form || 'short', 'never', ctx);
          return result(affixText(e, a), !!e, 0, 0);
        }
        case 'substitute': {
          for (var t = 0; t < node.children.length; t++) {
            var tr = renderNode(node.children[t], ctx);
            if (tr.text) return tr;
          }
          return empty();
        }
        case 'layout':
        case 'macro':
        case 'if':
        case 'else-if':
        case 'else': {
          var rr = renderChildren(node, ctx, a.delimiter || '');
          return result(affixText(rr.text, a), rr.rendered, rr.varCalls, rr.varHit);
        }
        case 'sort':
        case 'key':
        case 'info':
        case 'locale':
        case 'terms':
        case 'term':
        case 'link':
        case 'name':
        case 'date-part':
        case 'name-part':
        case 'style':
        case 'bibliography':
        case 'citation':
          return empty();
        default: {
          var dr = renderChildren(node, ctx, a.delimiter || '');
          return result(affixText(dr.text, a), dr.rendered, dr.varCalls, dr.varHit);
        }
      }
    } finally {
      ctx.depth--;
    }
  }

  function tidy(s) {
    var out = String(s || '').replace(/\s+/g, ' ').trim();
    out = out.replace(/\s+([,.;:!?\\)])/g, '$1');
    out = out.replace(/\(\s+/g, '(');
    out = out.replace(/\s+\)/g, ')');
    out = out.replace(/([,.;:])\1+/g, '$1');
    out = out.replace(/\.\s*\./g, '.');
    out = out.replace(/\s+/g, ' ').trim();
    return out.slice(0, LIMITS.output);
  }

  function render(rec, styleOrXml, opts) {
    var style = (typeof styleOrXml === 'string') ? parseStyle(styleOrXml) : styleOrXml;
    if (!style || !style.layout) throw new Error('CSL 样式缺少 <bibliography><layout>');
    var ctx = {
      style: style,
      item: toItem(rec),
      opts: opts || {},
      depth: 0,
      macroStack: [],
      delims: [style.layout.attrs.delimiter || '']
    };
    var layout = style.layout;
    var parts = [];
    for (var i = 0; i < layout.children.length; i++) {
      var r = renderNode(layout.children[i], ctx);
      if (r.text) parts.push(r.text);
    }
    /* second-field-align="flush" 的样式把「序号」作为第一字段，序号后靠排版对齐留白；
     * 纯文本输出里补一个空格，避免 "1.Smith" / "[1]Smith" 这类粘连。 */
    if (style.bibOpts['second-field-align'] && parts.length > 1 &&
        /^[\[\(]?\d+[\]\)]?[.,;:]?$/.test(parts[0]) && /^[^\s.,;:\]\)]/.test(parts[1])) {
      parts[0] += ' ';
    }
    return tidy(affixText(parts.join(layout.attrs.delimiter || ''), layout.attrs));
  }

  var api = {
    LIMITS: LIMITS,
    TERMS: TERMS,
    parseXml: parseXml,
    parseStyle: parseStyle,
    validateStyle: validateStyle,
    collectWarnings: collectWarnings,
    toItem: toItem,
    styleId: styleId,
    render: render
  };
  DC.Csl = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
