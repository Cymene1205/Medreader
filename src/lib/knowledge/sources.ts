export type KnowledgePart = {
  heading?: string;
  page?: number;
  text: string;
  aliases?: readonly string[];
};

const terms = [
  ["confidence-interval", "confidence interval", "置信区间", ["CI", "confidence intervals"], "用来表达估计值精度的区间。读论文时应将区间与点估计一起查看。"],
  ["hazard-ratio", "hazard ratio", "风险比", ["HR", "hazard ratios"], "比较两组在仍处于风险集中时，事件发生的瞬时速率。应与累积风险的比值区分。"],
  ["heart-rate", "heart rate", "心率", ["HR", "heart rates", "bpm"], "单位时间内心脏跳动的次数，论文中常以每分钟次数报告。"],
  ["risk-ratio", "risk ratio", "相对风险", ["RR", "relative risk"], "比较两组在特定时间段内发生某事件的概率之比。"],
  ["odds-ratio", "odds ratio", "比值比", ["OR", "odds ratios", "优势比"], "比较两组事件发生的比值。事件发生的比值等于概率除以一减概率。"],
  ["primary-outcome", "primary outcome", "主要结局", ["primary endpoint", "primary outcomes", "主要终点", "主要测量指标", "主要结局指标"], "研究预先指定最主要评估的结果。核对指标定义、测量时间和分析方法。"],
  ["secondary-outcome", "secondary outcome", "次要结局", ["secondary endpoint", "secondary outcomes", "次要终点"], "研究除主要结局外另行评估的指标。"],
  ["effect-size", "effect size", "效应量", ["effect estimate", "effect sizes", "效应大小"], "量化组间差异或关联大小的估计，例如均值差、风险差或风险比。"],
  ["p-value", "p-value", "P 值", ["p value", "p values", "显著性概率"], "在设定的统计模型和原假设下，得到至少与观测结果同样极端的检验统计量的概率。"],
  ["standard-deviation", "standard deviation", "标准差", ["SD"], "衡量观测值围绕其平均值的离散程度。"],
  ["standard-error", "standard error", "标准误", ["SE", "SEM"], "衡量统计估计量在重复抽样下的变异程度。"],
  ["cohort-study", "cohort study", "队列研究", ["cohort studies", "prospective cohort", "retrospective cohort"], "基于人群或样本队列考察暴露和之后出现的结局。"],
  ["case-control", "case-control study", "病例对照研究", ["case control study", "case-control studies"], "比较具有结局的病例和无该结局的对照在既往暴露上的差异。"],
  ["randomized-trial", "randomized controlled trial", "随机对照试验", ["RCT", "randomised controlled trial", "randomized trial"], "通过随机方法将参与者分配到不同研究组，以比较干预结果。"],
  ["confounding", "confounding", "混杂", ["confounder", "confounding variable", "混杂因素"], "某些因素同时关联暴露和结局，可能使观察到的暴露与结局关联偏离目标效应。"],
  ["baseline", "baseline", "基线", ["baseline characteristics", "基线特征"], "在干预或指定随访阶段开始前记录的测量或参与者特征。"],
  ["follow-up", "follow-up", "随访", ["follow up", "follow-up period"], "在纳入研究后持续观察或记录结局的过程，或该过程所处的时间段。"],
  ["blinding", "blinding", "盲法", ["masking", "double-blind", "盲态"], "在指定阶段使参与者、研究人员或结局评估者等角色不知道分组信息。"],
  ["sample-size", "sample size", "样本量", ["sample sizes", "样本大小"], "纳入研究或实际参与某项分析的观测单位数量。"],
  ["intention-to-treat", "intention-to-treat", "意向性治疗分析", ["ITT", "intention to treat"], "随机试验中按照参与者原始分组分析其结果的原则。"],
  ["gene-expression", "gene expression", "基因表达", ["expression level", "transcript abundance", "表达水平"], "基因信息形成有功能的 RNA 或蛋白产物的过程。阅读结果时应核对测量的是转录本还是蛋白。"],
  ["biomarker", "biomarker", "生物标志物", ["biological marker", "biomarkers"], "用于反映生物过程或对某种暴露、干预产生反应的可测量特征。"],
  ["control-group", "control group", "对照组", ["control groups", "comparison group"], "用来提供比较基准的组。其具体处理条件由研究设计决定。"],
  ["fold-change", "fold change", "倍数变化", ["fold-change", "log2 fold change", "log2FC"], "表示测量值相对参照的倍数。读图时应核对尺度是原始倍数还是对数转换后的倍数。"],
] as const;

