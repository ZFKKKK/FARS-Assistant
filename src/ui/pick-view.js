/**
 * src/ui/pick-view.js —— 「简报组合」页那条清单的渲染（纯视图，不碰状态）。
 *
 * @layer ui（视图）
 * @since  1.16.3（自 settings.js 抽出：那里同时管状态、改配置、画列表，
 *         一个函数既读 lib/combos 又写 innerHTML，改样式要先读一遍业务）
 *
 * 这里只做一件事：**给定「这份组合接了哪些 id」与「库里各条的字」，画出列表**。
 * 不读全局状态、不发请求、不改配置——加减与排序在 settings.js 里做，做完再调这里重画。
 * 这样列表的 HTML 与业务规则互不影响，改样式不必担心碰到保存逻辑。
 */
(function (g) {
  'use strict';
  const HT = (g.__HT = g.__HT || {});

  /**
   * @param {object} o
   * @param {HTMLElement} o.box     容器（pickBox）
   * @param {string[]}    o.ids     本组合接的模板 id，顺序即出稿顺序
   * @param {object[]}    o.lib     库（用于取标题、周期口径、是否停用）
   * @param {(id:any)=>void} [o.onPick] 保留给测试/宿主观察，可省略
   */
  function renderPickList(o) {
    const box = o && o.box;
    if (!box) return '';
    const ids = (o && o.ids) || [];
    const lib = (o && o.lib) || [];
    const find = id => {
      for (let i = 0; i < lib.length; i++) if (lib[i] && lib[i].id === id) return lib[i];
      return null;
    };
    const rows = ids.map((id, i) => {
      const t = find(id);
      const off = !t || t.on === false;
      /* 每行标出这段自己的取数粒度（1.16.0）：时间归模板，同一份组合里
         当日段与本周段并存是正常状态——不标出来，"为什么这句是本周那句是当日"
         就得去猜。认不出回落「当日」，与 normLib 的兜底一致。 */
      const perCn = (t && HT.periodMeta && HT.isPeriod(t.period))
        ? HT.periodMeta(t.period).win : '当日';
      return '<li class="st-pitem' + (off ? ' is-off' : '') + '" data-tid="' + HT.esc(id) + '">' +
        '<span class="st-pick">' +
        '<span class="st-pn">' + (i + 1) + '</span>' +
        '<span class="st-pname">' + HT.esc(t ? t.title : '（库中已没有这一段）') + '</span>' +
        '<span class="st-pmeta">' + HT.esc(perCn) + '</span>' +
        (off ? '<span class="st-pmeta">已停用</span>' : '') +
        '</span>' +
        '<span class="st-pacts">' +
        '<button class="st-pb" type="button" data-act="pickUp" data-tid="' + HT.esc(id) + '"' +
        (i === 0 ? ' disabled' : '') + ' aria-label="上移">' + HT.ICON.arrowUp + '</button>' +
        '<button class="st-pb" type="button" data-act="pickDown" data-tid="' + HT.esc(id) + '"' +
        (i === ids.length - 1 ? ' disabled' : '') + ' aria-label="下移">' + HT.ICON.arrowDown + '</button>' +
        '<button class="st-pb" type="button" data-act="pickOut" data-tid="' + HT.esc(id) + '"' +
        ' aria-label="从本组合移出">' + HT.ICON.x + '</button>' +
        '</span></li>';
    }).join('');
    const rest = lib.filter(t => ids.indexOf(t.id) < 0);
    const html =
      '<div class="st-plan-hd"><span class="st-k">本组合接的段</span>' +
      '<span class="st-pmeta">' + ids.length + ' 段 · 文字模板共 ' + lib.length + ' 条</span></div>' +
      (rows ? '<ol class="st-plist">' + rows + '</ol>' : '<p class="st-hint">这一段还什么都没接。</p>') +
      '<div class="st-addrow"><button class="st-btn" type="button" data-act="pickAdd"' +
      (rest.length ? '' : ' disabled') + '>' +
      (rest.length ? '添加段落' : '库里没有可加的模板') + '</button></div>';
    box.innerHTML = html;
    return html;
  }

  Object.assign(HT, { renderPickList: renderPickList });
})(typeof window !== 'undefined' ? window : globalThis);
