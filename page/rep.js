/**
 * page/rep.js —— 在**页面上下文**里跑的一小段（MAIN world）
 *
 * @file        page/rep.js
 * @version     （见 manifest.json 与 src/data/release.js）
 * @build       （同上）
 * @license     MIT
 * @description 统计报表那张 xlsx，交给页面自己的导出模块生成
 *
 * 为什么有这么一个文件：
 *   统计报表（分原因分等级表）的 xlsx 是**网页前端**拼的——服务端只回单元格、
 *   合并区与左对齐列，文件由站点那个 `export-2-excel` 模块写成。扩展要做的是
 *   「用原版能力」，所以不复制那份逻辑、不自己拼表，只把模块 import 进来，
 *   把接口回来的表格结构原样喂给它。
 *
 * 为什么必须放在页面里跑：
 *   内容脚本属于扩展上下文，MV3 不允许它动态 import 站点资源；页面上下文可以
 *   （同源，受站点 CSP 的 'self' 覆盖）。所以由后台用 scripting 注入到 MAIN world。
 *
 * 通信（两个 world 之间只有字符串能安全穿过）：
 *   内容脚本 → 本文件：window.dispatchEvent(new CustomEvent('ht-rep-req', {detail: JSON}))
 *   本文件 → 内容脚本：window.dispatchEvent(new CustomEvent('ht-rep-res', {detail: JSON}))
 */
(function () {
  'use strict';
  if (window.__htRep) return;
  window.__htRep = 1;

  var REQ = 'ht-rep-req';
  var RES = 'ht-rep-res';
  var CHUNK = /export-2-excel-[A-Za-z0-9_-]+\.js/;
  var CACHE_KEY = 'ht-rep-chunk';
  /* 入参是解构写法，压缩后属性名不变。缺一个就说明站点改了入参，
     宁可不出文件报错，也不要喂一份错位的参数让它悄悄出错表。 */
  var ARGS = ['filename', 'multiHeader', 'data', 'merges', 'leftNums',
    'rangeStartRow', 'rangeStartCol'];

  function back(obj) {
    try {
      window.dispatchEvent(new CustomEvent(RES, { detail: JSON.stringify(obj) }));
    } catch (e) { }
  }

  /** 页面已加载的脚本地址（导出过一次之后，模块本身也会在列 */
  function loaded() {
    var out = [];
    try {
      performance.getEntriesByType('resource').forEach(function (e) {
        var u = e.name || '';
        if (/\.js(\?|$)/i.test(u)) out.push(u);
      });
    } catch (e) { }
    return out;
  }

  /** 从入口 chunk 的文本里读出导出模块的文件名（Vite 的映射写在入口里） */
  async function probeEntry(url) {
    var r = await fetch(url, { credentials: 'same-origin' });
    if (!r.ok) return '';
    var t = await r.text();
    var m = t.match(CHUNK);
    return m ? m[0] : '';
  }

  /**
   * 找导出模块的地址。
   *   1. 缓存过、且当时那个入口还在 → 直接用
   *   2. 页面已经加载过模块 → 直接用它
   *   3. 逐个翻入口脚本的文本（入口最大，排前面；最多翻 8 个，不在这里耗时）
   */
  async function findChunk() {
    var all = loaded();
    var i;
    for (i = 0; i < all.length; i++) if (CHUNK.test(all[i])) return all[i];

    var saved = '';
    try { saved = sessionStorage.getItem(CACHE_KEY) || ''; } catch (e) { }
    if (saved) {
      var base = saved.replace(/[^/]+$/, '');
      var hit = all.filter(function (u) { return u.indexOf(base) === 0; })[0];
      if (hit) {
        var name = await probeEntry(hit).catch(function () { return ''; });
        if (name) return base + name;
      }
    }

    var entries = all.filter(function (u) { return /\/assets\//.test(u); });
    for (i = 0; i < entries.length && i < 8; i++) {
      var nm = await probeEntry(entries[i]).catch(function () { return ''; });
      if (!nm) continue;
      try { sessionStorage.setItem(CACHE_KEY, entries[i]); } catch (e) { }
      return entries[i].replace(/[^/]+$/, '') + nm;
    }
    return '';
  }

  /** 模块里那个导出函数：认「源码里出现 multiHeader」的那个，不认压缩后的符号名 */
  function pickFn(mod) {
    var keys = Object.keys(mod || {});
    for (var i = 0; i < keys.length; i++) {
      var v = mod[keys[i]];
      if (typeof v !== 'function') continue;
      if (String(v).indexOf('multiHeader') >= 0) return v;
    }
    return null;
  }

  async function run(p) {
    var url = await findChunk();
    if (!url) return back({ ok: false, msg: '没找到页面导出模块，请在站点任意页面重试一次' });

    var mod;
    try {
      mod = await import(url);
    } catch (e) {
      return back({ ok: false, msg: '页面导出模块加载失败：' + (e && e.message || e) });
    }
    var fn = pickFn(mod);
    if (!fn) return back({ ok: false, msg: '页面导出模块里没有导出函数' });

    var src = String(fn);
    var miss = ARGS.filter(function (a) { return src.indexOf(a) < 0; });
    if (miss.length) return back({ ok: false, msg: '站点导出模块入参已变更（缺 ' + miss.join('、') + '）' });

    try {
      await fn({
        filename: p.title,
        multiHeader: p.head,
        data: p.result,
        merges: p.merges,
        sheetName: '',
        autoWidth: true,
        bookType: 'xlsx',
        leftNums: p.leftLine,
        rangeStartRow: p.rangeStartRow,
        rangeStartCol: p.rangeStartCol
      });
    } catch (e) {
      return back({ ok: false, msg: '页面导出模块报错：' + (e && e.message || e) });
    }
    back({ ok: true, name: p.title });
  }

  var running = false;
  window.addEventListener(REQ, function (ev) {
    if (running) return back({ ok: false, msg: '上一次导出还没结束' });
    var p;
    try { p = JSON.parse(String(ev.detail || '')); } catch (e) { return back({ ok: false, msg: '参数不完整' }); }
    running = true;
    run(p).catch(function (e) {
      back({ ok: false, msg: String(e && e.message || e) });
    }).then(function () { running = false; });
  });
})();