export const dictionary = terms.map(([slug, english, chinese, aliases, definition]) => ({
  id: `term-${slug}`,
  kind: "dictionary",
  title: `${english} · ${chinese}`,
  aliases: [english, chinese, ...aliases],
  parts: [{ text: `${english} · ${chinese}\n常见写法：${aliases.join("、")}\n${definition}`, aliases: [english, chinese, ...aliases] }],
}));

export const references = [
  {
    id: "guide-study-design",
    kind: "reference",
    title: "流行病学研究设计阅读指南",
    sourceUrl: "https://www.cdc.gov/field-epi-manual/php/chapters/design-conduct-analyze-field-studies.html",
    parts: [
      { heading: "区分队列研究和病例对照研究", text: "队列研究从定义好的研究人群出发，比较不同暴露组的结局。病例对照研究从病例和对照组出发，比较既往暴露。判断设计时先看样本是根据暴露、结局还是其他条件选出的。", aliases: ["cohort study", "case-control study", "研究设计"] },
      { heading: "观察性证据与混杂", text: "阅读暴露与结局的关联时，先查看作者选取了哪些混杂因素、何时测量、怎样调整，再比较粗估计与调整估计。报告经调整的关联并不自动证明因果关系。", aliases: ["observational study", "confounding", "adjusted estimate", "混杂因素"] },
      { heading: "识别效应指标", text: "风险比比较预定时间段的事件概率。比值比比较事件发生的比值。两者的含义取决于研究设计及事件发生频率，阅读时应同时记录指标名称和参照组。", aliases: ["risk ratio", "odds ratio", "RR", "OR"] },
    ],
  },
  {
    id: "guide-trial-results",
    kind: "reference",
    title: "随机试验结果阅读指南",
    sourceUrl: "https://www.bmj.com/content/389/bmj-2024-081123.full",
    parts: [
      { heading: "核对预先指定的结局", text: "从方法部分找出预先指定的主要结局和测量时间。到结果部分核对各组纳入分析的人数、相应时间点的结果及是否有缺失数据。必要时查看试验注册或方案。", aliases: ["primary outcome", "primary endpoint", "主要结局", "RCT"] },
      { heading: "解读效应估计与精度", text: "将点估计和置信区间一起阅读，核对效应方向、效应量和测量单位。二分类结局还可联合阅读绝对和相对效应，以理解结果在研究样本中的含义。", aliases: ["confidence interval", "effect estimate", "CI", "置信区间"] },
    ],
  },
  {
    id: "guide-gene-expression",
    kind: "reference",
    title: "基因表达结果阅读指南",
    sourceUrl: "https://www.cancer.gov/publications/dictionaries/cancer-terms/def/gene-expression",
    parts: [
      { heading: "确认图表测的是哪一层", text: "基因表达证据可以来自 RNA、蛋白丰度或功能读出。阅读表达图时，先在图注和方法中确认具体测量对象，再判断作者的结论覆盖到哪一层。", aliases: ["gene expression", "RNA abundance", "protein abundance", "基因表达"] },
      { heading: "确认倍数变化的参照", text: "读倍数变化图时，先找参照组或参照条件，再核对横纵轴的单位、是否采用对数尺度以及误差条所代表的统计量。", aliases: ["fold change", "log2 fold change", "倍数变化"] },
    ],
  },
];

export const bundledDocuments = [...dictionary, ...references];
