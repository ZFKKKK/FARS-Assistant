/**
 * src/domain/render.js —— 字段取值与占位符渲染：把事实对象变成文字片段
 *
 * @layer  domain（业务规则）
 * @since  0.22.0（0.21.0 及以前是 fields.js / template.js 两个文件）
 *
 * 为什么合成一个：两者是同一件事的两端——fields 定义"有哪些字段、每种写法
 * 怎么呈现"，template 负责找出正文里的 {{f:key|mode}} 并交给 fields 渲染。
 * 改一个字段的呈现方式，两个文件都要看；分开时最常犯的错是改了 fields、
 * 忘了 template 里那个兼容分支。
 *
 * 组内顺序：fields → template。template 顶层不读 fields 的常量（都在函数体内
 * 现取 HT.FIELD_INDEX），所以这个顺序只是为了让读者先看见"有什么字段"。
 */

/**
 * src/domain/fields.js —— 可插入模板的数据字段目录（唯一来源）
 *
 * @layer  domain（领域层）
 * @file   原 src/domain/fields.js（0.22.0 并入 render.js）
 * @since  0.9.0
 *
 * 模板由「文本 + 数据」拼成，这个文件就是"数据"那半边的清单：
 * 每一项 = 一个能从事实对象 c（report.js 的 buildContext）里取到的值，
 * 外加它能怎么呈现（写法）。
 *
 * 层级是：大类（c）→ 小类（g）→ 字段（k）→ 写法（modes）。
 *   大类 = 写稿时"我想说什么"（时间 / 记录 / 条目 / 分布 / 类型 / 处置 / 同比），
 *          点一下就插该类默认项（CATS[].def），不必先在三层下拉里挑。
 *   小类 = 同一件事的几面（今年以来 vs 当日；起数 vs 占比 vs 整句）。
 *   写法 = 同一个数的几种呈现（纯数字 / 数字带单位 / 整句）。
 *
 * 一条铁律：**能取到数才叫字段**。写死的固定用语（单位称谓、敏感单位结句、
 * 结尾补充句）不是字段——它们在模板里就是纯文本，想改就改那几行字。
 * 0.17 把这三条从目录里删掉了：一个永远只是一个值的"变量"，
 * 除了多一步点击之外没有任何用处。
 *
 * 每条都带 needs：某个字段被插进模板，取数计划才会包含它依赖的数据源。
 * needs 写漏的症状很隐蔽——不报错，只是那个数一直是「—」。
 */
