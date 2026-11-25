/**
 * src/ui/uikit.js —— 五颗控件的几何与动作（1.12.16）
 *
 * @layer  ui（表现层）
 * @file   src/ui/uikit.js
 * @since  1.12.16
 *
 * 为什么单独一个文件：
 *   1.12.16 给设置页加了「界面」这一组，把五颗控件的手感做成了参数——
 *   分类树（branched menu）、导出菜单（glide select）、长按按钮
 *   （hold button）、日 / 周开关（rubber segment）、查询图标（status mark）。
 *   参数存在配置里，落成 CSS 变量；但其中两件事**不是**改变量就能做到的：
 *     · 查询图标的分段数、弧长要重画 SVG（几何是算出来的）；
 *     · 长按按钮要在按住的那几百毫秒里逐帧推液面（rAF）。
 *   这两件加上"把参数落成 CSS 变量"放在一起，就是一个很小的 kit。
 *   塞进 panel.js 会让那个已经 2000 行的文件再多两类职责，
 *   塞进 settings.js 则位置不对——面板标题栏也要用。
 *
 * 边界：这里**不做布局**，只把参数写成 CSS 变量；谁长什么样仍然在 panel.css。
 * 唯一自己画的东西是那个 SVG（因为圆的半径由线宽与分段数决定）。
 */
