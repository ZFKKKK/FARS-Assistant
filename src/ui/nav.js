/**
 * src/ui/nav.js —— 顶部导航入口「数据」与挂载入口
 *
 * @layer  ui（表现层）
 * @file   原 src/ui/fab.js（1.7 改名）
 * @since  0.22.0（0.21.0 及以前是 fab.js / entry.js 两个文件）
 *
 * 为什么改名：0.x 到 1.6 这里一直是"右下角那颗悬浮球"（Floating Action Button），
 * 名字、动画、拖拽、靠边收纳全围绕那颗球写。1.7 起它不进屏幕了，而是作为
 * 「数据」和站点的「待办」「信息」并排长在顶部导航里——再叫 fab 就是骗人，
 * 后来的人会照着这个名字去猜一堆不存在的浮动行为。
 *
 * 两条设计约束，缺一不可：
 *
 *   1. **样式必须是站点自己的，不是我们仿的。**
 *      站点那两项靠一堆嵌套 class 与 scoped 指纹（`data-v-xxxx`）才长成那样：
 *      行高、内边距、hover 底色、图标与文字之间那道缝，任何一条都在我们猜不到的地方。
 *      所以这里不"写一个长得像它的按钮"，而是**克隆「待办」那一项**，
 *      再改文字与图标——同一个父容器、同一批 class、同一个 `data-v-` 指纹，
 *      样式天然一致；站点哪天换了主题，它也跟着变，不用我们再跟。
 *
 *   2. **找不到就不硬来，但入口不能没。**
 *      克隆依赖"页面上有「待办」"这条事实。站点改版、账号权限不同、菜单被裁掉，
 *      这条都可能不成立。三级降级：待办 → 信息 → 固定在右下角的文字按钮。
 *      降级不是"丑就完了"：它至少保证入口还在，而不是整个扩展在页面上凭空消失。
 *      用了哪一级写进 obs（NAV-INJECT），装完能在诊断里看到，不用凭猜。
 *
 * 与页面的事件边界：注入的节点是**站点的兄弟节点**，站点的点击很可能挂在父容器
 * 的委托上。所以 pointerdown / pointerup / click 全在捕获阶段拦下来并 stopPropagation
 * ——否则点「数据」会顺手把「待办」的抽屉也打开。键盘 Enter/空格同理。
 *
 * 加载位置：本文件必须排在 UI 层最后，因为末尾那段会立即执行挂载。
 *
 * 组内顺序：nav（定义 mountNav）→ entry（调用它）。
 */
