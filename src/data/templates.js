/**
 * src/data/templates.js —— 文字模板数据层：默认库、简报组合、schema。
 *
 * @layer data
 * @since  1.16.3（自 config.js 拆出：模板正文是内容，取数逻辑是逻辑；
 *         混在一个 1400 行的文件里时，改一句话要翻逻辑文件，diff 也看不懂）
 *
 * 这里只放**数据与校验**：不碰 DOM、不联网。消费方是 config.js 的归一化与
 * 设置页的「文字模板 / 简报组合」两页。
 */
(function (g) {
  'use strict';
  const HT = (g.__HT = g.__HT || {});
  const DEFAULT_TEMPLATES = [
    {
      id: 't-brief', title: '每日警情数据', on: true, period: 'day',
      text: '警情信息：截至{{f:win.cur.e|cnDay}}{{f:win.anchor.text|pointCn}}，全市消防救援队伍共接处警{{f:ytd.T|num}}起' +
        '（其中火灾扑救{{f:ytd.F|num}}起，占比{{f:ytd.uF|num}}%，其中成灾火灾{{f:ytd.C|num}}起，占比{{f:ytd.uC|num}}%，' +
        '无损火警{{f:ytd.N|num}}起，占比{{f:ytd.uN|num}}%；抢险救援{{f:ytd.Q|num}}起，占比{{f:ytd.uQ|num}}%，' +
        '社会救助及其他{{f:ytd.O|num}}起，占比{{f:ytd.uO|num}}%），{{f:ph.cur.casualty|raw}}' +
        '同比{{f:ph.yoy.year|num}}年，警情起数{{f:ytd.yoyQ|raw}}，' +
        /* 人数结句与人数同比都是"设置页填数、句子由程序拼"（1.8.0）。
           ph.casualty 按人数在四种措辞里挑一句；ph.casYoyX 用设置页那四个数字
           拼成「，伤人数同比减少3人（下降2.1%），亡人数同比增加1人」。
           想自己写句子，把这两个标签换成
           「条目造成{{f:cur.hurt|num}}人受伤，{{f:cur.dead|num}}人死亡。」即可——
           措辞归模板，数字仍归设置页。 */
        '成灾火灾{{f:ph.yoy.fire|raw}}{{f:ph.yoy.casualty|raw}}。\n' +
        '{{f:win.cur.range|rangeFull}}，队伍共处置警情{{f:cur.T|num}}起' +
        '（火灾扑救{{f:cur.F|num}}起，其中成灾火灾{{f:cur.C|num}}起，无损火灾{{f:cur.N|num}}起）。' +
        '中心城区共发生成灾火灾{{f:cur.det.nCore|num}}起{{f:ph.cur.coreTown|raw}}。'
    },
    {
      id: 't-day', title: '每日一句', on: true, period: 'day',
      text: '{{f:win.cur.range|rangeFull}}，全市共发生成灾火灾{{f:cur.C|num}}起' +
        '{{f:ph.cur.town|raw}}{{f:ph.cur.cause|raw}}。'
    },
    {
      id: 't-detail', title: '全市火灾情况', on: true, period: 'day',
      /* 段首的日期就是这个日期标签，写法由标签决定（点标签能改），不必回设置页。
         默认写全「2026年11月14日」：统计报告「条目整体概况」那一句就是全写，
         稿子与平台逐字对得上，核稿时不用在脑子里换算。不要日期就把标签删掉。 */
      text: '{{f:win.cur.e|cnFullDay}}，全市共发生成灾火灾{{f:cur.C|num}}起{{f:ph.cur.type|raw}}。' +
        '出动消防车{{f:cur.truck|num}}辆次、消防指战员{{f:cur.person|num}}人次，' +
        /* 这个百分比是**全市总条目**起数同比（curAlarm 的 HZ_01[6] + 原文方向）。
           2026-11-16 用户裁定口径：这句跟在处置后面，但比的既不是处置、也不是有效，
           是全市总条目。平台原文模板就是「共统计条目X起…同比去年，条目起数下降X%」，
           不传 isNoDamage 的那一行才是它。
           · 最初写成动同比（车次 ÷ 去年同日车次）——统计报告里没有这个数；
           · 后来改成有效同比（curFire 的 HZ_01[6]）——口径又小了一档。
           两个都仍是可选字段（{{f:cur.yoyTruckText|raw}} / {{f:cur.yoyFireText|raw}}），需要就手插。 */
        '与去年同比{{f:cur.yoyAllFireText|raw}}。' +
        '其中一般及以上等级火灾{{f:cur.det.nMajor|num}}起{{f:ph.cur.major|raw}}，' +
        /* 全市这句只报轻微火灾的**起数**，分布留给下面中心城区那句（2026-11-27 用户裁定）：
           平台原文里那串区县分布是**中心城区**的（`ph.cur.coreMinor`），挂在全市句尾
           既与下一句重复，又把中心城区的分布说成全市的。 */
        '轻微火灾{{f:cur.det.nMinor|num}}起。' +
        '中心城区共发生成灾火灾{{f:cur.det.nCore|num}}起，与去年同比{{f:cur.yoyCoreText|raw}}，' +
        '其中一般及以上等级火灾{{f:cur.det.nCoreMajor|num}}起{{f:ph.cur.coreMajor|raw}}，' +
        '轻微火灾{{f:cur.det.nCoreMinor|num}}起{{f:ph.cur.coreMinor|raw}}。' +
        '市委、市政府等敏感单位周边今日未发生火灾事故。'
    },
    {
      id: 't-ytd', title: '每日主官数据', on: true, period: 'day',
      text: '今年以来，全市消防救援队伍共接处警{{f:ytd.T|num}}起【其中火灾扑救{{f:ytd.F|num}}起，' +
        '占比{{f:ytd.uF|num}}%；抢险救援{{f:ytd.Q|num}}起，占比{{f:ytd.uQ|num}}%；' +
        '社会救助{{f:ytd.S|num}}起，占比{{f:ytd.uS|num}}%；安保勤务{{f:ytd.A|num}}起，占比{{f:ytd.uA|num}}%；' +
        '虚假警{{f:ytd.X|num}}起，占比{{f:ytd.uX|num}}%】。' +
        '接处警起数{{f:ytd.yoyQ|raw}}，共出动车辆{{f:ytd.truck|raw}}辆次，出动{{f:ytd.person|raw}}人次。' +
        '无损火警{{f:ytd.N|num}}起，占火灾扑救的比例为{{f:ph.ytd.pctN|raw}}%。'
    }
  ];

  /* ── 夜班四段（1.17.0 定稿，1.17.3 改口径）────────────────────
     固定四段、固定文字（见 docs/夜班简报口径.md §二），设置页不提供入口。

     字段路径一律**两层**（`cur.xxx`）：模板引擎只认字段目录里注册过的键，
     四层路径（`cur.det.dispOf.rescue.truck`）会原样印出 `{{f:…}}`。
     起数取综合查询汇总（sumT/sumF/sumQ/sumS/sumA/sumX），
     出动取汇总行：火扑段用火扑汇总（df*），其余三段用全量汇总（all*）。 */
  var DEFAULT_NIGHT_TEMPLATES = [
    { id: 'n-fire', title: '火灾扑救', on: true, period: 'night', text: '火灾扑救：总数{{f:cur.sumF|num}}起；出动车辆{{f:cur.dfTruck|num}}次；出动飞机0架次；出动人员{{f:cur.dfPerson|num}}人次；死亡人数x人；受伤人数x人；营救被困人员{{f:cur.det.rescued|num}}人；疏散人员{{f:cur.det.evacuated|num}}人。' },
    { id: 'n-rescue', title: '抢险救援', on: true, period: 'night', text: '抢险救援：起数{{f:cur.sumQ|num}}起；出动车辆{{f:cur.allTruck|num}}次；出动飞机0架次；出动人员{{f:cur.allPerson|num}}人次；死亡人数x人；受伤人数x人；营救被困人员{{f:cur.det.rescued|num}}人；疏散人员{{f:cur.det.evacuated|num}}人。' },
    { id: 'n-other', title: '其他', on: true, period: 'night', text: '其他：总起数{{f:cur.sumO|num}}起；社会救助{{f:cur.sumS|num}}起；安保勤务{{f:cur.sumA|num}}起；虚假警{{f:cur.sumX|num}}起；出动车辆{{f:cur.allTruck|num}}次；出动人员{{f:cur.allPerson|num}}人次；死亡人数x人；受伤人数x人；营救被困人员{{f:cur.det.rescued|num}}人；疏散人员{{f:cur.det.evacuated|num}}人。' },
    { id: 'n-all', title: '受理警情', on: true, period: 'night', text: '受理警情：总数{{f:cur.sumT|num}}起；出动车辆{{f:cur.allTruck|num}}次；出动飞机0架次；出动人员{{f:cur.allPerson|num}}人次；死亡人数x人；受伤人数x人；营救被困人员{{f:cur.det.rescued|num}}人；疏散人员{{f:cur.det.evacuated|num}}人。' }
  ];

  /**
   * 周报的两段（1.12.0）。与每日那四段是**两套模板**，不是一套里的两段：
   * 周报只报本周与本年两句，每日要报当日处置、分布、原因、等级，混在一张清单里
   * 会让人每次出稿都要先把不相干的那几段关掉。
   *
   * 口径与每日一致的地方：本年段的成灾同比用去年**补录前**的累计（{{f:ph.yoy.fire|raw}}），
   * 伤亡数字与同比取设置页（{{f:ph.cur.casualty|raw}} / {{f:ph.yoy.casualty|raw}}）。
   * 只属于周报的两句：全市口径的伤亡结句（{{f:ph.cur.casualtyCity|raw}}）与
   * 不带百分比的伤亡同比（{{f:ph.yoy.casualty|plain}}，人数之间用顿号）。
   * 数字与每日那句是**同一套**——一期只出一份组合，伤亡本来就只有一组数。
   */
  const DEFAULT_WEEK_TEMPLATES = [
    {
      id: 'w-week', title: '本周警情数据', on: true, period: 'week',
      text: '▲本周警情数据（{{f:win.cur.range|rangeFull}}），全市消防救援队伍共接处警{{f:cur.T|num}}起' +
        '（火灾扑救{{f:cur.F|num}}起，占比{{f:cur.uF|num}}%，其中成灾火灾{{f:cur.C|num}}起，' +
        '占比{{f:cur.uC|num}}%，无损火警{{f:cur.N|num}}起，占比{{f:cur.uN|num}}%；' +
        '抢险救援{{f:cur.Q|num}}起，占比{{f:cur.uQ|num}}%，社会救助及其他{{f:cur.O|num}}起，' +
        '占比{{f:cur.uO|num}}%），{{f:ph.cur.casualty|raw}}' +
        '同比{{f:ph.yoy.year|num}}年，警情起数同比{{f:cur.yoyQ|raw}}，成灾火灾{{f:cur.yoyC|raw}}' +
        '{{f:ph.yoy.casualty|raw}}。'
    },
    {
      id: 'w-ytd', title: '本年警情数据', on: true, period: 'week',
      text: '▲本年警情数据。截至{{f:win.cur.e|cnDay}}{{f:win.anchor.text|pointCn}}，全市消防救援队伍共接处警{{f:ytd.T|num}}起' +
        '（其中火灾扑救{{f:ytd.F|num}}起，占比{{f:ytd.uF|num}}%，其中成灾火灾{{f:ytd.C|num}}起，' +
        '占比{{f:ytd.uC|num}}%，无损火警{{f:ytd.N|num}}起，占比{{f:ytd.uN|num}}%；' +
        '抢险救援{{f:ytd.Q|num}}起，占比{{f:ytd.uQ|num}}%，社会救助及其他{{f:ytd.O|num}}起，' +
        '占比{{f:ytd.uO|num}}%），{{f:ph.cur.casualty|raw}}' +
        '同比{{f:ph.yoy.year|num}}年，警情起数{{f:ytd.yoyQ|raw}}，成灾火灾{{f:ph.yoy.fire|raw}}' +
        '{{f:ph.yoy.casualty|raw}}。'
    }
  ];

  /* ── 文字模板库（1.14.0）────────────────────────────────────
     一层是"字怎么写"，一层是"这一期用哪几段"——两件事在两页里各管各的：

       文字模板  单段文字（{id, title, period, on, text}）——编辑器里那张卡片，
                 开关 / 编辑 / 增删都在「文字模板」页
       简报组合  一个名字 + 一个主周期 + **一串模板 id**（有序），
                 组合 / 排序 / 加减在「简报组合」页

     两页而不是一页（1.14.0 拆开）：原来一张卡片同时长在组合里，想改一句话
     得先想清楚"我在改哪份组合里的这一段"；同一段文字在日报与周报里各是一份，
     改一处还得记得去另一处再改一遍。拆开之后文字只写一份，组合只回答
     "接哪几段、谁在前"——与用户的原话一致：「组合只负责在不同方案里，
     组合、排序、加减已有的文字模板」。

     **库是日 / 周共用的一份**：出厂六条（四条当日 + 两条本周）。日报组合引用
     那四条，周报引用全部六条。这是"文字只写一遍"的前提，代价是改一条会同时
     改到所有用到它的组合——这正是集中管理要的效果，不是副作用。

     **时间归模板，不归组合（1.16.0）**：同一段文字接进几份组合，
     取的就是同一段数——"这段话按什么窗口取数"是模板自己的属性（period），
     在编辑器那张卡片上直接选（当日 / 本周 / 本月 / 本季 / 本年）。
     以前周期放在组合上，同一段接进日、周两个组合会各取各的窗，
     出处不同结果不同，核稿时对不上账。

     组合的 period 降级为**主周期**，只管两件导航上的事：标题栏页签的归属、
     新接段落的默认周期建议——不再改写任何一段的取数口径。周组合接当日段，
     那几段就真的取当日，与它在日报里长得一模一样。

     **老配置迁移**：模板没写过 period 时按"引用它的组合"反推——
     只有唯一周期就取它；被日、周两个组合同时引用的，固定为当日
     （日组合排在前面，出厂那四段当日文字的意图本来就是"报当日"）。
     推不出（没人引用）回落 day。 */
  const DEFAULT_LIB = DEFAULT_TEMPLATES.concat(DEFAULT_WEEK_TEMPLATES).concat(DEFAULT_NIGHT_TEMPLATES)
    .map(t => ({ id: t.id, title: t.title, period: t.period, on: t.on, text: t.text }));

  const DEFAULT_COMBOS = [
    { id: 'c-day', name: '白', period: 'day', ids: DEFAULT_TEMPLATES.map(t => t.id) },
    {
      /* 周报 = 本周两段 + 当日四段：周日与周一这两天既要报本周、也要报当日，
         这是原来的手工流程，也是旧「周方案接周套件 + 日套件」的结果。
         两段周报文字在前、四段当日文字在后，与旧拼接顺序逐段一致。 */
      id: 'c-week', name: '周', period: 'week',
      ids: DEFAULT_WEEK_TEMPLATES.concat(DEFAULT_TEMPLATES).map(t => t.id)
    },
    { id: 'c-night', name: '夜', period: 'night', ids: DEFAULT_NIGHT_TEMPLATES.map(t => t.id) }
  ];
  /* ── schema（1.16.3）────────────────────────────────────────
     模板是纯数据，坏数据不该等到出稿时才炸。保存前校验一次，比事后在
     checks 里兜更省事。

     period 的合法值不在这里再抄一遍——config.js 的 PERIODS 是唯一来源，
     所以校验器把判断函数作为参数收进来（data 层不反向依赖 config）。 */
  const TEMPLATE_FIELDS = ['id', 'title', 'period', 'text', 'on'];

  /**
   * 校验一份模板库与组合，返回 {ok, errors[]}，不抛错。
   * @param {Array} lib     [{id,title,period,on,text}]
   * @param {Array} combos  [{id,name,period,ids[]}]
   * @param {(k:string)=>boolean} [isPeriod] 周期合法性，调用方注入
   */
  function validateLib(lib, combos, isPeriod) {
    const errors = [];
    const seen = Object.create(null);
    (Array.isArray(lib) ? lib : []).forEach(function (t, i) {
      if (!t || typeof t !== 'object') { errors.push('第 ' + (i + 1) + ' 条不是对象'); return; }
      if (!t.id) errors.push('第 ' + (i + 1) + ' 条缺 id');
      else if (seen[t.id]) errors.push('id 重复：' + t.id);
      else seen[t.id] = 1;
      if (!t.title) errors.push((t.id || '第 ' + (i + 1) + ' 条') + ' 缺标题');
      if (!t.text) errors.push((t.id || '第 ' + (i + 1) + ' 条') + ' 正文为空');
      if (isPeriod && !isPeriod(t.period)) errors.push((t.id || '?') + ' 周期非法：' + t.period);
    });
    (Array.isArray(combos) ? combos : []).forEach(function (c) {
      if (!c || !c.id) { errors.push('组合缺 id'); return; }
      if (!Array.isArray(c.ids) || !c.ids.length) errors.push('组合 ' + c.id + ' 没有段落');
      (c.ids || []).forEach(function (k) {
        if (!seen[k]) errors.push('组合 ' + c.id + ' 引用了不存在的模板 ' + k);
      });
    });
    return { ok: errors.length === 0, errors: errors };
  }

  Object.assign(HT, {
    DEFAULT_TEMPLATES: DEFAULT_TEMPLATES,
    DEFAULT_WEEK_TEMPLATES: DEFAULT_WEEK_TEMPLATES,
    DEFAULT_LIB: DEFAULT_LIB, DEFAULT_NIGHT_TEMPLATES,
    DEFAULT_COMBOS: DEFAULT_COMBOS,
    TEMPLATE_FIELDS: TEMPLATE_FIELDS,
    validateLib: validateLib
  });
})(typeof window !== 'undefined' ? window : globalThis);
