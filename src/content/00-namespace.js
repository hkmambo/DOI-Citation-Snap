/* 00-namespace.js
 * 建立扩展私有命名空间。MV3 内容脚本默认运行在 ISOLATED world，
 * 这里的全局对象不会泄漏给宿主页面，也不会与页面 JS 变量冲突。
 * 同一份文件同时兼容浏览器 <script> 与 Node.js require（用于测试）。
 */
(function (root) {
  'use strict';
  var DC = (root.DoiCopier = root.DoiCopier || {});
  DC.version = '1.4.0';
  // 解析层优先级：数组靠前者先写入；字段遵循「首个非空值获胜」。
  DC.LAYER_ORDER = [
    'site-rule',
    'highwire',
    'jsonld',
    'dublin-core',
    'microdata',
    'opengraph',
    'doi-text',
    'url'
  ];
  if (typeof module !== 'undefined' && module.exports) module.exports = DC;
})(typeof globalThis !== 'undefined' ? globalThis : this);