(function (g) {
  'use strict';
  const HT = (g.__HT = g.__HT || {});

  /** 写法：四级结构的最后一层 */
  const MODES = {
    num: { k: 'num', label: '数字' },
    numUnit: { k: 'numUnit', label: '数字+单位' },
    raw: { k: 'raw', label: '原文' },
    cnDay: { k: 'cnDay', label: '11月11日' },
    cnFullDay: { k: 'cnFullDay', label: '2026年11月11日' },
    md: { k: 'md', label: '11/11' },
    listCity: { k: 'listCity', label: '全部区县' },
    /* 区县全称（1.15.0）：简称是默认，要全称就把那个变量换这一种写法。
       一个开关管"全稿用不用简称"是错的方向——同一段里既有"两江"又有
       "两江新区"才是常见的写法，开关只能二选一。 */
    listCityFull: { k: 'listCityFull', label: '全部区县（全称）' },
    listCity5: { k: 'listCity5', label: '前5个区县' },
    listNames: { k: 'listNames', label: '只列名' },
    /* 时间：一种写法一个 mode。以前这三种写法是三条独立字段，标签里得写着
       「本期窗口（公文：11月11日18时至…）」，而且「数据」菜单里也能选到——
       同一段时间两个入口、两份清单，想改写法等于换一个字段。 */
    rangeFull: { k: 'rangeFull', label: '公文写法' },
    rangeDay: { k: 'rangeDay', label: '只日期' },
    rangeShort: { k: 'rangeShort', label: '短写法' },
    pointCn: { k: 'pointCn', label: '18时' },
    pointClock: { k: 'pointClock', label: '18:00:00' },
    pointCnFull: { k: 'pointCnFull', label: '18时00分00秒' }
  };

  const N = (k, label, needs, unit) => ({ k, label, needs, kind: 'num', unit: unit || '' });
  const U = (k, label, needs) => ({ k, label, needs, kind: 'unit' });
  const T = (k, label, needs) => ({ k, label, needs, kind: 'text' });
  /* 时间字段：一个字段 + 几种写法。src 就是"哪种写法取哪一个成品串"——
     window.js 早把三种写法都算好了，这里只是把它们挂到 mode 上。
     模板里存 {{f:anchor|pointCn}}，换写法只换 mode，字段不变。 */
  const TW = (k, label, src) => ({ k, label, needs: [], kind: 'text', src });
  const L = (k, label, needs) => ({ k, label, needs, kind: 'list' });
  const D = (k, label) => ({ k, label, needs: [], kind: 'date' });
  /* B 是"成品句"：值已经是排好版的中文，可能整句消失（空串），
     所以空值输出空串而不是破折号——破折号会把标点顶出一个孤零零的「—」。
     成品句不单独成类：它们各自归到语义所属的小类里（人数结句在「人员人数」、
     区域整句在「区域」），写稿的人按"我要说哪件事"找，而不是按"这是不是整句"找。 */
  const B = (k, label, needs, modes) => ({ k, label, needs, kind: 'blank', modes });

  /**
   * 大类 = 插入菜单的第一级，也是唯一一级：点一下直接插入 def 那个默认项，
   * 插进来之后再点正文里的标签，才展开该类的小类与全部字段。
   *
   * 为什么大类要少（七个而不是二十个）：这一级是"我现在想插句话，
   * 缺的是哪一类东西"。七个正好一屏，不用滚动，也不用再记二级页签。
   * def 必须是该类里最常用的那个——点错了能改，点对了省三步。
   */
  const CATS = [
    { c: 'time', label: '时间', hint: '时段 · 截点 · 日期', def: 'win.cur.range|rangeFull' },
    { c: 'alarm', label: '警情', hint: '接处警总量与五类拆分', def: 'cur.T|num' },
    { c: 'fire', label: '火灾', hint: '成灾 · 无损 · 伤亡 · 等级', def: 'cur.C|num' },
    { c: 'dist', label: '分布', hint: '区县 · 中心城区 · 起火原因', def: 'cur.det.townList|listCity5' },
    { c: 'type', label: '类型', hint: '六类火灾与占比', def: 'ph.cur.type|raw' },
    { c: 'force', label: '出动', hint: '消防车 · 指战员', def: 'cur.truck|num' },
    { c: 'yoy', label: '同比', hint: '变化幅度与整句措辞', def: 'ph.yoy.fire|raw' }
  ];

  /* ── 字段目录（1.15.0 统一命名）────────────────────────────────
     键的第一段**必须是窗口族**，一个族一个意思，不许混：

       cur      本期——这一份组合那一段（日报 24 小时、周报本周、月报本月…）
       ytd      今年以来——1 月 1 日 0 时至条件时间
       last     去年同期——与 cur 等长，整体往前推一年
       lastYtd  去年以来——去年 1 月 1 日至去年同期那一刻
       win      时间文案（起止、基准时刻、几种写法）
       ph       成品句；第二段仍是族（ph.cur.* 本期描述、ph.yoy.* 两窗比较）

     `cur` 下面的 `det`（成灾明细分布）与 `ty`（六类构成）是**主题**，
     不是第二层窗口——它们的数据也来自 cur 那一段。

     为什么不叫 day / week：那两个词是"日历长度"，而本期有多长由组合定。
     叫 day 的字段在月报里会显示成「当日」，读起来就是错的。 */
  const GROUPS = [
    /* ══ 时间 ══ */
    {
      c: 'time', g: '本期',
      items: [
        TW('win.cur.range', '本期时段', {
          rangeFull: 'win.cur.range', rangeDay: 'win.cur.rangeDay', rangeShort: 'win.cur.rangeShort'
        }),
        D('win.cur.s', '本期开始日期'),
        D('win.cur.e', '本期结束日期')
      ]
    },
    {
      c: 'time', g: '去年同期',
      items: [
        TW('win.last.range', '去年同期时段', { rangeFull: 'win.last.range' }),
        D('win.last.s', '去年同期开始日期')
      ]
    },
    {
      c: 'time', g: '基准时间',
      items: [
        TW('win.anchor.text', '基准时间', {
          pointCn: 'win.anchor.text', pointClock: 'win.anchor.clock', pointCnFull: 'win.anchor.cnFull'
        })
      ]
    },

    /* ══ 警情：接处警总量与五类拆分 ══ */
    {
      c: 'alarm', g: '本期',
      items: [
        N('cur.T', '接处警', ['curAlarm'], '起'),
        N('cur.F', '火灾扑救', ['curAlarm'], '起'),
        N('cur.Q', '抢险救援', ['curAlarm'], '起'),
        N('cur.O', '社会救助及其他', ['curAlarm'], '起')
      ]
    },
    {
      c: 'alarm', g: '本期（汇总口径·夜班）',
      items: [
        /* 1.17.3：夜班四段的起数读综合查询汇总（页面上那一行），
           与上面那组报表口径的 cur.T/F/Q 是两套账，名字分开。
           段 3 的社会救助 / 安保勤务 / 虚假警同样只在这里有本期值。 */
        N('cur.sumT', '接处警（汇总）', ['curHeadAll'], '起'),
        N('cur.sumF', '火灾扑救（汇总）', ['curHeadAll'], '起'),
        N('cur.sumQ', '抢险救援（汇总）', ['curHeadAll'], '起'),
        N('cur.sumS', '社会救助（汇总）', ['curHeadAll'], '起'),
        N('cur.sumA', '安保勤务（汇总）', ['curHeadAll'], '起'),
        N('cur.sumX', '虚假警（汇总）', ['curHeadAll'], '起'),
        /* 其他段的总起数 = 上面三项之和（不是汇总行里的另一个字段）。 */
        N('cur.sumO', '社会救助及其他（汇总）', ['curHeadAll'], '起')
      ]
    },
    {
      c: 'alarm', g: '本期占比',
      items: [
        U('cur.uF', '火灾扑救占比', ['curAlarm', 'curFire']),
        U('cur.uQ', '抢险救援占比', ['curAlarm', 'curFire']),
        U('cur.uO', '社会救助及其他占比', ['curAlarm', 'curFire'])
      ]
    },
    {
      c: 'alarm', g: '今年以来',
      items: [
        N('ytd.T', '接处警', ['ytdAlarm'], '起'),
        N('ytd.F', '火灾扑救', ['ytdAlarm'], '起'),
        N('ytd.Q', '抢险救援', ['ytdAlarm'], '起'),
        N('ytd.S', '社会救助', ['ytdAlarm'], '起'),
        N('ytd.A', '安保勤务', ['ytdAlarm'], '起'),
        N('ytd.X', '虚假警', ['ytdAlarm'], '起'),
        N('ytd.O', '社会救助及其他', ['ytdAlarm'], '起')
      ]
    },
    {
      c: 'alarm', g: '今年以来占比',
      items: [
        U('ytd.uF', '火灾扑救占比', ['ytdAlarm']),
        U('ytd.uQ', '抢险救援占比', ['ytdAlarm']),
        U('ytd.uS', '社会救助占比', ['ytdAlarm']),
        U('ytd.uA', '安保勤务占比', ['ytdAlarm']),
        U('ytd.uX', '虚假警占比', ['ytdAlarm']),
        U('ytd.uO', '社会救助及其他占比', ['ytdAlarm'])
      ]
    },

    /* ══ 火灾：有效、无损、人数、等级 ══ */
    {
      /* 成灾与无损同父同子：无损 = 火灾扑救 − 成灾，
         所以两者的分母都是「本期火灾扑救」（uC、uN 相加等于 uF）。 */
      c: 'fire', g: '本期成灾与无损',
      items: [
        N('cur.C', '成灾火灾', ['curFire'], '起'),
        N('cur.N', '无损火警', ['curFire'], '起'),
        U('cur.uC', '成灾火灾占比', ['curAlarm', 'curFire']),
        U('cur.uN', '无损火警占比', ['curAlarm', 'curFire'])
      ]
    },
    {
      c: 'fire', g: '今年以来',
      items: [
        N('ytd.C', '成灾火灾', ['ytdAlarm', 'ytdFire'], '起'),
        N('ytd.N', '无损火警', ['ytdAlarm', 'ytdFire'], '起'),
        U('ytd.uC', '成灾火灾占比', ['ytdAlarm', 'ytdFire']),
        U('ytd.uN', '无损火警占比', ['ytdAlarm', 'ytdFire']),
        B('ph.ytd.pctN', '无损火警占火灾扑救比例', ['ytdAlarm', 'ytdFire'])
      ]
    },
    {
      c: 'fire', g: '人员伤亡',
      items: [
        /* 这两个数是**最终值**：设置页填了就用设置页的，没填才用平台本期的。
           想自己写人数那句（而不是领 ph.cur.casualty 那几种现成措辞），
           用这两个标签拼：「火灾造成{{f:cur.hurt}}人受伤，{{f:cur.dead}}人死亡。」 */
        N('cur.hurt', '受伤人数（设置页优先）', ['curFire'], '人'),
        N('cur.dead', '死亡人数（设置页优先）', ['curFire'], '人'),
        N('cur.hurtRaw', '受伤人数（平台原值）', ['curFire'], '人'),
        N('cur.deadRaw', '死亡人数（平台原值）', ['curFire'], '人'),
        N('ytd.hurt', '今年受伤人数（平台原值）', ['ytdFire'], '人'),
        N('ytd.dead', '今年亡人数（平台原值）', ['ytdFire'], '人'),
        /* 几种组合（无人数 / 只亡 / 只伤 / 都伤）在 phrases.js 判好，
           模板这里拿到的就是一整句成品话，不带破折号、不用管标点 */
        B('ph.cur.casualty', '伤亡结句', ['curFire']),
        /* 同一句换成「全市火灾」当主语，用在周报那种语境里 */
        B('ph.cur.casualtyCity', '伤亡结句（全市口径）', ['curFire'])
      ]
    },
    {
      c: 'fire', g: '本期营救与疏散',
      items: [
        /* 夜班四段每段都要这两个数；只在明细记录里（rescueNum / evacuateNum），
           没有汇总行，所以按条累加，取不到按 0（见 report.js 的 detailFacts）。 */
        N('cur.det.rescued', '营救被困人员', ['curDetail'], '人'),
        N('cur.det.evacuated', '疏散人员', ['curDetail'], '人')
      ]
    },
    {
      c: 'fire', g: '本期火灾等级',
      items: [
        N('cur.det.nMajor', '一般及以上等级', ['curDetail'], '起'),
        N('cur.det.nMinor', '轻微火灾', ['curDetail'], '起'),
        L('cur.det.majorList', '一般及以上分布', ['curDetail']),
        B('ph.cur.major', '一般及以上分布（含括号）', ['curDetail']),
        L('cur.det.minorList', '轻微火灾分布', ['curDetail']),
        B('ph.cur.minor', '轻微火灾分布（含括号）', ['curDetail'])
      ]
    },

    /* ══ 分布：区域、中心城区、起火原因 ══ */
    {
      c: 'dist', g: '区县',
      items: [
        /* 简称是默认写法；要全称不用改设置，把这个变量换一种写法即可
           （listCityFull）。两种写法能同时出现在一份稿子里。 */
        L('cur.det.townList', '区县分布', ['curDetail']),
        N('cur.det.count', '成灾明细条数', ['curDetail'], '条'),
        N('cur.det.townSum', '区县加总', ['curDetail'], '起'),
        B('ph.cur.town', '区县分布（含前导逗号）', ['curDetail'])
      ]
    },
    {
      c: 'dist', g: '中心城区',
      items: [
        N('cur.det.nCore', '中心城区成灾火灾', ['curDetail'], '起'),
        L('cur.det.coreTownList', '中心城区分布', ['curDetail']),
        N('cur.det.nCoreMajor', '中心城区一般及以上', ['curDetail'], '起'),
        N('cur.det.nCoreMinor', '中心城区轻微火灾', ['curDetail'], '起'),
        L('cur.det.coreMajorList', '中心城区一般及以上分布', ['curDetail']),
        L('cur.det.coreMinorList', '中心城区轻微分布', ['curDetail']),
        B('ph.cur.coreTown', '中心城区分布（含括号）', ['curDetail']),
        B('ph.cur.coreMajor', '中心城区一般及以上（含括号）', ['curDetail']),
        B('ph.cur.coreMinor', '中心城区轻微（含括号）', ['curDetail'])
      ]
    },
    {
      c: 'dist', g: '起火原因',
      items: [
        L('cur.det.causeList', '起火原因分布', ['curDetail']),
        N('cur.det.causeSum', '已查明原因', ['curDetail'], '起'),
        N('cur.det.caused', '待查原因', ['curDetail'], '起'),
        B('ph.cur.cause', '起火原因整句', ['curDetail'])
      ]
    },

    /* ══ 类型：六类条目 ══ */
    {
      c: 'type', g: '本期六类起数',
      items: [
        N('cur.ty.sum', '六类加总', ['curFire'], '起'),
        N('cur.ty.dwelling', '其中居住场所', ['curFire'], '起'),
        N('cur.ty.nums.0', '建构筑物', ['curFire'], '起'),
        N('cur.ty.nums.1', '室外设施设备', ['curFire'], '起'),
        N('cur.ty.nums.2', '露天场所', ['curFire'], '起'),
        N('cur.ty.nums.3', '户外植被', ['curFire'], '起'),
        N('cur.ty.nums.4', '交通工具', ['curFire'], '起'),
        N('cur.ty.nums.5', '垃圾及废弃物', ['curFire'], '起')
      ]
    },
    {
      c: 'type', g: '本期六类占比',
      items: [
        U('cur.ty.units.0', '建构筑物占比', ['curFire']),
        U('cur.ty.units.1', '室外设施设备占比', ['curFire']),
        U('cur.ty.units.2', '露天场所占比', ['curFire']),
        U('cur.ty.units.3', '户外植被占比', ['curFire']),
        U('cur.ty.units.4', '交通工具占比', ['curFire']),
        U('cur.ty.units.5', '垃圾及废弃物占比', ['curFire'])
      ]
    },
    {
      c: 'type', g: '本期整句',
      items: [
        /* 只列非零项、建构筑物带"其中居住场所"、全零整句消失——
           这些判断在 phrases.js，模板拿到的是排好版的整句 */
        B('ph.cur.type', '火灾类型占比整句', ['curFire'])
      ]
    },

    /* ══ 处置：业务车与指战员 ══ */
    {
      c: 'force', g: '本期出动',
      items: [
        /* 处置统一取综合查询（记录查询）那一行：curHead = 本期·一类，
           lastHead = 去年同期·一类。报表 CD_01 只作兜底，不再声明为来源——
           声明了就会去取那 9 段，而正文已经不用它。 */
        N('cur.truck', '出动消防车辆', ['curHead'], '辆次'),
        N('cur.person', '出动指战员', ['curHead'], '人次'),
        /* 夜班四段的出动（1.17.3 §六.3）：dispOf 拍平成两层。
           df* 火扑段取火扑汇总；all* 抢险 / 其他 / 受理三段取全量汇总。
           四层路径引擎不认（会原样印出 {{f:…}}），所以不能再写 cur.det.dispOf.x.y。 */
        N('cur.dfTruck', '火灾扑救出动车辆', ['curHead'], '辆次'),
        N('cur.dfPerson', '火灾扑救出动人员', ['curHead'], '人次'),
        N('cur.allTruck', '全量出动车辆', ['curHeadAll'], '辆次'),
        N('cur.allPerson', '全量出动人员', ['curHeadAll'], '人次'),
        N('last.truck', '去年同期出动车辆', ['lastHead'], '辆次')
      ]
    },
    {
      c: 'force', g: '今年以来',
      items: [
        T('ytd.truck', '出动车辆', ['ytdAlarm']),
        T('ytd.person', '出动人次', ['ytdAlarm'])
      ]
    },

    /* ══ 同比：变化幅度与措辞 ══
       单列一类，是因为公文里"同比"常常自成一句，而且它的边界措辞
       （持平 / 今年未发生 / 去年为零无同比）需要整句成品，不属于单纯取数。
       `yoy` 只出现在**成品句的第二段**与少数派生字段里的合成名里：它是
       "两个窗口比"，不是第三个窗口。 */
    {
      c: 'yoy', g: '警情同比',
      items: [
        T('ytd.yoyQ', '接处警同比（原文）', ['ytdAlarm']),
        N('ph.yoy.year', '去年年份', [])
      ]
    },
    {
      c: 'yoy', g: '今年以来成灾同比',
      items: [
        /* 一句里带方向、幅度和边界，模板不该自己拼"方向 + 幅度 + %"——
           拼出来的"下降100.00%"在清零时是病句。
           lastYtdFire：去年年初至今的有效数，只给这句当分母。
           写在字段层而不是"取了有效就顺手取"——模板删掉这句话时，
           那一个请求就不该发出去。 */
        B('ph.yoy.fire', '成灾火灾同比整句', ['ytdFire', 'lastYtdFire']),
        T('ytd.yoyCdir', '同比方向', ['ytdFire']),
        N('ytd.yoyC', '同比幅度（原文，下降为正）', ['ytdFire'], '%'),
        B('ph.yoy.abs', '同比幅度（两位小数）', ['ytdFire'])
      ]
    },
    {
      c: 'yoy', g: '本期成灾同比',
      items: [
        /* 本期窗口那一份（2026-11-15）。「全市条目情况」里那个百分比原先错用了
           **处置**同比，可统计报告的条目段只有"条目起数下降X%"，没有处置同比。
           现在这一段取报表同一句：幅度 HZ_01[6]、方向读 templateContent。 */
        B('cur.yoyFireText', '成灾起数同比措辞（成灾口径）', ['curFire']),
        /* 「全市条目情况」里处置后面那个同比，口径是**全市总条目**
           （2026-11-16 用户裁定），取 curAlarm 的 HZ_01[6]。与上面成灾口径的
           yoyFireText 不是一个数，两个都留着。 */
        B('cur.yoyAllFireText', '全部火灾起数同比措辞', ['curAlarm']),
        T('cur.yoyFireDir', '起数同比方向', ['curFire']),
        N('cur.yoyQ', '警情起数同比', ['curAlarm']),
        N('cur.yoyC', '成灾火灾同比', ['curFire', 'lastReport'])
      ]
    },
    {
      c: 'yoy', g: '伤亡同比',
      items: [
        /* 人数同比整句：设置页那几个数字 + 那个「增加 / 减少」按钮，拼成
           「，伤人数同比减少3人（下降2.1%），亡人数同比增加1人」。
           两种写法：默认带括号百分比；plain 用顿号、不带百分比（周报那种写法）。 */
        B('ph.yoy.casualty', '伤亡同比整句（设置页填数）', ['curFire'], ['raw', 'plain'])
      ]
    },
    {
      c: 'yoy', g: '出动同比',
      items: [
        T('cur.yoyTruckText', '出动同比措辞', ['curHead', 'lastHead']),
        T('cur.yoyCoreText', '中心城区同比措辞', ['curDetail', 'lastDetail']),
        N('last.nCore', '去年同期中心城区成灾', ['lastDetail'], '起')
      ]
    }
  ];

  /** 扁平索引：k → 字段定义 */
  const INDEX = Object.create(null);
  GROUPS.forEach(grp => grp.items.forEach(f => {
    f.group = grp.g;
    f.cat = grp.c;
    INDEX[f.k] = f;
  }));

  /**
   * 呈现方式清单。数字默认给「纯数字 / 数字+单位」两种；
   * 文本、日期、列表各按自己的语义给两三种，避免下拉里出现一堆没意义的选择。
   */
  function modesOf(k) {
    const f = INDEX[k];
    if (!f) return [];
    /* 时间字段自己带写法清单（src 的键就是 mode） */
    if (f.src) return Object.keys(f.src).map(m => MODES[m]).filter(Boolean);
    /* 字段自带写法清单（成品句那一类：同一句有"带括号"和"顿号"两种写法） */
    if (Array.isArray(f.modes)) return f.modes.map(m => MODES[m]).filter(Boolean);
    switch (f.kind) {
      case 'num':
      case 'unit':
        return f.unit || f.kind === 'unit'
          ? [MODES.num, MODES.numUnit] : [MODES.num];
      case 'date':
        return [MODES.cnDay, MODES.cnFullDay, MODES.md];
      case 'list':
        return [MODES.listCity, MODES.listCity5, MODES.listCityFull, MODES.listNames];
      default:
        return [MODES.raw];
    }
  }

  /** 取任意深度的值：'ty.nums.0' 这种也认 */
  function valueOf(c, k) {
    const seg = String(k || '').split('.');
    let v = c;
    for (let i = 0; i < seg.length; i++) {
      if (v == null) return null;
      v = v[seg[i]];
    }
    return v == null ? null : v;
  }

  /**
   * 缺值时的占位。**不用「—」**：破折号在公文里既可能是"没有这一项"，
   * 也可能是人写的时候留下的待填标记，稿子发出去以后没人分得清这一处
   * 是取数失败、还是模板写错了字段名。
   *
   * 换成把"缺的是哪一项"写在自己身上的占位：它自解释，能一眼看出该去补什么；
   * 也便于事后全文搜「未取到」，一次找出所有没填上的位置。
   */
  const miss = f => '〔未取到：' + ((f && f.label) || '该项') + '〕';

  function fmtNum(f, v) {
    if (v === null || v === undefined || v === '') return miss(f);
    if (typeof v === 'number') {
      /* 占比以 0.01% 为单位存（1090 = 10.90%），呈现前换算 */
      return f.kind === 'unit' ? HT.fmtUnit(v) : String(v);
    }
    return String(v);
  }

  function fmtList(c, f, mode) {
    const list = valueOf(c, f.k);
    if (!Array.isArray(list) || !list.length) return miss(f);
    const cut = mode === 'listCity5' ? list.slice(0, 5) : list;
    /* 简称是默认，没有"全称"开关（1.15.0）：公文里写的就是"渝北""两江"。
       要全称就把这一处变量换成 listCityFull 写法——同一份稿子里两种可以并存，
       开关只能二选一，而实际稿子常常在区县列举处要简称、在指某个区时要全称。
       以前这里读 cfg.shortTown，成品句那边读同一个键，两条路径各读各的，
       于是同一段正文里「甲区13起」和「甲区1起」并存过。 */
    const full = mode === 'listCityFull';
    const txt = cut.map(x => {
      const name = full ? x.name : HT.shortTown(x.name, true);
      return mode === 'listNames' ? name : `${name}${x.n}起`;
    }).join('、');
    return (mode === 'listCity5' && list.length > 5) ? txt + '等' : txt;
  }

  /**
   * 渲染一个字段块。
   * @param {object} c    事实对象
   * @param {string} k    字段键
   * @param {string} v    呈现方式
   */
  function renderField(c, k, v) {
    const f = INDEX[k];
    if (!f) return '';
    const mode = v || 'num';
    if (f.kind === 'list') return fmtList(c, f, mode);
    /* 时间：写法 → 成品串。window.js 里那几种写法都算好了，这里只做转接。 */
    if (f.src) {
      const key = f.src[mode] || f.src[Object.keys(f.src)[0]];
      const tv = valueOf(c, key);
      return tv == null ? miss(f) : String(tv);
    }
    const raw = valueOf(c, k);
    /* 成品句允许为空，空就是空——这里插入的是句子里的一个小片段，
       给"破折号"会变成"中心城区共发生有效条目5起—。" */
    if (f.kind === 'blank') return raw == null ? '' : String(raw);
    if (f.kind === 'date') {
      const d = raw;
      if (!(d instanceof Date)) return miss(f);
      if (mode === 'cnFullDay') return HT.cnFullDay(d);
      if (mode === 'md') return HT.pad(d.getMonth() + 1) + '/' + HT.pad(d.getDate());
      return HT.cnDay(d);
    }
    if (f.kind === 'text') return raw == null ? miss(f) : String(raw);
    const base = fmtNum(f, raw);
    if (mode === 'numUnit') {
      const unit = f.kind === 'unit' ? '%' : (f.unit || '');
      return base + unit;
    }
    return base;
  }

  /**
   * 老字段键 → 新字段键 + 写法。0.14 把「同一段时间的三种写法」从三条字段收成
   * 一个字段的三个 mode，旧模板里必然留着旧键。改键不改写法的话，
   * prune 会在下次保存时把这些占位符当成"字段不存在"整段删掉——用户会少半句话。
   * 迁移只换键、不改字：值仍然是原来那串文字。
   */
  /**
   * 老字段键 → 新字段键 + 写法。
   *
   * （1.15.0）第一次全量改名：字段键的第一段从"日历词"换成**窗口族**——
   * `day.*` / `week.*` 都是"本期"，`det.*` / `ty.*` 是本期里的主题，
   * 所以一律收到 `cur.*` 下；时间字段收到 `win.*` 下；成品句按"本期描述 /
   * 两窗比较"分成 `ph.cur.*` 与 `ph.yoy.*`。
   *
   * 这张表是**老配置的唯一活路**：用户模板里存的是老键，prune 会把不认识的键
   * 当成失效项整段删掉——少一个键就是少半句话，而且保存之后找不回来。
   * 所以每撤一个键、每改一个名，都必须在这里留一行。
   */
  const FIELD_ALIAS = {
    /* 时间 */
    dayRange: { k: 'win.cur.range', mode: 'rangeFull' },
    dayRangeDay: { k: 'win.cur.range', mode: 'rangeDay' },
    dayRangeShort: { k: 'win.cur.range', mode: 'rangeShort' },
    weekRange: { k: 'win.cur.range', mode: 'rangeFull' },
    lastRange: { k: 'win.last.range', mode: 'rangeFull' },
    anchor: { k: 'win.anchor.text', mode: 'pointCn' },
    anchorText: { k: 'win.anchor.text', mode: 'pointCn' },
    anchorClock: { k: 'win.anchor.text', mode: 'pointClock' },
    anchorCnFull: { k: 'win.anchor.text', mode: 'pointCnFull' },
    'W.DAY.s': { k: 'win.cur.s', mode: 'cnDay' },
    'W.DAY.e': { k: 'win.cur.e', mode: 'cnDay' },
    'W.LAST.s': { k: 'win.last.s', mode: 'cnDay' },

    /* 本期（原来的 day.* 与 week.* 是同一个窗口的两种叫法） */
    'day.T': { k: 'cur.T', mode: 'num' },
    'day.F': { k: 'cur.F', mode: 'num' },
    'day.C': { k: 'cur.C', mode: 'num' },
    'day.N': { k: 'cur.N', mode: 'num' },
    'week.T': { k: 'cur.T', mode: 'num' },
    'week.F': { k: 'cur.F', mode: 'num' },
    'week.Q': { k: 'cur.Q', mode: 'num' },
    'week.O': { k: 'cur.O', mode: 'num' },
    'week.C': { k: 'cur.C', mode: 'num' },
    'week.N': { k: 'cur.N', mode: 'num' },
    'week.uF': { k: 'cur.uF', mode: 'num' },
    'week.uQ': { k: 'cur.uQ', mode: 'num' },
    'week.uO': { k: 'cur.uO', mode: 'num' },
    'week.uC': { k: 'cur.uC', mode: 'num' },
    'week.uN': { k: 'cur.uN', mode: 'num' },
    'week.yoyQ': { k: 'cur.yoyQ', mode: 'num' },
    'week.yoyC': { k: 'cur.yoyC', mode: 'num' },
    /* 本周伤亡以前走"平台本周值"，本次合并成一套：设置页填了就用填的 */
    'week.hurt': { k: 'cur.hurtRaw', mode: 'num' },
    'week.dead': { k: 'cur.deadRaw', mode: 'num' },
    'cas.hurt': { k: 'cur.hurt', mode: 'num' },
    'cas.dead': { k: 'cur.dead', mode: 'num' },

    /* 明细与类型：本期里的两个主题 */
    'det.nMajor': { k: 'cur.det.nMajor', mode: 'num' },
    'det.nMinor': { k: 'cur.det.nMinor', mode: 'num' },
    'det.majorList': { k: 'cur.det.majorList', mode: 'listCity5' },
    'det.minorList': { k: 'cur.det.minorList', mode: 'listCity5' },
    'det.townList': { k: 'cur.det.townList', mode: 'listCity5' },
    'det.count': { k: 'cur.det.count', mode: 'num' },
    'det.townSum': { k: 'cur.det.townSum', mode: 'num' },
    'det.nCore': { k: 'cur.det.nCore', mode: 'num' },
    'det.coreTownList': { k: 'cur.det.coreTownList', mode: 'listCity5' },
    'det.nCoreMajor': { k: 'cur.det.nCoreMajor', mode: 'num' },
    'det.nCoreMinor': { k: 'cur.det.nCoreMinor', mode: 'num' },
    'det.coreMajorList': { k: 'cur.det.coreMajorList', mode: 'listCity5' },
    'det.coreMinorList': { k: 'cur.det.coreMinorList', mode: 'listCity5' },
    'det.causeList': { k: 'cur.det.causeList', mode: 'listCity5' },
    'det.causeSum': { k: 'cur.det.causeSum', mode: 'num' },
    'det.caused': { k: 'cur.det.caused', mode: 'num' },
    'ty.sum': { k: 'cur.ty.sum', mode: 'num' },
    'ty.dwelling': { k: 'cur.ty.dwelling', mode: 'num' },
    'ty.nums.0': { k: 'cur.ty.nums.0', mode: 'num' },
    'ty.nums.1': { k: 'cur.ty.nums.1', mode: 'num' },
    'ty.nums.2': { k: 'cur.ty.nums.2', mode: 'num' },
    'ty.nums.3': { k: 'cur.ty.nums.3', mode: 'num' },
    'ty.nums.4': { k: 'cur.ty.nums.4', mode: 'num' },
    'ty.nums.5': { k: 'cur.ty.nums.5', mode: 'num' },
    'ty.units.0': { k: 'cur.ty.units.0', mode: 'num' },
    'ty.units.1': { k: 'cur.ty.units.1', mode: 'num' },
    'ty.units.2': { k: 'cur.ty.units.2', mode: 'num' },
    'ty.units.3': { k: 'cur.ty.units.3', mode: 'num' },
    'ty.units.4': { k: 'cur.ty.units.4', mode: 'num' },
    'ty.units.5': { k: 'cur.ty.units.5', mode: 'num' },

    /* 今年以来 */
    'ytd.truckTotal': { k: 'ytd.truck', mode: 'raw' },
    'ytd.personTotal': { k: 'ytd.person', mode: 'raw' },

    /* 出动与同比 */
    'yoy.curTruck': { k: 'cur.truck', mode: 'num' },
    'yoy.curPerson': { k: 'cur.person', mode: 'num' },
    'yoy.lastTruck': { k: 'last.truck', mode: 'num' },
    'yoy.lCoreN': { k: 'last.nCore', mode: 'num' },
    'yoy.dCyoyTxt': { k: 'cur.yoyFireText', mode: 'raw' },
    'yoy.dCyoyDir': { k: 'cur.yoyFireDir', mode: 'raw' },
    'yoy.dCyoyAllTxt': { k: 'cur.yoyAllFireText', mode: 'raw' },
    'yoy.truckYoyTxt': { k: 'cur.yoyTruckText', mode: 'raw' },
    'yoy.coreYoyTxt': { k: 'cur.yoyCoreText', mode: 'raw' },

    /* 成品句：本期描述 → ph.cur.*；两窗比较 → ph.yoy.* */
    /* ph.cur.pctN 是改「成品句」名时（1.15.0 · ph.cur.* → ph.ytd.*）的漏网键：
       出厂累计段模板当时带着它，渲染层却只注册了 ph.ytd.pctN——
       占位符原样漏进稿子（「占火灾扑救的比例为{{f:ph.cur.pctN|raw}}%」）。
       老配置里存过这句的靠这条别名自愈。 */
    'ph.cur.pctN': { k: 'ph.ytd.pctN', mode: 'raw' },
    'ph.pctN': { k: 'ph.ytd.pctN', mode: 'raw' },
    'ph.casualty': { k: 'ph.cur.casualty', mode: 'raw' },
    'ph.wkCasualty': { k: 'ph.cur.casualty', mode: 'raw' },
    'ph.majorDesc': { k: 'ph.cur.major', mode: 'raw' },
    'ph.minorDesc': { k: 'ph.cur.minor', mode: 'raw' },
    'ph.townLeadDesc': { k: 'ph.cur.town', mode: 'raw' },
    'ph.coreTownDesc': { k: 'ph.cur.coreTown', mode: 'raw' },
    'ph.coreMajorDesc': { k: 'ph.cur.coreMajor', mode: 'raw' },
    'ph.coreMinorDesc': { k: 'ph.cur.coreMinor', mode: 'raw' },
    'ph.causePart': { k: 'ph.cur.cause', mode: 'raw' },
    'ph.typeSeg': { k: 'ph.cur.type', mode: 'raw' },
    'ph.yoyCSen': { k: 'ph.yoy.fire', mode: 'raw' },
    'ph.casYoyX': { k: 'ph.yoy.casualty', mode: 'raw' },
    'ph.wkCasYoy': { k: 'ph.yoy.casualty', mode: 'plain' },
    'ph.yoyCabs': { k: 'ph.yoy.abs', mode: 'raw' },
    'ph.yoyYear': { k: 'ph.yoy.year', mode: 'num' }
  };

  /**
   * 已经撤掉的字段：键 → 一句话死因（+ 现在该用什么）。
   *
   * 老模板里会留着这些占位符，保存时被 prune 清掉，然后弹一句"清掉 1 个失效项"。
   * 只报"清掉了"等于让人自己去猜"是不是我写错了"——所以这里给出原因，
   * 设置页把它拼进提示里。撤字段时必须同时在这一张表里留一行。
   */
  const RETIRED = {
    'ph.yoyCasSen': '伤亡同比整句已经撤掉了——报表给的增减量不带方向，'
      + '按符号判会把"减少"写成"增加"。要这句请用「伤亡同比（X 待手填）」',
    'day.C2': '这个字段已经合并进 day.C（成灾起数）',
    'ph.yoyC': '成灾火灾同比整句已改成 yoyCSen（数字留 x 手填）'
  };

  /**
   * 窗口族（1.15.0）。字段键的第一段必然是这里的一个键——
   * 一个族一个意思，见字段目录顶上的那段说明。
   *
   * `yoy` 不是窗口，是"两个窗口比"：`ph.yoy.*` 那种整句里同时有本期与去年同期。
   * `win` 也不是窗口，是时间文案（起止、基准时刻），它不取数。
   */
  const SCOPES = [
    { k: 'cur', cn: '本期' },
    { k: 'ytd', cn: '今年以来' },
    { k: 'last', cn: '去年同期' },
    { k: 'lastYtd', cn: '去年以来' },
    { k: 'yoy', cn: '同比' },
    { k: 'win', cn: '时段' }
  ];
  const SCOPE_CN = SCOPES.reduce((m, s) => { m[s.k] = s.cn; return m; }, Object.create(null));

  /** 这个字段取自哪个窗口 */
  function scopeOf(k) {
    const seg = String(k || '').split('.');
    if (seg[0] === 'ph') {
      if (seg[1] === 'ytd') return 'ytd';
      return seg[1] === 'yoy' ? 'yoy' : 'cur';
    }
    return seg[0] || 'cur';
  }

  /** 一个数据源属于哪个窗口。取数表（report.js）与段摘要共用这一张表，
   *  免得"面板说本期、实际取的是今年以来"这种两处各说一套的事再发生。 */
  const SOURCE_WIN = {
    curAlarm: 'cur', curFire: 'cur', curHead: 'cur', curDetail: 'cur',
    ytdAlarm: 'ytd', ytdFire: 'ytd', ytdHead: 'ytd',
    lastHead: 'last', lastDetail: 'last', lastReport: 'last', lastYtdFire: 'lastYtd'
  };
  const WIN_ORDER = ['cur', 'ytd', 'last', 'lastYtd'];

  /** 一组数据源 → 「本期 · 今年以来」这种说法（段卡片上那一行只读摘要）。
   *  按窗口族的固定顺序排，不按模板里的出现顺序——同一份稿子里两段
   *  用同样的窗口，摘要就该长得一样。
   *
   *  第二参（1.16.0）给"本期"补上实际长度：时间归模板之后，同是"本期"，
   *  当日段与本周段各说各的窗，摘要里不写清楚（本期（本周）），
   *  两段并排时读的人就得自己去猜哪句是哪套数。 */
  function winSummary(needs, period) {
    const has = Object.create(null);
    (needs || []).forEach(s => { const w = SOURCE_WIN[s]; if (w) has[w] = 1; });
    const curCn = (() => {
      if (!period || !HT.periodMeta) return SCOPE_CN.cur;
      const m = HT.periodMeta(period);
      return m && m.win && m.win !== '本期' ? '本期（' + m.win + '）' : SCOPE_CN.cur;
    })();
    const list = WIN_ORDER.filter(w => has[w])
      .map(w => (w === 'cur' ? curCn : SCOPE_CN[w]));
    return list.length ? list.join(' · ') : '不取数';
  }

  /** 某个大类下的组（只画自己那一类的，数据里不会出现时间） */
  function groupsOf(c) {
    return GROUPS.filter(grp => grp.c === c);
  }

  /** 某个字段属于哪个大类 */
  function catOf(k) {
    const f = INDEX[k];
    return f ? f.cat : (CATS[0] ? CATS[0].c : '');
  }

  /**
   * 某大类的默认插入项：点大类卡片直接插它。
   * def 里写的是 "键|写法"；写法不存在时退回该字段的第一种写法，
   * 免得改目录时漏改 def，插进去一个渲染成「—」的空标签。
   */
  function defaultOf(cat) {
    const x = CATS.find(y => y.c === cat);
    if (!x) return null;
    const bar = String(x.def || '').indexOf('|');
    const k = bar < 0 ? String(x.def || '') : x.def.slice(0, bar);
    const want = bar < 0 ? '' : x.def.slice(bar + 1);
    const f = INDEX[k];
    if (!f) return null;
    const modes = modesOf(k).map(m => m.k);
    return { k, mode: modes.indexOf(want) >= 0 ? want : (modes[0] || 'raw') };
  }

  /** 某个字段声明的数据源依赖 */
  function needsOfField(k) {
    const f = INDEX[k];
    return f ? f.needs.slice() : [];
  }

  Object.assign(HT, {
    FIELD_GROUPS: GROUPS, FIELD_INDEX: INDEX, FIELD_MODES: MODES, FIELD_ALIAS, RETIRED,
    INS_CATS: CATS, modesOf, renderField, needsOfField, valueOf, groupsOf, catOf, defaultOf,
    SCOPES, SCOPE_CN, SOURCE_WIN, scopeOf, winSummary
  });
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * src/domain/template.js —— 模板正文：占位符的解析、渲染、依赖汇总与清理
 *
 * @layer  domain（领域层）
 * @file   原 src/domain/template.js（0.22.0 并入 render.js）
 * @since  0.9.0
 *
 * 0.10 起模板不再是"块的列表"，而是**一段自由文本**，文本里可以插入占位符：
 *
 *   {{seg:brief}}            整段成文（segments.js 的 AUTO）
 *   {{f:day.C|numUnit}}      一个数据字段 + 呈现方式（fields.js）
 *
 * 为什么换成这种：块的模型逼着人"先想结构再写字"，而实际写法是反过来的——
 * 先有句子，句子中间缺个数，把数填进去。占位符就是"句子里的空"，
 * 位置、前后的标点、要不要加"其中"，全部由写的人决定。
 * 于是"起火原因引导语""待查后缀""固定结尾句"这些半成品开关全部不需要了：
 * 想改那句话，直接改那句话。
 *
 * 解析与渲染都在这一层：config.js 只保证 text 是字符串（数据层不认识字段目录），
 * 面板与设置页都调这里的同一份实现，所以"设置里看到什么"和"生成出什么"不会分叉。
 */
(function (g) {
  'use strict';
  const HT = (g.__HT = g.__HT || {});

  /** 占位符：{{类型:内容}}。类型只有 seg / f 两种，别的原样留着 */
  const TOK_RE = /\{\{([a-z]+):([^}]*)\}\}/g;

  /** 一个模板正文最长多少字——够写三段公文，又不至于让存储里塞进一篇文章 */
  const MAX_LEN = 4000;

  /** 整段成文的下拉项 */
  function autoOptions() {
    const A = HT.AUTO || {};
    return Object.keys(A).map(k => ({ k, label: A[k].label, desc: A[k].desc || '' }));
  }

  const modeLabel = k => {
    const m = (HT.FIELD_MODES || {})[k];
    return m ? m.label : k;
  };

  /** 把一个占位符拆成结构化描述；不认识的返回 null */
  function parseTok(body) {
    const s = String(body || '');
    const i = s.indexOf(':');
    if (i < 0) return null;
    const kind = s.slice(0, i);
    const rest = s.slice(i + 1);
    if (kind === 'seg') {
      const A = (HT.AUTO || {})[rest];
      return A ? { k: 'seg', key: rest, label: A.label } : null;
    }
    if (kind === 'f') {
      const bar = rest.indexOf('|');
      const key = bar < 0 ? rest : rest.slice(0, bar);
      const f = (HT.FIELD_INDEX || {})[key];
      if (!f) return null;
      let mode = bar < 0 ? '' : rest.slice(bar + 1);
      const modes = (HT.modesOf ? HT.modesOf(key) : []).map(m => m.k);
      if (modes.indexOf(mode) < 0) mode = modes[0] || 'num';
      return { k: 'f', key, mode, label: f.label, modeLabel: modeLabel(mode) };
    }
    return null;
  }

  /** 占位符在正文里的样子（raw 存储形态），编辑器序列化时用 */
  function tokRaw(t) {
    if (!t) return '';
    if (t.k === 'seg') return '{{seg:' + t.key + '}}';
    return '{{f:' + t.key + '|' + (t.mode || 'num') + '}}';
  }

  /** 切分成片段：{t:'text',s} / {t:'seg',...} / {t:'f',...}；坏占位符当普通文字 */
  function parse(text) {
    const out = [];
    const src = String(text == null ? '' : text);
    let last = 0;
    src.replace(TOK_RE, (m, kind, body, off) => {
      if (off > last) out.push({ t: 'text', s: src.slice(last, off) });
      const tok = parseTok(kind + ':' + body);
      // t 与 k 同时给：t 是"这是哪种片段"（text/seg/f），k 是"哪种占位符"。
      // 少了 t 会让 needs / summary / prune 全部认不出来（曾经就是这么瞎的）。
      if (tok) out.push({ t: tok.k, k: tok.k, key: tok.key, mode: tok.mode,
                          label: tok.label, modeLabel: tok.modeLabel });
      else out.push({ t: 'text', s: m, bad: true });   // 不认识的占位符原样留着，别静默吃掉
      last = off + m.length;
      return m;
    });
    if (last < src.length) out.push({ t: 'text', s: src.slice(last) });
    return out;
  }

  /** 渲染成文 */
  function render(text, c) {
    return parse(text).map(p => {
      if (p.t === 'text') return p.s;
      if (p.t === 'seg') {
        const A = (HT.AUTO || {})[p.key];
        return A ? A.render(c) : '';
      }
      return HT.renderField ? HT.renderField(c, p.key, p.mode) : '';
    }).join('');
  }

  /** 这段文本要用到哪些数据源（取数计划靠它，写漏不报错只是取不到数） */
  function needs(text) {
    const out = [];
    const add = list => (list || []).forEach(k => { if (out.indexOf(k) < 0) out.push(k); });
    parse(text).forEach(p => {
      if (p.t === 'seg') {
        const A = (HT.AUTO || {})[p.key];
        if (A) add(A.needs);
      } else if (p.t === 'f') {
        add(HT.needsOfField ? HT.needsOfField(p.key) : []);
      }
    });
    return out;
  }

  /** 一句话摘要：模板列表里那一行 */
  function summary(text) {
    const ps = parse(text);
    let nF = 0, nSeg = 0;
    ps.forEach(p => {
      if (p.bad) return;
      if (p.t === 'f') nF++;
      else if (p.t === 'seg') nSeg++;
    });
    /* 只报"这段里插了几个变量"。字数不算了（0.19.0）：
       模板是给人改、给机器读的，写的人关心的是"数齐了没有"，
       一旁不停跳动的字数只会让人以为它在限制什么。 */
    const parts = [];
    if (nSeg) parts.push(nSeg + ' 段成文');
    if (nF) parts.push(nF + ' 个数据');
    return parts.length ? parts.join(' · ') : '空模板';
  }

  /**
   * 保存前清理：去掉已失效的占位符（字段被删、成文键被改），保留文字。
   * 失效项**整段删除**而不是留个坏 token——留着的话生成时会蹦出 `{{f:xxx}}`，
   * 那比少一句话更难看。返回 {text, dropped}，设置页据此提示"清掉 n 个失效项"。
   *
   * 这里不再二次 slice(0, MAX_LEN)：调用方（settings.js 的 collect）已经
   * 在保存前用 tooLong 挡下超长段落，再剪一刀只会把占位符剪成 "{{f" 这种
   * 认不出的半截文字，然后原样进正文。长度上限只留一处判断。
   */
  function prune(text) {
    let dropped = 0;
    const gone = [];
    const out = parse(text).map(p => {
      if (p.bad) { dropped++; gone.push(String(p.s || '').slice(0, 40)); return ''; }
      if (p.t === 'text') return p.s;
      if (p.t === 'seg' && !(HT.AUTO || {})[p.key]) { dropped++; gone.push('seg:' + p.key); return ''; }
      if (p.t === 'f' && !(HT.FIELD_INDEX || {})[p.key]) { dropped++; gone.push(p.key); return ''; }
      return tokRaw(p);
    }).join('');
    /* gone 里是被删掉的那些键：只报"清掉 3 个"的话，用户不知道少的是哪半句话，
       也不知道该去哪一段找。设置页会把段标题和这几个键一起说出来。 */
    return { text: out, dropped, gone };
  }

  /**
   * 编辑器显示用的短标签（chip 上的字）。
   *
   * 只有"存在第二种写法"时才补后缀。默认四段里有二十来个标签，
   * 若每个都挂着「· 数字」「· 原文」，一段正文读起来像串了杂音——
   * 而那两个词只是说"这里是个数""这里是一句排好版的话"，
   * 正文本身已经说明这件事了。真正在选的是时间（11月11日 / 2026年11月11日 /
   * 11/11）和列表（全部 / 最多5个 / 只列名），那些地方才需要后缀。
   */
  function chipLabel(t) {
    if (!t) return '';
    if (t.k === 'seg') return '整段 · ' + t.label;
    const modes = (HT.modesOf ? HT.modesOf(t.key) : []).map(m => m.k);
    const isDefault = !modes.length || modes[0] === t.mode;
    return t.label + (!isDefault && t.modeLabel ? ' · ' + t.modeLabel : '');
  }

  Object.assign(HT, {
    TPL_MAX: MAX_LEN, autoOptions, parseTok, tokRaw, parse, render, needs,
    summary, prune, chipLabel, modeLabel
  });
})(typeof window !== 'undefined' ? window : globalThis);