(function (g) {
  'use strict';
  const HT = (g.__HT = g.__HT || {});

  const LABEL = '数据';          // 与「待办」「信息」并排的那两个字
  const NAV_ID = 'ht-nav';
  const MARK = 'data-ht-nav';
  /* 克隆源的优先级，兼"同级还有别的菜单名"的证据词表。待办在左，优先它——
     用户要的位置就是待办左边，克隆它顺带继承了"那一项"的圆角与内边距。
     站点实际是「待办」「消息」（不是"信息"）。词表写错时，
     `navItemOf` 里那条"父容器出现另一个菜单名就收手"的判据会全部落空，
     结果一路爬到整条导航容器上，克隆出「数据 + 消息」两份插在页面左边。 */
  const SOURCE = ['待办', '消息', '信息'];
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const RETRY_MS = 400;          // 导航还没渲染出来时多久试一次
  const RETRY_MAX = 30;          // 试满 30 次（约 12 秒）就上兜底入口
  const OBS_MS = 700;            // 站点重渲染后的重新注入防抖
  const LOGIN_MS = 2500;         // 登录页上多久回来看一眼（与面板的登录轮询同节奏）

  /* 数据图标：三根柱 + 一条基线，16 网格、1.4 描边、currentColor 上色。
     换掉铃铛是因为语义不对；保留"线性单色 + 圆头"这两个特征，才和旁边的
     待办、信息看起来是一套。尺寸用 1em，跟着原图标字号走。 */
  const ICON =
    '<path d="M2.6 13.2h10.8"/>' +
    '<path d="M4.7 13.2V9.3"/>' +
    '<path d="M8 13.2V6.1"/>' +
    '<path d="M11.3 13.2V3.2"/>';

  const norm = s => String(s == null ? '' : s).replace(/\s+/g, '');
  const textOf = el => norm(el && el.textContent);

  function visible(el) {
    if (!el || !el.isConnected) return false;
    try { return el.getClientRects().length > 0; } catch (e) { return false; }
  }

  function depthOf(el) {
    let d = 0;
    for (let p = el; p; p = p.parentElement) d++;
    return d;
  }

  /** 一次 XPath 查询，返回数组。查询写错不该让整个注入挂掉。 */
  function xpath(q) {
    const out = [];
    try {
      const r = document.evaluate(q, document, null, 7 /* ORDERED_NODE_SNAPSHOT_TYPE */, null);
      for (let i = 0; i < r.snapshotLength; i++) out.push(r.snapshotItem(i));
    } catch (e) { }
    return out;
  }

  /** 归一化后的文字是否"就是这个菜单名"：允许后面跟 1~3 位未读数（「待办3」） */
  function isWord(t, word) {
    if (t === word) return true;
    if (t.indexOf(word) !== 0) return false;
    const rest = t.slice(word.length);
    return rest.length > 0 && rest.length <= 3 && /^\d+$/.test(rest);
  }

  /**
   * 找"文字是这个菜单名"的那个元素。
   *
   * 三层，从准到宽，**都要**：
   *
   *   ① `normalize-space(text())` 精确相等 —— 只看元素自己的文本节点，天然取到
   *      最里层那个；外层容器的 text() 混着别的菜单名，不会命中。这一条最快也最准。
   *   ② `starts-with` + 长度上限 —— 站点把未读数写进同一个文本节点时
   *      （「待办3」），① 就废了。
   *   ③ 按 JS 归一化文字 + **形状**遍历 —— 兜住 XPath 认不出的两种排版：
   *      用 `&nbsp;` 撑间距（XPath 的 normalize-space 只认普通空格，U+00A0 会留下），
   *      以及文字被拆成多个文本节点（`待<!-- -->办`）。形状约束不是装饰：
   *      只按文字找会命中正文里的同名标题，所以要求"高 ≤100、宽 ≤320、在页面上半部"。
   *
   * 为什么值得写三层：认不出来的后果不是"少一个口子"，是**降级成一颗白底按钮**
   * 贴在页面角落——位置和样式全不对。这三层里任何一层命中，外观就是站点自己的。
   */
  function findByText(word) {
    const esc = word.replace(/"/g, '');
    const exact = xpath('//*[not(self::script) and not(self::style) and normalize-space(text())="'
      + esc + '"]');
    for (let i = exact.length - 1; i >= 0; i--) {
      if (visible(exact[i])) return exact[i];
    }

    const loose = xpath('//*[not(self::script) and not(self::style) and starts-with(normalize-space(text()), "'
      + esc + '") and string-length(normalize-space(text())) <= ' + (word.length + 3) + ']');
    for (let i = loose.length - 1; i >= 0; i--) {
      if (visible(loose[i])) return loose[i];
    }

    const vh = g.innerHeight || 800;
    const all = document.querySelectorAll('a,button,span,li,div,i,em,p,b,strong,label');
    let best = null;
    let bestD = -1;
    for (let i = 0; i < all.length; i++) {
      const el = all[i];
      if (el.childElementCount > 3 || !isWord(textOf(el), word)) continue;
      let r;
      try { r = el.getBoundingClientRect(); } catch (e) { continue; }
      if (!r.width || !r.height || r.height > 100 || r.width > 320) continue;
      if (r.top < -20 || r.bottom > vh * 0.5) continue;
      const d = depthOf(el);
      if (d > bestD) { bestD = d; best = el; }
    }
    return best;
  }

  /**
   * 从"文字节点"往上找到"导航项"那一层。
   *
   * 判据用两条，任一成立即返回：
   *   · 父容器里出现了**另一个**同级菜单名 —— 那一层就是导航栏，再往上就是把整个
   *     头部包起来的壳，此时手上这个 el 才是"项"；
   *   · 手上已经是 A / BUTTON / LI，且父容器里不止它一个 —— 常见的列表结构。
   * 找不到就返回 null：宁可降级，也不要把整块头部克隆进来。
   */
  /** 两个元素是不是"同一类列表项"：标签一样、class 一样 */
  function sameKind(a, b) {
    if (!a || !b || a.tagName !== b.tagName) return false;
    return String(a.className || '') === String(b.className || '');
  }

  /**
   * 从"文字节点"往上找到"导航项"那一层。
   *
   * 判据三条，任一成立即返回：
   *   · 父容器里出现了**另一个**同级菜单名 —— 那一层就是导航栏，再往上就是把整个
   *     头部包起来的壳，此时手上这个 el 才是"项"；
   *   · 手上已经是 A / BUTTON / LI，且父容器里不止它一个 —— 常见的列表结构；
   *   · 父容器是一排**同类兄弟**（同标签、同 class，至少两个）—— Ant Design 的
   *     `.ant-space > .ant-space-item` 就是这种：菜单名在孙子层，父容器上看不到
   *     第二个菜单名，只能靠"兄弟长得一样"认出"到这里就是一格"。
   *     站点实况正是这一种：div.ant-space-item 里一个 button，两个 item 并列。
   *
   * 找不到就返回 null：宁可降级，也不要把整块头部克隆进来。
   */
  function navItemOf(node, word) {
    let el = node;
    for (let i = 0; i < 10; i++) {
      const p = el.parentElement;
      if (!p || p === document.body || p === document.documentElement) return null;
      const t = textOf(p);
      if (SOURCE.some(w => w !== word && t.indexOf(w) >= 0)) return el;
      if (/^(A|BUTTON|LI)$/.test(el.tagName) && p.childElementCount >= 2) return el;

      /* 一排同类兄弟。上限 8 是为了不把"卡片列表/表格行"当成导航——
         导航项就那么几格，几十行的表格交给下面的形状判据。 */
      if (p.childElementCount >= 2 && p.childElementCount <= 8) {
        const kids = p.children;
        let twin = 0;
        for (let k = 0; k < kids.length; k++) if (sameKind(kids[k], el)) twin++;
        if (twin >= 2) return el;
      }

      /* 爬到第 4 层还没见到同级证据，就按"像个导航项"收手。
         这是给"账号只看到待办、别的都没有"留的出路：那种情况下永远等不到
         第二个菜单名出现，旧逻辑会一路爬到 body 然后降级成白底按钮。
         形状卡得比 oversize 紧（高 ≤64、宽 ≤260、子元素 1~4 个），
         因为这个判断没有同级证据，靠形状兜着。 */
      if (i >= 3) {
        let r;
        try { r = el.getBoundingClientRect(); } catch (e) { r = null; }
        if (r && r.height > 0 && r.height <= 64 && r.width <= 260
          && el.childElementCount >= 1 && el.childElementCount <= 4) return el;
      }
      el = p;
    }
    return null;
  }

  /** 最近一次探测的失败原因，只用于诊断（`诊断日志` 里的 NAV-INJECT） */
  let LAST_MISS = '';

  function pickSource() {
    const miss = [];
    for (let i = 0; i < SOURCE.length; i++) {
      const word = SOURCE[i];
      const hit = findByText(word);
      if (!hit) { miss.push(word + '=文字未命中'); continue; }
      const item = navItemOf(hit, word);
      if (item && item.tagName !== 'BODY') {
        LAST_MISS = miss.join('; ');
        return { word: word, item: item };
      }
      miss.push(word + '=找到文字但没定位到导航项');
    }
    LAST_MISS = miss.join('; ');
    return null;
  }

  /**
   * 现在是不是停在登录页。
   *
   * 登录页不属于"能用扩展的页面"：没有「待办」「信息」，也没有数据可取。
   * 以前这里没有这道判断，登录页的表现是——重试 12 秒、然后降级挂出一颗
   * 固定在右下角的兜底按钮，浮在登录表单上。用户第一眼看到的就是"我还没登录，
   * 你先给我一个按钮"，而那个按钮点什么都没用。
   *
   * 两条判据，任一成立即算：
   *   1. URL 路径或 hash 里有 login —— 站点主入口就是这条，最快也最准
   *      （判据复用 http.js 的 loginInfo，面板的登录态用的是同一份，不会两说）。
   *   2. 页面上有**可见的密码框**，且**找不到站点导航项**。登录页偶尔换路径
   *      （/cas/auth、/portal#/signin）时 URL 认不出来；但只看密码框会把
   *      「修改密码」「账号安全」这类页面误判成登录页，所以"没有导航"是必要条件——
   *      有导航的页面本来就要正常注入，这条顺带把它排除了。
   */
  function isLoginPage() {
    try {
      const li = HT.loginInfo && HT.loginInfo();
      if (li && li.onLoginPage) return true;
    } catch (e) { }

    try {
      const pws = document.querySelectorAll('input[type="password"]');
      let anyPw = false;
      for (let i = 0; i < pws.length && !anyPw; i++) if (visible(pws[i])) anyPw = true;
      if (anyPw && !pickSource()) return true;
    } catch (e) { }
    return false;
  }

  /**
   * 克隆体的尺寸守门。
   *
   * 一个导航项再大也就三四十像素高、一百来像素宽。量出来像个"块"，
   * 说明 `navItemOf` 爬错了层——克隆到的其实是整块头部（导航被隐藏、
   * 或者菜单名出现在卡片标题里时都可能发生）。那种节点插进页面就是一大片，
   * 还可能带着站点的 `position:fixed`，直接糊住屏幕。
   *
   * 两条判据分开设阈值，是因为两种错法形状不同：克隆到整块内容时**很高**
   * （几百像素），克隆到页头时**很宽**（通栏、但只有几十像素高）。
   * 高度阈值给到 120 而不是 64：有些站点的导航项靠 `height:100%` 撑满页头，
   * 页头本身 64~80px 是正常的，卡 64 会把好节点一起杀掉。
   */
  function oversized(node) {
    let r;
    try { r = node.getBoundingClientRect(); } catch (e) { return false; }
    if (!r || !r.width) return false;          // 量不到就不判，宁可放过
    const vw = g.innerWidth || document.documentElement.clientWidth || 1280;
    return r.height > 120 || r.width > vw * 0.55;
  }

  /** 克隆体里"只是图标"的那个元素：没有文字、不是包着一坨内容的容器 */
  function findIcon(el) {
    const kids = el.querySelectorAll('svg, i, em, img');
    for (let i = 0; i < kids.length; i++) {
      const k = kids[i];
      if (textOf(k) || !visible(k)) continue;
      if (k.tagName !== 'svg' && k.querySelector('svg')) continue;   // 取里面那个 svg
      return k;
    }
    return null;
  }

  /**
   * 从原图标里抠出它真正的"墨水"：颜色与整体不透明度。
   *
   * 站点图标是一张图片（`img.top-icon`），它**不受 `color` 影响**。换成我们的
   * svg 之后若直接用 currentColor，就会比旁边那一格亮一档或暗一档——
   * 截图里"数据比待办白"就是这么来的。图是同源图片，画到 canvas 上取平均色即可。
   *
   * 取不到（跨域污染、还没加载完、尺寸异常）返回 null，调用方退回 currentColor：
   * 猜一个颜色比沿用继承色更糟，那等于把"看起来一样"交给运气。
   */
  function inkOf(old) {
    if (!old || old.tagName !== 'IMG') return null;
    try {
      if (!old.complete || !old.naturalWidth) return null;
      const w = old.naturalWidth, h = old.naturalHeight;
      if (w < 2 || h < 2 || w > 256 || h > 256) return null;
      const cv = document.createElement('canvas');
      cv.width = w;
      cv.height = h;
      const cx = cv.getContext('2d');
      if (!cx) return null;
      cx.drawImage(old, 0, 0);
      const d = cx.getImageData(0, 0, w, h).data;
      let r = 0, gg = 0, b = 0, a = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] < 8) continue;          // 全透明像素不算，否则均值被空背景拉灰
        r += d[i]; gg += d[i + 1]; b += d[i + 2]; a += d[i + 3]; n++;
      }
      if (!n) return null;
      return {
        color: 'rgb(' + Math.round(r / n) + ',' + Math.round(gg / n) + ',' + Math.round(b / n) + ')',
        alpha: Math.round(a / n) / 255
      };
    } catch (e) { return null; }              // 跨域图片会让 canvas 变成污染状态
  }

  /**
   * 造我们的图标，**占住原图标的位置与盒模型**。
   * 直接 replaceWith 会把原 <i> 的 margin 一起丢掉，旁边的文字就会挪位；
   * 所以把内外边距、字号从原节点上抄过来，只换图形本身。
   */
  function makeIcon(old) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    svg.innerHTML = ICON;
    svg.style.width = '1em';
    svg.style.height = '1em';
    svg.style.flex = 'none';
    try {
      const cs = g.getComputedStyle(old);
      svg.style.margin = cs.margin;
      svg.style.verticalAlign = cs.verticalAlign;
      /* 字号跟着原图标走（1em 就是它）。图标库把字号设成 0 的（靠 ::before 撑），
         抄过来会让我们的 svg 变成 0×0，这时退回 16px。 */
      const fs = parseFloat(cs.fontSize);
      svg.style.fontSize = fs > 4 ? cs.fontSize : '16px';
      /* 原图标是"色块"画出来的时候（`<i>` + background，比 iconfont 更常见），
         currentColor 会让我们的描边比旁边那块实心灰深一档，一眼能看出不是一套。
         取它的底色当描边色，两个图标才是同一个灰度。透明背景（iconfont、svg）
         不动——那时 currentColor 正是对的。 */
      const bg = cs.backgroundColor;
      if (bg && !/^(transparent|none)$/.test(bg) && !/rgba\(0,\s*0,\s*0,\s*0\)/.test(bg)) {
        svg.style.stroke = bg;
      }
      /* 有些导航项给图标写死 width/height（16×16 那种）。1em 在那种位置会偏小，
         量出来是正方就照抄——判据用"宽高相等且落在合理区间"，避免抄到 auto 或 100%。 */
      const w = parseFloat(cs.width);
      const h = parseFloat(cs.height);
      if (w > 4 && w <= 48 && Math.abs(w - h) < 1.5) {
        svg.style.width = w + 'px';
        svg.style.height = w + 'px';
      }
      /* 原图标的实际颜色与透明度（图片自带的，靠 CSS 问不出来）。
         最后赋，前面那几条只能算兜底。 */
      const ink = inkOf(old);
      if (ink) {
        svg.style.stroke = ink.color;
        if (ink.alpha < 0.97) {
          svg.style.opacity = String(Math.max(0.3, Math.min(1, ink.alpha)));
        }
      }
    } catch (e) {
      svg.style.fontSize = '16px';
    }
    return svg;
  }

  /**
   * 把「数据 → 待办」的空隙，调成「待办 → 消息」的那个空隙。
   *
   * 站点的间距不是克隆一次就自动对上的：它按 `.ant-space-item:not(:last-child)`、
   * `> :first-child` 这类**序号规则**给外边距，我们插到最前面就把这套序号顶歪了。
   * 表现就是"数据离待办比待办离消息更近"——比图标差半档还显眼，
   * 因为它让这一格看起来是被塞进去的。
   *
   * 与其猜它用的是哪条规则（每个站点、每次改版都不一样），不如**量出来再补差额**。
   * @returns {number} 补了多少像素（0 = 本来就齐）
   */
  function alignGap(el, src) {
    const next = src && src.nextElementSibling;
    if (!next) return 0;
    try {
      const a = el.getBoundingClientRect();
      const b = src.getBoundingClientRect();
      const c = next.getBoundingClientRect();
      if (!a.width || !b.width || !c.width || c.left <= b.right) return 0;
      const got = b.left - a.right;      // 数据 → 待办
      const want = c.left - b.right;     // 待办 → 消息
      const diff = Math.round(want - got);
      if (Math.abs(diff) < 1) return 0;
      const cur = parseFloat(g.getComputedStyle(el).marginRight) || 0;
      el.style.marginRight = Math.max(0, cur + diff) + 'px';
      return diff;
    } catch (e) { return 0; }
  }

  /**
   * 由导航项克隆出我们的入口。
   * @returns {?HTMLElement} 克隆失败（文字没能替换掉）时返回 null，交给下一级降级
   */
  function buildFrom(src, word) {
    const el = src.cloneNode(true);

    /* id 一定要清：同一份 DOM 里出现两个同名 id 时，站点的 #id 规则与
       getElementById 会拿到错的那个——表现是"点数据，待办的高亮闪了一下"。 */
    el.removeAttribute('id');
    const withId = el.querySelectorAll('[id]');
    for (let i = 0; i < withId.length; i++) withId[i].removeAttribute('id');

    /* 未读角标：Ant Design 的 `.ant-badge-count`（一个 `<sup>`）就是它。
       **不能按「class 里含 badge」一刀切删**——`.ant-badge` 是**图标容器**，
       一起删掉的话克隆出来的入口连图标都没有，只剩两个字。
       站点实况：<span class="ant-badge"><img class="top-icon"><sup class="ant-badge-count">0</sup></span> */
    const badges = el.querySelectorAll(
      'sup, [class*="badge-count"], [class*="badge-dot"], [class*="badge-status"]');
    for (let i = 0; i < badges.length; i++) badges[i].remove();

    /* 悬停/点击才展开的浮层：克隆过来是一坨隐藏 DOM，没有任何用处，
       但它里面的 id 与 aria 关联会和新入口缠在一起 */
    const flyouts = el.querySelectorAll(
      '[class*="popover"], [class*="dropdown"], [class*="popper"], [class*="drawer"], [class*="layer"]');
    for (let i = 0; i < flyouts.length; i++) flyouts[i].remove();

    /* 改文字。**不能按"原文替换"**，站点这三种排版都很常见：
         · `<span>待办</span>`         —— 一个文本节点正好是这两个字
         · `<span>待&nbsp;办</span>`   —— 中间是 U+00A0，归一化后相等，
                                        但 `nodeValue.replace('待办', …)` 找不到原文
         · `待<!-- -->办`              —— Vue 注释把词拆成两个文本节点，每个都不完整
       按原文 replace 时后两种都改不动，`changed` 保持 false，整个克隆被判失败，
       于是退到兜底——页面角落多出一颗白底按钮，位置和样式全不对。
       所以改成"按归一化匹配"：命中就把该节点整段写成新词，同属一个词的多余节点清空。 */
    const texts = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    while (walk.nextNode()) texts.push(walk.currentNode);

    let changed = false;
    for (let i = 0; i < texts.length && !changed; i++) {
      if (norm(texts[i].nodeValue) === word) {
        texts[i].nodeValue = LABEL;
        changed = true;
      }
    }
    if (!changed) {
      /* 跨节点：连续几个文本节点拼起来正好是这个词（最多看 4 段，够 Vue 那种拆法） */
      for (let i = 0; i < texts.length && !changed; i++) {
        let acc = '';
        for (let j = i; j < texts.length && j < i + 4; j++) {
          acc += norm(texts[j].nodeValue);
          if (acc === word) {
            texts[i].nodeValue = LABEL;
            for (let k = i + 1; k <= j; k++) texts[k].nodeValue = '';
            changed = true;
            break;
          }
          if (acc.length >= word.length) break;
        }
      }
    }
    if (!changed) return null;

    el.id = NAV_ID;
    el.setAttribute(MARK, '1');
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', 'false');
    el.setAttribute('aria-label', LABEL + ' · 打开简报助手');
    el.removeAttribute('target');
    el.removeAttribute('title');
    /* 原节点是 <a> 的话不能让它跳走。href 留着（删掉会让页面上 a[href] 那类
       选择器失效、颜色变淡），只把目标改成 #，点击我们自己拦。 */
    if (el.tagName === 'A') el.setAttribute('href', '#');
    el.style.cursor = 'pointer';
    return el;
  }

  /**
   * 换图标。**必须在节点插进文档之后调**——两步是分开的，原因只有一条：
   * `getComputedStyle` 与 `getClientRects` 对游离节点算不出真实值。
   * 克隆完立刻换图标的话，抄到的 margin 是空串、字号是 NaN，
   * 图标就会变成 16px 的一个"默认大小"，和旁边那两格对不齐。
   */
  function decorate(el) {
    const icon = findIcon(el);
    if (icon) icon.replaceWith(makeIcon(icon));
  }

  /** 三级降级里的最后一级：页面结构不认识了，至少留一个能点的东西 */
  function buildFallback() {
    const el = document.createElement('button');
    el.type = 'button';
    el.id = NAV_ID;
    el.setAttribute(MARK, 'fallback');
    el.setAttribute('aria-haspopup', 'dialog');
    el.setAttribute('aria-expanded', 'false');
    el.setAttribute('aria-label', LABEL + ' · 打开简报助手');

    /* 兜底按钮活在 light DOM 里，吃的是**站点的**样式表。
       后台类站点的全局规则（`button{width:100%}`、`button{height:auto}`、
       `*{box-sizing:border-box}`）足以把一颗胶囊撑成横贯整条底边的白条——
       用户看到的就是"页面上突然多出一大块，占住了"。
       所以先把继承与默认值全推平（all:initial），再把**决定大小与位置**的
       那几条用 !important 钉死：这是扩展自己画的东西，
       它的尺寸不该由别人的样式表决定。
       位置仍放右下角而不是右上角：右上角是站点的账号区，fixed 一定会压住它。 */
    el.style.setProperty('all', 'initial');
    const FIX = {
      position: 'fixed', right: '18px', bottom: '80px', top: 'auto', left: 'auto',
      'z-index': '2147483000',
      display: 'inline-flex', 'align-items': 'center', gap: '6px',
      width: 'auto', height: '32px', 'min-width': '0',
      'max-width': 'none', 'max-height': 'none',
      margin: '0', padding: '0 14px', 'box-sizing': 'border-box',
      border: '1px solid rgba(0,0,0,.12)', 'border-radius': '16px',
      background: '#fff', color: '#1f2329',
      font: '14px/1 system-ui,sans-serif', 'text-align': 'left', 'white-space': 'nowrap',
      cursor: 'pointer', 'box-shadow': '0 2px 8px rgba(0,0,0,.12)'
    };
    for (const k in FIX) el.style.setProperty(k, FIX[k], 'important');

    const ic = makeIcon(document.createElement('i'));
    /* makeIcon 写的是行内 1em/16px，站点一条 `svg{width:100%!important}` 就能顶掉，
       顶掉之后那颗图标会按容器宽高摊开——这就是"图标变得很大"的来路之一 */
    ic.style.setProperty('width', '16px', 'important');
    ic.style.setProperty('height', '16px', 'important');
    ic.style.setProperty('flex', 'none', 'important');
    el.appendChild(ic);
    el.appendChild(document.createTextNode(LABEL));
    return el;
  }

  /**
   * 挂载顶部入口。
   * @returns {{el:?HTMLElement, onClick:Function|null, setState:Function, setTip:Function,
   *            setActive:Function, setExpanded:Function, nudge:Function,
   *            rect:Function, isFallback:Function, retry:Function}}
   */
  HT.mountNav = function () {
    /* 先拿一个**没有插进页面**的兜底节点占位。
       为什么不让 el 初始为 null：面板在同一帧里就要拿它做
       `HT.inPath(e, nav.el)`、`nav.el.focus()`、`nav.el.setAttribute(...)`，
       而入口的注入是异步的（导航可能还没渲染完，要重试十几秒）。
       el 为 null 的那段时间里，任何一次点击外面都要先判断一次 null——
       与其散着判断，不如让"没有入口"这件事退化成一个不在文档里的按钮。 */
    let el = buildFallback();
    let kind = '';            // '待办' / '信息' / 'fallback' / 'login'
    let tries = 0;
    let timer = null;
    let obsTimer = null;
    let loginTimer = null;    // 登录页上的"回来看一眼"
    let busy = false;         // 防重入：定时重试与 MutationObserver 可能同时叫醒 ensure
    let state = 'checking';
    let tipOverride = '';

    const api = {
      el: el,
      onClick: null,
      setState,
      setTip,
      setActive,
      setExpanded,
      nudge,
      rect,
      isFallback: () => kind === 'fallback',
      retry: () => ensure(true)
    };

    /* 入口的读屏名是固定的「数据 · 打开文稿助手」，不随取数状态变。
       它是导航项，不是状态灯——把"未到截点""查询中"念进导航栏，
       读屏用户每按一次 Tab 就被灌一句与本页无关的话。状态在面板标题栏里说。 */
    function refreshTip() {
      if (!el) return;
      el.setAttribute('aria-label', LABEL + ' · ' + (tipOverride || '打开简报助手'));
    }

    /* 入口不显示取数状态：它是导航项，和「待办」「信息」长一样是唯一要求。
       状态值仍然记在元素上，诊断与预览要靠它判断现在挂的是哪一态。 */
    function setState(s) {
      state = (HT.UI_STATE && HT.UI_STATE[s]) ? s : 'checking';
      if (el) el.setAttribute('data-ht-state', state);
      refreshTip();
    }

    function setTip(t) {
      tipOverride = t || '';
      refreshTip();
    }

    /** 面板开着时给入口一个"选中"标记。不隐藏它——藏在导航栏里会让「信息」
        整个左移一格，看起来像导航抖了一下。 */
    function setActive(on) {
      if (!el) return;
      el.setAttribute('aria-expanded', on ? 'true' : 'false');
      if (on) el.setAttribute('data-ht-on', '1');
      else el.removeAttribute('data-ht-on');
    }

    function setExpanded(on) {
      if (el) el.setAttribute('aria-expanded', on ? 'true' : 'false');
    }

    /** 未登录被点：一次 320ms 的左右轻晃，说明"点了，但还不可以用" */
    function nudge() {
      if (!el || !el.animate || (HT.prefersReduced && HT.prefersReduced())) return;
      try {
        el.animate([
          { transform: 'translateX(0)' },
          { transform: 'translateX(-3px)' },
          { transform: 'translateX(3px)' },
          { transform: 'translateX(0)' }
        ], { duration: 320, easing: 'ease-out' });
      } catch (e) { }
    }

    /** 入口在视口里的矩形。面板默认落在它正下方——这是"跟着入口走"的唯一真相 */
    function rect() {
      try { return (el && el.isConnected) ? el.getBoundingClientRect() : null; } catch (e) { return null; }
    }

    /**
     * 点击处理**不挂在节点上，挂在文档上按标记委托**。
     *
     * 起因是一次实测：点的位置明明是「数据」，只有一圈焦点环，面板不出来，
     * 站点还弹了「未知错误」。查下来页面上有**两颗**长得一样的入口——
     * 站点重渲染导航时会把整块 header 用快照重建（innerHTML / 模板复刻），
     * 我们插进去的那一项被一起复刻：属性都还在，**`addEventListener` 不跟着走**。
     * 复刻品排在后面、压在上面，人点的正是它，于是"点了没反应"。
     *
     * 所以判据从"这个节点上有没有我的监听"换成"这个节点带不带我的标记"：
     * 只要它还带着 `data-ht-nav`（属性会跟着复刻，监听不会），就归我们处理。
     * 这也顺带兜住"入口被站点搬去另一个容器"这类情况——搬节点同样会丢监听。
     */
    let wired = false;
    let tookByRect = false;   // 是否曾经靠"位置叠合"接管过点击（只记一次，别刷日志）
    function wire() {
      if (wired) return;
      wired = true;
      const MARKED = '[' + MARK + ']';

      /**
       * 这一下算不算点在我们入口上。
       *
       * 两道判据，缺一不可：
       *   1. 带标记 —— 复刻品属性会跟着走，靠它就能认回来；
       *   2. **位置叠合** —— 现场实测过一颗连属性都没有的孪生「数据」：它压在上面，
       *      点下去只有焦点环、面板不动，站点还弹「未知错误」。这种节点我们无从
       *      识别（没有标记、class 也是站点的），但它和我们的入口占了同一格。
       *      两个矩形交叠过半，就当是点在这个位置上的「数据」——那一格上除了它
       *      没有别的东西，接管不会误伤「待办」「消息」（它们与我们只是相邻，
       *      矩形不相交）。
       *
       * ── 取 target 的方式（1.12.2 修的回归）──────────────────────
       * 传事件、不传 `e.target`。原因：面板装在我们自己的影子根里（与入口不同层），
       * 事件冒到 document 时 **`e.target` 已被重定向成宿主 `#ht-root`**，
       * 而宿主是 `position:fixed;inset:0` 的全屏容器——拿它去和第 2 条判据比矩形，
       * 它必然和入口「叠合过半」，于是**面板里每一次点击都被判成点了入口**：
       * 捕获阶段先 `stopPropagation` 把按钮自己的处理吃掉，再 `api.onClick()`
       * 把面板收起。使用者的观感就是「随便点个按钮就闪退」。
       *
       * 所以改成：`composedPath()[0]` 才是真正被点的那个节点（复刻品照样认得出），
       * 并且路径里一旦出现宿主，就说明事件来自我们自己的界面，一律不算入口点击。
       */
      const take = e => {
        const path = (e && e.composedPath) ? e.composedPath() : [];
        const t = path[0] || (e && e.target);
        if (!t || !t.closest) return false;
        /* 来自面板（或入口自己的提示气泡）的点击：路径里会出现宿主。
           宿主是**面板那一段**造的，本段看不到它——所以走 HT 上的共享句柄，
           而且**取不到就跳过这条判据，绝不抛错**：
           （1.12.2）直接写了 `host`，两段不是同一作用域，于是每次点击都
           ReferenceError——监听器整条哑掉，图标点了没反应，一句提示都没有。
           宁可少一道判据（退化成"面板内点击被当成点入口"），也不能让入口死掉。 */
        const our = HT.__host;
        if (our) { for (let i = 0; i < path.length; i++) if (path[i] === our) return false; }
        if (t.closest(MARKED)) return true;
        try {
          if (!el || !el.isConnected) return false;
          const a = el.getBoundingClientRect();
          const b = t.getBoundingClientRect();
          if (!a.width || !a.height || !b.width || !b.height) return false;
          const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (w <= 0 || h <= 0) return false;
          const small = Math.min(a.width * a.height, b.width * b.height);
          if (w * h < small * 0.5) return false;
          /* 命中一次就记一笔：下回有人报「点了没反应」，日志里能直接看出
             是走到了这条兜底（说明站点又在那儿生了一颗不带属性的孪生） */
          if (!tookByRect) { tookByRect = true; note('dup-hit'); }
          return true;
        } catch (e2) { return false; }
      };

      /* 捕获阶段全拦：站点的点击多半挂在上层容器的委托上，不拦就会顺带触发待办 */
      ['pointerdown', 'pointerup', 'mousedown', 'mouseup'].forEach(t => {
        document.addEventListener(t, e => { if (take(e)) e.stopPropagation(); }, true);
      });
      document.addEventListener('click', e => {
        if (!take(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (api.onClick) api.onClick();
      }, true);
      /* 这里原本还挂了一条 document 级 keydown，把 Enter / 空格也当成"点了入口"：
         键盘事件没有坐标，判据只能退回"矩形叠合"，而焦点落在 body 或某个大容器上时，
         它们的矩形必然覆盖入口——于是页面上按空格/回车会被我们接走，
         与站点的表单、按钮冲突（2026-12-07 用户反馈"快捷键冲突"）。
         删掉它不影响键盘可用性：入口是真 `<button>`，聚焦后按 Enter/空格浏览器
         会派发一次 click，仍然走上面这条委托（它先认 `data-ht-nav` 标记）。 */
      document.addEventListener('auxclick', e => { if (take(e)) e.stopPropagation(); }, true);
    }

    function note(fact) {
      try {
        HT.obs.note({ code: 'NAV-INJECT', mod: 'nav', fact: fact });
      } catch (e) { }
    }

    /**
     * 登录页上的状态：**一个节点都不挂**，只留一个"过一会儿回来看一眼"的定时器。
     *
     * 为什么不是"降级"：降级的前提是"这个页面本来该有入口，只是没认出来"。
     * 登录页不是——它没有待办也没有数据，挂上去的入口每个动作都走不通，
     * 而兜底那颗是 fixed 的，会正正浮在登录表单旁边。
     * 登录完成之后 URL 会变、导航会出现，那时 ensure(true) 自己就把它装上了，
     * 不需要用户刷新（这和面板的登录轮询是同一个承诺）。
     */
    function park() {
      const first = kind !== 'login';
      kind = 'login';
      clearTimeout(timer);
      timer = null;
      if (el && el.parentNode) { try { el.parentNode.removeChild(el); } catch (e) { } }
      /* el 不清空：面板在同一帧里可能正拿着它做 focus / setAttribute。
         让它继续是那个"不在文档里、点不到的按钮"最省事，rect() 会返回 null。 */
      el.setAttribute('aria-expanded', 'false');
      el.removeAttribute('data-ht-on');
      if (first) note('login-skip');
      clearTimeout(loginTimer);
      loginTimer = setTimeout(() => ensure(true), LOGIN_MS);
    }

    /**
     * 注入 / 重新注入。
     * @param {boolean} [force] 强制重建（站点把节点留在原地但改了内容时要走这条）
     */
    function ensure(force) {
      clearTimeout(timer);
      timer = null;
      if (busy) return false;
      if (el && el.isConnected && !force) return true;
      busy = true;
      try {
        clearTimeout(loginTimer);
        loginTimer = null;

        /* 登录页先判，连那 12 秒重试都不做：重试是为了等 Vue 把导航渲染出来，
           登录页再怎么等也不会有导航 */
        if (isLoginPage()) { park(); return false; }

        const hit = pickSource();
        let node = null;
        let big = false;
        if (hit) {
          node = buildFrom(hit.item, hit.word);
          if (node && hit.item.parentElement) {
            hit.item.parentElement.insertBefore(node, hit.item);
            decorate(node);         // 插进文档之后才换图标，见函数注释
            /* 图标换完再对间距：两者都要 getComputedStyle，都得在文档里 */
            const gd = alignGap(node, hit.item);
            if (gd) note('gap=' + gd);
            if (oversized(node)) {
              /* 爬错层：克隆到的不是"一个导航项"，而是整块头部/卡片。
                 撤掉重来——宁可退回兜底胶囊，也不要让一大块东西糊在页面上。 */
              try { node.remove(); } catch (e) { }
              node = null;
              big = true;
              note('clone=too-big');
            } else {
              kind = hit.word;
            }
          } else {
            node = null;
          }
        }
        if (!node && !force) {
          /* 尺寸守门没过就别重试了：同样的 DOM 再量一次还是那么大，
             而每 400ms 克隆一整块头部的代价不低 */
          if (big) tries = RETRY_MAX;
          /* 页面还没渲染出导航（Vue 是异步挂载的）。先等，别急着兜底——
             兜底一旦挂上就是 fixed 的按钮，等真导航出现了还得撤，人会看到闪一下。 */
          if (tries < RETRY_MAX) {
            tries++;
            timer = setTimeout(() => ensure(false), RETRY_MS);
            return false;
          }
          node = buildFallback();
          /* 挂到 <html> 而不是 <body>：body 上常见一条 transform
             （为了开合成层随手写的 `translateZ(0)`）会把 fixed 的定位基准
             从视口换成 body 的包含块，此时 `right:18px` 不再按视口算——
             表现就是“兜底按钮跑到页面左下角去了”。 */
          (document.documentElement || document.body).appendChild(node);
          kind = 'fallback';
        }
        if (!node) return false;

        const prev = el;
        el = node;
        api.el = el;
        if (prev && prev !== el) { try { prev.remove(); } catch (e) { } }
        wire(el);
        /* 只留一颗。上面那条委托能救"被复刻出来的副本"，但两颗叠在同一格时，
           鼠标命中哪一颗、焦点环画在哪一颗上都不确定，留着只是给下一次
           "点了没反应"埋雷。删之前先确认自己这颗还在文档里——
           否则等于把唯一的入口也删掉，页面上就真的什么都没有了。 */
        try {
          if (el.isConnected) {
            const all = document.querySelectorAll('[' + MARK + ']');
            for (let i = 0; i < all.length; i++) {
              if (all[i] !== el) all[i].remove();
            }
          }
        } catch (e) { }
        el.setAttribute('data-ht-state', state);
        refreshTip();
        note(kind === 'fallback' ? ('fallback：' + (LAST_MISS || '未找到导航项')) : ('clone=' + kind));
        return true;
      } finally {
        busy = false;
      }
    }

    /* 站点重渲染（换路由、头部整块重建）会把我们插的节点带走。
       只在"找不到自己了"时才重建，绝大多数回调进来第一行就返回了。 */
    function watch() {
      try {
        const mo = new MutationObserver(() => {
          if (el && el.isConnected) return;
          clearTimeout(obsTimer);
          obsTimer = setTimeout(() => ensure(false), OBS_MS);
        });
        mo.observe(document.documentElement, { childList: true, subtree: true });
      } catch (e) { }
    }

    ensure(false);
    watch();

    return api;
  };
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * entry —— 入口：挂载宿主、注入样式、装配顶部入口与面板
 *
 * @layer  ui（表现层）
 * @file   原 src/ui/entry.js（0.22.0 并入 fab.js，1.7 随 fab.js 一起改名 nav.js）
 * @since  5.0.0
 *
 * 装配顺序不能改：先挂宿主与样式 → 顶部入口 → 面板（面板要拿入口句柄）→ 消息通道。
 * 样式没到位时宿主保持 visibility:hidden，避免"裸 DOM 闪一下"。
 *
 * 为什么要 Shadow DOM：目标站点的全局样式（button{} / *{} / .el-xxx）会污染面板，
 * 之前出现过按钮变方、字号被改小、行高错乱。挂进 ShadowRoot 后宿主 CSS 完全碰不到。
 * **入口是唯一例外**：它是页面顶部导航里的一项，必须吃站点的样式才叫"一样"，
 * 所以它活在 light DOM，不进 shadow（见本文件顶部第 1 条约束）。
 *
 * 宿主节点：position:fixed; inset:0; pointer-events:none; z-index 最高。
 *   · 不改变页面布局 → 不会把官网的表格挤歪
 *   · 不拦点击 → 空白处照常点官网
 *   · 子元素必须显式 pointer-events:auto（pointer-events 会继承，漏了就整块点不到）
 *
 * 样式注入优先级：页面内联副本（离线预览）→ fetch 扩展资源 + constructed stylesheet
 *   → <link> → 900ms 兜底显示。用 constructed stylesheet 是为了绕开宿主页 CSP 的
 *   style-src 限制，同时没有 FOUC。
 */
(function (g) {
  'use strict';
  const HT = g.__HT;
  if (!HT) {
    console.warn('[简报助手] 核心脚本未加载，UI 跳过挂载');
    return;
  }
  if (g.__HT_UI__) return;
  g.__HT_UI__ = true;

  /**
   * 依赖自检。
   *
   * content script 没有模块系统，二十来个文件靠 manifest.json 的数组顺序串联，
   * 用 window.__HT 共享。顺序一旦写错（把 report.js 挪到 fields.js 前面之类），
   * 后面的文件读到 undefined，表现是某个功能莫名其妙不工作，而且不报错。
   * 所以在挂载前先点一遍名：缺哪个、去改哪个文件。
   */
  const depsOk = (function checkDeps() {
    const NEED = [
      'num', 'numOrNull', 'fmtTime', 'buildWindows', 'normalizeCfg', 'fetchReport', 'fetchDetail',
      'detailTruncText', 'DETAIL_MAX_PAGES', 'requestCount',
      'RELEASE', 'API', 'REPORT_COLS', 'FIRE_TYPES',
      'err', 'errInfo', 'errHTML', 'errFact', 'ERR_CARD',
      'assertReport', 'assertDetail', 'FIELD_GROUPS', 'FIELD_INDEX', 'AUTO', 'buildSegments',
      'attachPhrases', 'yoyWord', 'yoyDirWord', 'dirOf', 'yoyPlain',
      'parse', 'render', 'prune', 'chipLabel', 'buildChecks', 'run',
      'SETTINGS',
      'mountEditor',
      'mountSections',
      'mountFaq',
      'mountChecks',
      'geom',
      'mountNav', 'mountPanel', 'siteHider',
      'obs', 'diagText', 'copyText', 'flashBtn', 'obsRows', 'diagSend'
    ];
    const miss = NEED.filter(k => !HT[k]);
    if (!miss.length) return true;

    const text = `简报助手加载不全，缺少 ${miss.length} 个模块接口：${miss.join('、')}。`
      + '多半是 manifest.json 的 content_scripts.js 顺序与 debug/files.js 不一致。';
    console.error('[简报助手] ' + text);

    /* 面板这时候挂不出来，所以这条提示不能靠 Shadow DOM 的样式。
       硬编码颜色是有意的：这是"扩展自己坏了"的兜底，不能再去依赖 extension 自己的令牌。 */
    try {
      const box = document.createElement('div');
      box.textContent = text;
      box.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483647;'
        + 'max-width:420px;padding:10px 14px;border-radius:8px;background:#7f1d1d;color:#fff;'
        + 'font:13px/1.5 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)';
      document.body.appendChild(box);
    } catch (e) { }
    return false;
  })();

  /* 依赖不全就到此为止：**不装监听、不挂 UI**。
     以前这里只画一个红框就继续往下走，结果是半个面板在页面上跑——
     缺 mountChecks 就点不开校验，缺 run 就点生成没反应，而抛出来的错
     还会被 obs 当成业务错误上报，掩掉真正的原因。
     宁可什么都不挂，让人一眼看到那句"加载不全"，也不要挂一个坏掉的面板。 */
  if (!depsOk) return;
  if (['mountNav', 'mountPanel', 'siteHider'].some(k => !HT[k])) return;

  /* ── 同一个页面只允许挂一套（1.12.6）──────────────────────────────
     起因是一句中报：「1.12 之后的版本，点图标没反应」。
     实测：Chrome 157，扩展页里两张卡并存时（1.12.1 与 1.12.4）复现出来
     不是"没反应"，而是**两份同时在跑**：页面上两颗「数据」、两个全屏宿主、
     两套面板。点一下，两份都收到——document 捕获阶段各挂一份监听，
     各自 `stopPropagation` 后 toggle 自己的面板：一份开、一份关，
     叠在同一个位置上，肉眼看到的要么是"点了没反应"，要么是"刚开就没"。

     这是安装方式留下的坑：把新包解压到另一个文件夹再"加载已解压"，
     目录路径变了，浏览器就认为是另一个扩展（见 manifest 里的 key）。
     但**代码这边得认账**：页面上已经有一套时，第二套什么都不挂。

     判据只用 DOM。内容脚本各在各的隔离世界里，DOM 是共用的，
     所以这条判据跨扩展同样成立。**不抢、不删对方的节点**——
     删掉会让对方的 MutationObserver 立刻补回来，两份互相拆台比多一份更糟。
     让位的一方安静退出，并留一句人话告诉使用者该去删哪张卡。

     ── 判据必须窄到"只认我们自己造的东西"（1.12.7）──────────────
     上一版拿裸的 `[data-ht-nav]` 与 `#ht-root` 判，看着直白，实则赌
     "这两个名字在全网只有我们在用"。站点自己的组件只要恰好带一个同名属性，
     我们就会对着它让位——**表现和"没装扩展"一模一样**：没有入口、没有面板、
     没有报错，连一句诊断都没有（守卫在装 obs 之前就 return 了）。
     所以改成两条硬证据，缺一不可：
       ① 宿主里得有影子根里的面板——活的另一份才建得出来；
       ② 入口节点的标记值必须是 `1` / `fallback`，且带 `aria-haspopup="dialog"`
          ——这三样都是本文件写进去的字面量，页面上撞不齐。
     宁可让极少数"另一份刚挂一半"的场合漏判（后果是多一套 UI，看得见），
     也不要因为别人的一个属性把整个扩展判死（后果是静默消失，看不见）。 */
  const twinHost = document.getElementById('ht-root');
  const twinLive = !!(twinHost && twinHost.shadowRoot
    && twinHost.shadowRoot.getElementById('ht-panel'));
  const twinNav = document.querySelector('[data-ht-nav][aria-haspopup="dialog"]');
  if (twinLive || twinNav) {
    try {
      document.documentElement.setAttribute('data-ht-dup', (HT.RELEASE && HT.RELEASE.version) || '?');
    } catch (e) { }
    console.warn('[简报助手] 页面上已经有一份在运行（扩展页里装了两张卡？），这一份不挂载。');
    /* 这条提示不能挂在面板上——这一份根本没有面板。
       样式硬编码是有意的：它是"装错了"的兜底，不能依赖扩展自己的令牌。 */
    try {
      const box = document.createElement('div');
      box.textContent = '简报助手装了两份，页面上只会跑一份。'
        + '请到扩展页（chrome://extensions）删掉多余的那张卡，只留一张。';
      box.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483646;'
        + 'max-width:360px;padding:10px 14px;border-radius:8px;background:#7f1d1d;color:#fff;'
        + 'font:13px/1.6 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)';
      document.body.appendChild(box);
      setTimeout(() => { try { box.remove(); } catch (e) { } }, 12000);
    } catch (e) { }
    return;
  }

  /* 观测监听先装，再挂 UI。
     顺序有讲究：挂 UI 的过程本身就可能抛错（样式、宿主、面板装配），
     晚装一步，恰恰漏掉最想抓的那一类"扩展自己崩了"。
     Shadow DOM 不用单独装——它不是一个独立的 JS 上下文，同一个 realm，
     window 上的 error 事件照样能收到。 */
  try { if (HT.obs && HT.obs.install) HT.obs.install('content'); } catch (e) { }

  const host = document.createElement('div');
  host.id = 'ht-root';
  host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647;visibility:hidden';
  /* 入口那一段要回答"这一下是不是点在我们自己的界面上"，可它和这里**不是同一段
     作用域**，看不到这个变量。挂到 HT 上给它一个句柄——这层没有的话，入口段只能
     猜，而（1.12.2）猜的方式是直接写 `host`，每次点击都 ReferenceError。 */
  HT.__host = host;
  const shadow = host.attachShadow({ mode: 'open' });

  /* 入口句柄。样式加载是异步的，失败时需要用它把原因写到入口的提示里，
     而入口要到下面才挂 —— 所以留一个可写的引用，不用提前读 nav。 */
  let navApi = null;

  (function loadStyles() {
    let shown = false;
    /* 字体和样式一起等。字体比样式晚到的话，面板已经露着，换字体那一下字宽
       变化会让整段文字挪一次。最多等 400ms：拿不到就按系统字体露出来，
       反正在 --ht-font 后面接着一串退路，不能为了观感把面板扣住。 */
    const fontReady = (() => {
      try { return HT.loadFont(); } catch (e) { return Promise.resolve(false); }
    })();
    const show = () => {
      if (shown) return;
      shown = true;
      const reveal = () => {
        host.style.visibility = '';
        host.classList.add('ht-ready');
      };
      /* 两个分支都给：`shown` 一旦置 true 就不会再进这个函数，
         所以这里漏掉一条，宿主就可能永远停在 visibility:hidden 上——
         入口在 light DOM 里照样能点、能亮，面板却一次都看不见。 */
      Promise.race([fontReady.catch(() => false), new Promise(r => setTimeout(r, 400))])
        .then(reveal, reveal);
    };
    const adopt = css => {
      try {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        shadow.adoptedStyleSheets = [sheet];
      } catch (e) {
        const st = document.createElement('style');
        st.textContent = css;
        shadow.appendChild(st);
      }
    };
    /* ── 加载协调（1.12.3）────────────────────────────────────────────
       以前这里有两条**互不设防**的触发路径：900ms 定时器补一条 <link>，
       `fetch` 失败的分支再补一条。两条都失败时留下两个 <link>、两条诊断，
       一次页面加载看起来像两次独立故障——线上那 14 条 CSS-FAIL 全是这么来的，
       一半是同一个失败被记了两遍，**靠条数判断"出过几次事"会直接判错**。

       现在收口成一个状态机，同一时刻只允许一次在途尝试：
         idle ──发起──> loading ──load──> ok
                          └──error──> 还有次数就再试一次，否则 failed
       `ok` / `failed` 都是终态：到了就不再发起，也不会再记第二条。 */
    let cssState = 'idle';   // idle | loading | ok | failed
    let cssTries = 0;
    let cssLink = null;
    /* fetch 那条通道怎么结束的。两条通道的失败含义完全不同：
       fetch 失败＝扩展资源在这个文档里根本取不到；只有 <link> 失败＝
       样式被页面策略挡了（构造式样式表那条路没受限）。不分开记，
       拿到日志也判断不了该改哪一条。 */
    let cssFetch = 'pending';   // pending | ok | fail
    const CSS_TRIES = 2;
    /* 重试前错开一拍：冷启动的登录页最常见的成因是"样式表还没进缓存"，
       隔一会儿再拉通常就成了；隔太久使用者已经看到那句提示了。 */
    const CSS_RETRY_MS = 400;
    const cssT0 = Date.now();

    /* 摘掉在途的 <link>：留着它不会自己好转，反而会挡住下一次尝试 */
    const dropLink = () => {
      if (!cssLink) return;
      try { cssLink.remove(); } catch (e) { }
      cssLink = null;
    };

    /* 出问题时只知道"没加载上"判断不了原因：文档还在 loading、宿主已被站点换掉、
       页面在后台，这三种的处理方式完全不同。把现场一并记进诊断。 */
    const cssWhere = () => 'readyState=' + (document.readyState || '?') +
      ' host=' + (host.isConnected ? 'in' : 'out') +
      ' page=' + (document.hidden ? 'hidden' : 'visible') +
      ' fetch=' + cssFetch +
      ' try=' + cssTries;

    const giveUp = () => {
      if (cssState === 'failed') return;   /* 一次加载只记一条 */
      cssState = 'failed';
      dropLink();
      /* 样式彻底拿不到：**不要露出裸 DOM**（见下面那段注释），
         记一条诊断，把原因写到入口的提示里，页面保持干净 */
      try { HT.obs.note({ code: 'CSS-FAIL', mod: 'nav', fact: 'panel.css 未能加载｜' + cssWhere() }); } catch (e) { }
      try { if (navApi) navApi.setTip('面板样式没加载成功，重新加载扩展试试'); } catch (e) { }
      /* 宿主整个摘掉（2026-12-06）：以前只"不 show"，宿主还挂在页面上，
         扩展被卸载/目录被删后上下文失效，裸 DOM 里的 SVG 图标会按默认尺寸
         摊开成几个大黑块——用户看到的就是"页面上多了一大片阴影"。 */
      try { host.remove(); } catch (e) { }
    };

    /* 补一条 <link>。返回 false 表示这一下没发起尝试（已有终态或已在途）——
       两个调用点据此天然去重，不用各自再算一遍该不该跳过。 */
    const viaLink = () => {
      if (cssState !== 'idle') return false;
      cssTries++;
      cssState = 'loading';
      const l = document.createElement('link');
      cssLink = l;
      l.rel = 'stylesheet';
      l.href = href;
      /* 只认自己这一条的事件：fetch 抢在前面成功时会把这条摘掉，
         摘掉之后仍可能冒出一次 error，那时状态已经不是 loading 了 */
      l.addEventListener('load', () => {
        if (cssState !== 'loading' || cssLink !== l) return;
        /* 第二次才成：说明第一次是"抓早了"。记下来，这条能回答
           "冷启动那 900ms 到底够不够"，否则每一版都只能靠猜。 */
        if (cssTries > 1) {
          try { HT.obs.note({ code: 'CSS-RETRY', mod: 'nav', kind: 'perf', dur: Date.now() - cssT0, fact: 'panel.css 第 ' + cssTries + ' 次才加载成功' }); } catch (e) { }
        }
        cssState = 'ok';
        cssLink = null;
        show();
      });
      l.addEventListener('error', () => {
        if (cssState !== 'loading' || cssLink !== l) return;
        dropLink();
        cssState = 'idle';
        if (cssTries < CSS_TRIES) { setTimeout(viaLink, CSS_RETRY_MS); return; }
        giveUp();
      });
      shadow.appendChild(l);
      return true;
    };

    const inline = document.getElementById('ht-css-inline');
    if (inline && inline.textContent) { adopt(inline.textContent); show(); return; }

    /* 扩展上下文可能已经失效：目录被删、扩展被停用/卸载后，已经注入的这段
       脚本还在跑，但 `chrome.runtime.getURL` 会直接抛错。这时唯一正确的做法
       是**什么都别画**——没有样式表，面板里的 SVG 会按默认尺寸摊开成黑块。 */
    const ctxAlive = () => {
      try { return !!(g.chrome && g.chrome.runtime && g.chrome.runtime.id); } catch (e) { return false; }
    };
    if (!ctxAlive()) { try { host.remove(); } catch (e) { } return; }

    const href = g.__HT_CSS_HREF || (() => {
      try { return g.chrome.runtime.getURL('panel.css'); } catch (e) { return ''; }
    })();
    /* 拿不到地址不是"可以裸奔"，是"这条链路断了"：以前这里 show()，
       于是页面上留下没有样式的面板（2026-12-06 用户实测的巨大黑块）。 */
    if (!href) { giveUp(); return; }

    /* 这里以前是「900ms 一到就 show」——样式没到也把宿主露出来。
       后果是**裸 DOM 铺在页面上**：面板里所有图标都是 `<svg viewBox="0 0 24 24">`，
       尺寸全靠 CSS 的 `.ht-ico svg` 给，没有 CSS 时 SVG 会按默认尺寸摊开
       （宽 100%/300px 级别），一屏文字外加几个巨大图标，看着就像"扩展占住了整页"。
       冷启动的页面（登录页最典型：新开标签、样式表还没进缓存）恰好卡在这 900ms 上。
       改成：样式没到就补一条 <link>，load 了才显；彻底失败就保持隐藏并记诊断。
       入口在 light DOM 里，不受这条影响，扩展不会因此"什么都不做"。 */
    /* 两条通道并行，共用上面那个状态机：
       - fetch 拿到文本 → 直接采纳（构造式样式表，不占 <link>、不闪）；
       - fetch 失败 → 交给 viaLink 补一条 <link>，由它决定还试不试；
       - 900ms 还没成 → 也补一条 <link>（这时 fetch 多半卡住了）。
       两个调用点都走 viaLink，状态不是 idle 时它自己会让开——重复发起
       正是（1.12.1）那种「一次加载两条 CSS-FAIL」的来源。 */
    setTimeout(() => { if (!shown) viaLink(); }, HT.UI_MS.cssWait);
    try {
      fetch(href)
        .then(r => (r.ok ? r.text() : Promise.reject(new Error('css ' + r.status))))
        .then(css => {
          if (cssState === 'failed') return;   /* 已经放弃过，别悄悄翻回来 */
          cssFetch = 'ok';
          adopt(css);
          cssState = 'ok';
          dropLink();                          /* 在途的 <link> 此时是多余的 */
          show();
        })
        .catch(() => { cssFetch = 'fail'; if (!shown) viaLink(); });
    } catch (e) {
      cssFetch = 'fail';
      viaLink();
    }
  })();

  document.body.appendChild(host);

  /* SPA 兜底：站点换路由时若整块替换了 body，宿主节点会跟着消失，
     而 content script 不会重跑——面板就再也不回来了，且没有任何报错。
     只在"路由变了 / 页面回到前台"这两种时刻查一次 isConnected，不做轮询：
     站点是 Vue 路由，popstate/hashchange 一定会有一次。 */
  const reattach = () => {
    try {
      if (host.isConnected) return;
      (document.body || document.documentElement).appendChild(host);
    } catch (e) { }
  };
  g.addEventListener('popstate', reattach);
  g.addEventListener('hashchange', reattach);
  /* 从 BFCache 回来（后退 / 重新登录后回到这一页）时整棵文档是旧快照，
     宿主要是被换过，只有这个事件会响 */
  g.addEventListener('pageshow', reattach);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reattach(); });

  /* 站点重建 body、首屏骨架被替换、登录后整块重挂，都可能把宿主一起删掉。
     入口长在站点导航里，nav 的 watch 会把它重建回来；而这一块 shadow 没有
     别的看护人——现象就是**点图标，图标亮了，面板永远不出来**，反复点也没用，
     因为每次都作用在一个已经脱离文档的节点上。

     为什么不能只靠上面三个事件：Vue 路由用的是 pushState，**不触发 popstate**，
     一条都不响。所以用 MutationObserver 盯 childList，回调第一行只做一次
     isConnected，绝大多数变更的代价就是这一次判断。 */
  try {
    let reTimer = 0;
    new MutationObserver(() => {
      if (host.isConnected) return;
      clearTimeout(reTimer);
      reTimer = setTimeout(reattach, 300);
    }).observe(document.documentElement, { childList: true, subtree: true });
  } catch (e) { }

  /**
   * 打开面板前把界面确认一遍。与 reattach 分开是**故意的**：
   *
   * reattach 只补挂节点，不动 visibility——样式没到就露出裸 DOM 是明确不要的
   * （见 loadStyles 里那段注释）。但"人已经点了、却什么都没看见"比裸 DOM 更糟，
   * 所以点击这条路上额外清一次 visibility：真到了这一步，宁可难看，也要能用。
   */
  const ensureUI = () => {
    reattach();
    try { if (host.style.visibility) host.style.visibility = ''; } catch (e) { }
  };
  HT.ensureUI = ensureUI;

  const nav = HT.mountNav();
  navApi = nav;
  /* 面板装配失败不该让整个扩展变砖：入口已经挂上了，obs 也装好了，
     至少还能上报一条 UI-MOUNT，并把"打不开"写在入口的提示里。
     以前这里是裸调用——标记里漏一个 id，抛出的错误会连带丢掉入口与后续接线，
     而人看到的现象只是"图标在、点了没反应"，什么线索都没有。 */
  let panel = null;
  try {
    panel = HT.mountPanel(shadow, nav);
  } catch (e) {
    try {
      HT.obs.note({
        code: 'UI-MOUNT', mod: 'nav',
        fact: String((e && e.message) || e).slice(0, 120)
      });
    } catch (e2) { }
    try {
      nav.el.setAttribute('aria-disabled', 'true');
      nav.setTip('面板没有装配成功，请重新加载扩展');
    } catch (e3) { }
  }

  /* 设置页「在页面上点选」→ 这里进入点选模式，把选择器回传。
     必须是异步响应，所以返回 true 让消息通道保持打开。 */
  try {
    g.chrome.runtime.onMessage.addListener((msg, sender, respond) => {
      if (!msg || msg.type !== 'pickSiteFab') return;
      HT.siteHider.pick().then(sel => {
        /* 点完就把浮标藏掉，用户立刻能看到效果 */
        if (sel) HT.siteHider.setCfg({ hideSiteFab: true, siteFabSelectors: sel });
        respond({ ok: !!sel, selector: sel || '' });
      });
      return true;
    });
  } catch (e) { }

  /* 预览生成器（预览生成器）要拿宿主与面板做截图与状态注入。
     挂在 HT 上而不是 window 上：HT 是本项目约定的模块命名空间，
     再多一个 window.__HT_UI 只是让"有哪些全局"这件事没法一次说清。

     **必须合并，不能整份替换**：panel.js 已经把 `api`（open / debugBusy /
     debugPin / debugFaq）挂在 HT.__debug 上了，而 nav.js 是最后加载的一个，
     直接赋值会把那一半抹掉——预览页 ?gen=1 会当场报 "reading 'open'"，
     而正常使用看不出来（面板照开，因为 open 走的是入口的点击）。 */
  HT.__debug = Object.assign(HT.__debug || {}, {
    host, shadow, nav, panel, hider: HT.siteHider
  });
})(window);