(function (g) {
  'use strict';
  const HT = (g.__HT = g.__HT || {});

  const px = n => (Math.round(Number(n) * 100) / 100) + 'px';
  const ms = n => Math.round(Number(n)) + 'ms';
  const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

  /* ── 分类树（设置页左侧）─────────────────────────────────
     四个几何参数直接进 CSS：行高、主干位置、转折圆角、线宽、字号。
     CSS 里那几段线全用这几个变量算，改一个数整棵树跟着变。 */
  function applyNav(el, nav) {
    if (!el || !nav) return;
    el.style.setProperty('--stn-row', px(nav.rowHeight));
    el.style.setProperty('--stn-trunk', px(nav.trunk));
    el.style.setProperty('--stn-r', px(nav.radius));
    el.style.setProperty('--stn-lw', px(nav.lineWidth));
    el.style.setProperty('--stn-fs', px(nav.fontSize));
  }

  /* ── 标题栏三颗 + 长按按钮 ────────────────────────────────
     全部落成 CSS 变量，挂在 #ht-panel 上（长按按钮在设置浮层里，
     也在 #ht-panel 之内；独立设置页则挂在 .st-body 上，由 settings.js 调）。
     时长也走变量：CSS 的 transition / animation 直接吃 var()，
     JS 里的动画则读 getComputedStyle 拿同一个值——只有一份。 */
  function applyUi(el, ui) {
    if (!el || !ui) return;
    const m = ui.menu || {}, s = ui.seg || {}, k = ui.mark || {};
    el.style.setProperty('--ui-menu-r', px(m.radius));
    el.style.setProperty('--ui-menu-w', px(m.menuWidth));
    el.style.setProperty('--ui-menu-row', px(m.rowHeight));
    el.style.setProperty('--ui-menu-glide', ms(m.glideDuration));
    el.style.setProperty('--ui-menu-pop', ms(m.popDuration));
    el.style.setProperty('--ui-seg-h', px(s.size));
    el.style.setProperty('--ui-seg-r', px(s.radius));
    el.style.setProperty('--ui-seg-in', px(s.inset));
    el.style.setProperty('--ui-seg-stretch', String(s.stretch));
    el.style.setProperty('--ui-seg-squash', px(s.squash));
    el.style.setProperty('--ui-seg-speed', String(s.speed));
    el.style.setProperty('--ui-mark-size', px(k.size));
    el.style.setProperty('--ui-mark-sw', String(k.strokeWidth));
    el.style.setProperty('--ui-mark-spin', ms(k.spinDuration));
    el.style.setProperty('--ui-mark-draw', ms(k.drawDuration));
  }

  /**
   * 查询图标。状态标记（status-mark）的几何：
   *   静止  一整圈（dashes = 1）或一圈刻度（dashes > 1）
   *   查询中 一道占 arcLength 的弧，转起来
   *   完成 / 出错  圈里画对勾 / 叉，按 drawDuration 描出来
   *
   * 为什么分段数默认是 1（整圈）而不是示例里的 8：
   * （1.12.16）定过"静止必须是满圈"——缺口静止时会被读成"加载到一半"。
   * 想要刻度圈就把 1 调大，那是可配置项，不是默认值。
   *
   * 对勾与叉用 pathLength="1"：把两条路径归一化成 0..1，
   * 描线动画就不必去量真实长度（量长度要 getTotalLength，SVG 还不在文档里）。
   */
  function markSvg(mk) {
    const k = mk || {};
    const sw = clamp(Number(k.strokeWidth) || 2, 1, 3.4);
    const r = 9.4 - sw / 2;
    const C = 2 * Math.PI * r;
    const n = clamp(Math.round(Number(k.dashes) || 1), 1, 16);
    let dash = C.toFixed(2) + ' 0';
    if (n > 1) {
      const each = C / n;
      const on = each * 0.62;
      dash = on.toFixed(2) + ' ' + (each - on).toFixed(2);
    }
    const arc = clamp(Number(k.arcLength) || 0.68, 0.15, 0.95) * C;
    const fo = clamp(Number(k.fillOpacity) || 0, 0, 0.3);
    return '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" class="ht-mark">' +
      '<circle class="mk-wash" cx="12" cy="12" r="' + (r - sw).toFixed(2) +
      '" style="fill-opacity:' + fo + '"></circle>' +
      '<circle class="mk-ring" cx="12" cy="12" r="' + r.toFixed(2) + '" stroke-width="' + sw +
      '" stroke-dasharray="' + dash + '"></circle>' +
      '<circle class="mk-arc" cx="12" cy="12" r="' + r.toFixed(2) + '" stroke-width="' + sw +
      '" stroke-dasharray="' + arc.toFixed(2) + ' ' + (C - arc).toFixed(2) + '"></circle>' +
      '<path class="mk-ck" d="M7.2 12.5l3.1 3.2 6.5-7" pathLength="1" stroke-width="' + sw + '"></path>' +
      '<path class="mk-x" d="M9.2 9.2l5.6 5.6M14.8 9.2l-5.6 5.6" pathLength="1" stroke-width="' + sw + '"></path>' +
      '</svg>';
  }

  /* ── 长按按钮 ───────────────────────────────────────────
     按住 → 液面从左边匀速推满（holdTime）→ 触发一次；
     松手 → 沿 releaseTime 退回；完成后停 resetAfter 再复位。

     为什么是"按住"而不是"再弹一个 confirm"：恢复默认一步清掉模板、区县与所有
     偏好，没有撤销。弹框的确认可以闭着眼连点两下过去，按满 0.9 秒不行。
     键盘可达：聚焦后按住 Enter / 空格同样算按住（keyup 视为松手）。 */
  function hold(el, o) {
    if (!el) return el;
    const opt = el.__holdOpt || (el.__holdOpt = {});
    Object.assign(opt, o || {});
    el.style.setProperty('--hold-r', px(opt.radius == null ? 7 : opt.radius));
    el.style.setProperty('--hold-scale', String(opt.pressScale == null ? 0.965 : opt.pressScale));
    el.style.setProperty('--hold-amp', px(opt.waveAmplitude == null ? 4 : opt.waveAmplitude));
    el.style.setProperty('--hold-release', ms(opt.releaseTime == null ? 180 : opt.releaseTime));
    el.classList.toggle('no-wave', opt.wave === false);
    /* 悬停说明跟着时长走：写死"1 秒"而实际配成 2 秒，等于骗人 */
    el.title = '按住不放 ' + (Number(opt.holdTime || 900) / 1000).toFixed(1).replace(/\.0$/, '') + ' 秒确认';

    if (el.__holdBound) return el;
    el.__holdBound = true;

    let raf = 0;
    let t0 = 0;
    let done = false;
    let timer = 0;

    const label = () => el.querySelector('.st-hold-t');
    const p = v => el.style.setProperty('--hold-p', String(Math.round(v * 1000) / 1000));

    function stopRaf() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    }

    function finish() {
      stopRaf();
      done = true;
      p(1);
      el.classList.remove('is-holding');
      el.classList.add('is-done');
      el.setAttribute('data-hold-done', '1');
      const t = label();
      if (t) t.textContent = opt.doneLabel || '已完成';
      if (typeof opt.onHold === 'function') opt.onHold();
      const wait = Number(opt.resetAfter);
      if (wait > 0) timer = setTimeout(restore, wait);
    }

    function restore() {
      clearTimeout(timer);
      timer = 0;
      done = false;
      el.classList.remove('is-done', 'is-holding');
      el.removeAttribute('data-hold-done');
      const t = label();
      if (t) t.textContent = opt.label || '恢复默认';
      /* 液面退回：加 is-releasing 才允许 transition（按住期间必须逐帧、不能有缓动） */
      el.classList.add('is-releasing');
      p(0);
      setTimeout(() => el.classList.remove('is-releasing'), Number(opt.releaseTime) || 180);
    }

    function step() {
      const ms0 = Math.max(120, Number(opt.holdTime) || 900);
      const v = Math.min(1, (performance.now() - t0) / ms0);
      p(v);
      if (v >= 1) { finish(); return; }
      raf = requestAnimationFrame(step);
    }

    function start(e) {
      if (done) return;
      if (e && e.button != null && e.button !== 0) return;
      clearTimeout(timer);
      el.classList.remove('is-releasing');
      el.classList.add('is-holding');
      if (e && el.setPointerCapture && e.pointerId != null) {
        try { el.setPointerCapture(e.pointerId); } catch (err) { /* 拿不到捕获也能按完 */ }
      }
      t0 = performance.now();
      p(0);
      raf = requestAnimationFrame(step);
    }

    function release() {
      if (done || !el.classList.contains('is-holding')) return;
      stopRaf();
      el.classList.remove('is-holding');
      el.classList.add('is-releasing');
      p(0);
      setTimeout(() => el.classList.remove('is-releasing'), Number(opt.releaseTime) || 180);
    }

    el.addEventListener('pointerdown', start);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', release);
    el.addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (!el.classList.contains('is-holding')) start(null);
    });
    el.addEventListener('keyup', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      release();
    });
    el.addEventListener('blur', release);
    /* 完成之后再点一下不该又跑一遍：click 由 settings.js 的委托挡掉，
       这里只把"做完但还没复位"的那一下当作复位。 */
    el.addEventListener('click', e => {
      if (done) { e.preventDefault(); e.stopPropagation(); }
    });
    return el;
  }

  /* ── 分段开关的滑块 ────────────────────────────────────
     rubber segment 的动作：换项时滑块先横跨新旧两格（stretch），
     末端越过目标一点点（squash）再弹回。参数在 CSS 变量里，
     这里只在换项那一刻读一次——这样改设置不需要重绑事件。 */
  function glideThumb(box, thumb, toEl, animate) {
    if (!box || !thumb || !toEl) return;
    const br = box.getBoundingClientRect();
    const tr = toEl.getBoundingClientRect();
    if (!br.width || !tr.width) return;
    const target = {
      x: tr.left - br.left,
      y: tr.top - br.top,
      w: tr.width,
      h: tr.height
    };
    const cs = g.getComputedStyle ? g.getComputedStyle(box) : null;
    const num = (name, dflt) => {
      const v = cs ? parseFloat(cs.getPropertyValue(name)) : NaN;
      return Number.isFinite(v) ? v : dflt;
    };
    const stretch = Math.max(0, Math.min(160, num('--ui-seg-stretch', 100))) / 100;
    const squash = Math.max(0, num('--ui-seg-squash', 3));
    const speed = Math.max(0.1, num('--ui-seg-speed', 1));

    const cur = {
      x: parseFloat(thumb.style.left) || 0,
      w: parseFloat(thumb.style.width) || target.w,
      y: parseFloat(thumb.style.top) || target.y,
      h: parseFloat(thumb.style.height) || target.h
    };
    const settle = () => {
      thumb.style.left = target.x + 'px';
      thumb.style.top = target.y + 'px';
      thumb.style.width = target.w + 'px';
      thumb.style.height = target.h + 'px';
    };
    if (!animate || !thumb.animate || HT.prefersReduced()) { settle(); return; }

    /* 拉长：新旧两格的并集，按 stretch 的比例张开（0 = 不张，纯平移） */
    const lo = Math.min(cur.x, target.x);
    const hi = Math.max(cur.x + cur.w, target.x + target.w);
    const midL = cur.x + (lo - cur.x) * stretch;
    const midW = (cur.w) + ((hi - lo) - cur.w) * stretch;
    const dur = Math.max(80, 260 / speed);
    thumb.style.width = target.w + 'px';
    thumb.style.left = target.x + 'px';
    thumb.style.top = target.y + 'px';
    thumb.style.height = target.h + 'px';
    thumb.animate([
      { transform: 'translateX(' + (cur.x - target.x) + 'px)', width: cur.w + 'px', offset: 0 },
      {
        transform: 'translateX(' + (midL - target.x) + 'px)', width: midW + 'px',
        offset: 0.45, easing: 'cubic-bezier(.25,.6,.3,1)'
      },
      {
        transform: 'translateX(0)', width: (target.w + squash) + 'px',
        offset: 0.82, easing: 'cubic-bezier(.3,.7,.4,1)'
      },
      { transform: 'translateX(0)', width: target.w + 'px', offset: 1 }
    ], { duration: dur, easing: 'linear' });
  }

  /* ── 导出菜单的高亮块 ───────────────────────────────────
     菜单是 absolute 定位的，行是等高的按钮；高亮块跟着指针在两行之间滑。
     指针离开时回到"上一次停的那一行"（rememberPosition）——再进来时
     从那儿继续滑，而不是每次从选中项跳一下。 */
  function mountGlide(menu) {
    if (!menu || menu.__glideBox) return menu.__glideBox || null;
    const box = document.createElement('i');
    box.className = 'ht-glide';
    box.setAttribute('aria-hidden', 'true');
    menu.insertBefore(box, menu.firstChild);
    menu.__glideBox = box;

    const rows = () => Array.prototype.slice.call(menu.querySelectorAll('[role="menuitem"]'));
    let at = null;                    // 高亮块当前停在哪一行
    let rest = rows()[0] || null;     // 指针离开后回到哪一行

    function place(row, animate) {
      if (!row) return;
      const mr = menu.getBoundingClientRect();
      const rr = row.getBoundingClientRect();
      const cs = g.getComputedStyle ? g.getComputedStyle(menu) : null;
      const dur = cs ? (parseFloat(cs.getPropertyValue('--ui-menu-glide')) || 0) : 0;
      const y = rr.top - mr.top;
      const h = rr.height;
      if (animate && dur > 0 && !HT.prefersReduced() && box.animate) {
        const cy = parseFloat(box.style.top) || y;
        const ch = parseFloat(box.style.height) || h;
        box.style.top = y + 'px';
        box.style.height = h + 'px';
        box.animate([
          { transform: 'translateY(' + (cy - y) + 'px)', height: ch + 'px' },
          { transform: 'translateY(0)', height: h + 'px' }
        ], { duration: dur, easing: 'cubic-bezier(.3,.8,.3,1)' });
      } else {
        box.style.top = y + 'px';
        box.style.height = h + 'px';
      }
      box.classList.add('is-on');
      at = row;
    }

    menu.addEventListener('mouseover', e => {
      const row = e.target.closest ? e.target.closest('[role="menuitem"]') : null;
      if (row && row !== at) { rest = row; place(row, true); }
    });
    menu.addEventListener('mouseleave', () => {
      if (rest) place(rest, true);
    });
    menu.addEventListener('focusin', e => {
      const row = e.target.closest ? e.target.closest('[role="menuitem"]') : null;
      if (row) { rest = row; place(row, true); }
    });
    /* 菜单每次打开都要重新摆：行高与宽度都可能刚被设置改过 */
    return {
      open() {
        box.style.width = '';
        box.classList.remove('is-on');
        const first = menu.querySelector('[role="menuitem"].is-sel') || rows()[0];
        if (!first) return;
        rest = first;
        place(first, false);
      },
      close() { box.classList.remove('is-on'); }
    };
  }

  Object.assign(HT, { applyNav, applyUi, markSvg, hold, glideThumb, mountGlide });
})(typeof window !== 'undefined' ? window : globalThis);
