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
  // 常用检验指标
  ["cbc", "complete blood count", "血常规", ["CBC", "全血细胞计数"], "一组描述血细胞数量和特征的检验项目，包括白细胞计数、血红蛋白和血小板计数等。"],
  ["erythrocyte", "red blood cell", "红细胞", ["RBC", "erythrocyte", "red blood cells"], "含血红蛋白、承担氧运输的血细胞。表格中的 RBC 常指红细胞计数。"],
  ["leukocyte", "white blood cell", "白细胞", ["WBC", "leukocyte", "leucocyte", "white blood cells"], "参与免疫防御的一类血细胞。读分类计数时要区分绝对数量和百分比。"],
  ["platelet", "platelet", "血小板", ["PLT", "platelets", "thrombocyte"], "参与止血的血细胞碎片。PLT 通常表示单位体积血液中的血小板数。"],
  ["hemoglobin", "hemoglobin", "血红蛋白", ["Hb", "Hgb", "haemoglobin"], "红细胞中运输氧的蛋白质。对照文献时注意 g/dL 与 g/L 的换算。"],
  ["hematocrit", "hematocrit", "红细胞压积", ["Hct", "haematocrit", "红细胞比容"], "红细胞体积占全血体积的比例，可用小数或百分数表示。"],
  ["albumin", "albumin", "白蛋白", ["ALB", "serum albumin", "血清白蛋白"], "主要由肝脏合成的血浆蛋白。注意论文报告的样本来自血液还是尿液。"],
  ["creatinine", "serum creatinine", "血清肌酐", ["SCr", "creatinine", "血肌酐"], "肌肉代谢产生的肌酐在血清中的浓度，常用于估算肾小球滤过率。"],
  ["egfr", "estimated glomerular filtration rate", "估算肾小球滤过率", ["eGFR", "估计肾小球滤过率"], "通过肌酐或胱抑素 C 等指标估算的肾脏滤过功能。比较结果时核对估算公式和单位。"],
  ["crp", "C-reactive protein", "C 反应蛋白", ["CRP", "C反应蛋白", "C reactive protein"], "肝脏在炎症反应中合成的蛋白质。浓度变化可反映炎症程度，单凭数值难以定位病因。"],
  ["hba1c", "glycated hemoglobin", "糖化血红蛋白", ["HbA1c", "hemoglobin A1c", "A1C"], "反映此前约两到三个月平均血糖水平的指标。读表时注意区分百分比与 mmol/mol。"],
  ["egfr-receptor", "epidermal growth factor receptor", "表皮生长因子受体", ["EGFR", "表皮生长因子受体蛋白"], "细胞表面参与调节生长与存活信号的受体蛋白。文献中也常以同名缩写指编码该受体的基因。"],
  // 诊断与预测模型
  ["sensitivity", "sensitivity", "灵敏度", ["真阳性率", "敏感度", "true positive rate"], "按参考标准判断有目标疾病的人中，待评价试验结果为阳性的比例。"],
  ["specificity", "specificity", "特异度", ["真阴性率", "特异性", "true negative rate"], "按参考标准判断无目标疾病的人中，待评价试验结果为阴性的比例。"],
  ["ppv", "positive predictive value", "阳性预测值", ["PPV", "阳性预报值"], "检测结果为阳性的人中，按参考标准确有目标疾病的比例。受研究人群患病率影响。"],
  ["npv", "negative predictive value", "阴性预测值", ["NPV", "阴性预报值"], "检测结果为阴性的人中，按参考标准确无目标疾病的比例。比较研究时须考虑人群差异。"],
  ["index-test", "index test", "待评价试验", ["index tests", "待评价检测"], "诊断准确性研究中需要评价的检测、评分或检查方法。"],
  ["reference-standard", "reference standard", "参考标准", ["参照标准", "reference standards"], "研究用来判断目标状况是否存在的依据。应核对其定义以及哪些受试者接受了验证。"],
  ["roc", "receiver operating characteristic curve", "受试者工作特征曲线", ["ROC", "ROC curve", "ROC曲线"], "以假阳性率为横轴、真阳性率为纵轴，展示不同判定阈值下的表现。"],
  ["auroc", "area under the ROC curve", "ROC 曲线下面积", ["AUROC", "AUC", "ROC AUC", "ROC曲线下面积"], "概括模型区分阳性与阴性个体的能力。药代动力学文献中的 AUC 也可指浓度随时间变化的曲线下面积。"],
  ["calibration", "calibration", "校准度", ["calibration plot", "校准曲线"], "预测概率与实际观察到的事件频率相符的程度。可按风险区间查看高估或低估。"],
  ["discrimination", "discrimination", "区分度", ["discriminative ability", "判别能力"], "模型给发生结局者和未发生结局者排出不同风险顺序的能力。"],
  ["external-validation", "external validation", "外部验证", ["external evaluation", "外部评价"], "用独立于模型开发的数据评价其表现，例如其他医院或其他时期的数据。"],
  ["internal-validation", "internal validation", "内部验证", ["internal evaluation", "内部评价"], "在模型开发所用的数据来源内，通过重抽样等方法评估模型表现及其乐观偏差。"],
  // 效应量与证据综合
  ["risk-difference", "risk difference", "风险差", ["RD", "absolute risk difference", "绝对风险差"], "同一时间范围内两组事件概率之差。结果的正负取决于相减的顺序。"],
  ["nnt", "number needed to treat", "需治疗人数", ["NNT", "NNTB", "获益需治疗人数"], "与对照相比，在指定时间内平均多一人获益所需干预的人数。须同时给出结局和时间范围。"],
  ["md", "mean difference", "均值差", ["MD", "均数差", "difference in means"], "两组均值相减所得的差，保留原测量单位。需确认使用的是终点值还是相对基线的变化值。"],
  ["smd", "standardized mean difference", "标准化均值差", ["SMD", "standardised mean difference", "标准化均数差"], "以标准差为单位表达的组间均值差，常用于合并采用不同量表测量同一概念的研究。"],
  ["allocation-concealment", "allocation concealment", "分配隐藏", ["concealment of allocation", "分配隐匿"], "在受试者正式分组前，避免招募人员提前知道下一次分组结果的措施。"],
  ["risk-of-bias", "risk of bias", "偏倚风险", ["RoB", "RoB 2", "偏倚风险评估"], "研究设计、实施、分析或报告中的问题使特定结果出现系统性偏差的可能性。"],
  ["systematic-review", "systematic review", "系统评价", ["systematic reviews", "系统综述"], "围绕明确问题，按预先制定的方法检索、筛选、评价并综合研究证据。"],
  ["meta-analysis", "meta-analysis", "荟萃分析", ["meta analysis", "meta-analyses", "Meta分析", "元分析"], "采用统计方法合并多项研究结果。需要先判断各研究回答的问题是否足够接近。"],
  ["forest-plot", "forest plot", "森林图", ["forest plots", "森林图解读"], "逐行展示各研究效应估计及区间的图。合并结果常用菱形表示。"],
  ["heterogeneity", "heterogeneity", "异质性", ["between-study heterogeneity", "研究间异质性"], "研究之间在人群、设计或效应等方面的差异。统计异质性关注超出抽样误差所能解释的效应差异。"],
  ["prediction-interval", "prediction interval", "预测区间", ["prediction intervals", "预测范围"], "随机效应荟萃分析中，描述类似新研究的真实效应可能所在的范围，需结合模型假设解读。"],
  ["funnel-plot", "funnel plot", "漏斗图", ["funnel plots", "漏斗图不对称"], "展示研究效应估计与精度或样本规模关系的散点图。不对称可能有多种原因。"],
  ["publication-bias", "publication bias", "发表偏倚", ["发表偏性", "publication biases"], "当研究结果的方向或大小影响其发表机会时，已发表证据可能系统性偏离全部研究结果。"],
  ["sensitivity-analysis", "sensitivity analysis", "敏感性分析", ["sensitivity analyses", "敏感度分析"], "调整关键假设或分析选择后重复计算，考察主要结论对这些选择的依赖程度。"],
  ["certainty", "certainty of evidence", "证据确定性", ["certainty of the evidence", "GRADE", "证据质量"], "对某项结局的效应估计有多大把握。GRADE 将其分为高、中、低和极低四级。"],
  ["mesh", "Medical Subject Headings", "医学主题词", ["MeSH", "MeSH terms", "医学主题词表"], "美国国家医学图书馆维护的受控词表。检索时可搭配题名和摘要中的自由词。"],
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
  {
    id: "guide-pubmed-search",
    kind: "reference",
    title: "PubMed 检索｜从主题词到可复现的检索式",
    sourceUrl: "https://pubmed.ncbi.nlm.nih.gov/help/",
    parts: [
      { heading: "用两条路径找同一概念", text: "先在 MeSH 中确认规范主题词，再从几篇相关论文的标题和摘要里找出常见拼写与缩写。同一概念用 OR 合并，不同概念用 AND 连接。例如用 (Hypertension[mh] OR hypertension[tiab]) AND exercise[tiab] 试查，再检查已知相关论文是否出现。", aliases: ["MeSH", "主题词", "自由词", "检索策略", "PubMed"] },
      { heading: "保存检索过程", text: "打开 Advanced 的检索历史，展开 Search Details，核对系统如何处理每个词。记录检索日期、完整检索式、筛选条件和命中数。若漏掉新近论文，检查是否使用了依赖主题词标引的筛选条件。", aliases: ["Search Details", "检索历史", "自动词语映射"] },
    ],
  },
  {
    id: "guide-prisma-flow",
    kind: "reference",
    title: "PRISMA 2020｜读懂系统综述的筛选流程",
    sourceUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC8005925/",
    parts: [
      { heading: "把研究问题和纳入标准对齐", text: "对干预类综述，先写出研究人群、干预、比较和结局，再对照纳入标准与实际纳入研究。若标题写的是所有成年人，样本却主要来自住院老年人，记录下这种适用范围的差别。", aliases: ["PICO", "系统评价", "纳入标准", "eligibility criteria"] },
      { heading: "分清记录、报告和研究", text: "沿流程图核对去重、初筛、全文获取和排除原因。一项试验可能同时发表主要结果和长期随访。若 12 篇报告只对应 9 项研究，需进一步核对同一批参与者在同一结局中是否被重复计入。", aliases: ["PRISMA", "flow diagram", "流程图", "重复发表"] },
    ],
  },
  {
    id: "guide-stard-accuracy",
    kind: "reference",
    title: "STARD 2015｜从四格表读诊断准确性",
    sourceUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5128957/",
    parts: [
      { heading: "先看人群和判定标准", text: "找到待评价试验、参考标准和阳性阈值。核对阈值是否提前指定，判读时能否看到另一项检查的结果，以及结果不确定或未接受验证的人去了哪里。", aliases: ["STARD", "index test", "reference standard", "阈值"] },
      { heading: "换分母，换问题", text: "假设 100 人中有 20 人按参考标准患病，检出 16 人，另有 8 人假阳性。灵敏度是 16/20，即 80%。阳性预测值是 16/24，约 67%。前者从患病者出发，后者从检测阳性者出发。", aliases: ["灵敏度", "特异度", "PPV", "NPV", "四格表", "sensitivity"] },
    ],
  },
  {
    id: "guide-tripod-models",
    kind: "reference",
    title: "TRIPOD+AI｜评估临床预测模型的表现",
    sourceUrl: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11019967/",
    parts: [
      { heading: "找出模型在哪些人身上接受检验", text: "标出预测时点、目标结局与时间范围。核对预测变量在使用模型的那一刻能否获得。再查看评估数据来自开发样本的内部重抽样、另一个时期，还是其他医疗机构。", aliases: ["TRIPOD", "预测模型", "机器学习", "外部验证", "internal validation"] },
      { heading: "把排序和概率分开看", text: "先用区分度判断模型能否把发生事件的人排在较高风险位置，再看校准图。若预测风险约为 20% 的一组人实际只有 10% 发生事件，说明在该区间模型高估了风险，即使整体 AUC 很高也要记录这一点。", aliases: ["AUC", "AUROC", "discrimination", "calibration", "校准度"] },
    ],
  },
  {
    id: "guide-effect-measures",
    kind: "reference",
    title: "效应量选择｜均值差、标准化均值差与风险差",
    sourceUrl: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-06",
    parts: [
      { heading: "连续结局先看量表", text: "两项研究均用同一量表时，均值差可以直接读作相差多少分。若不同量表测量同一概念，标准化均值差可把差异转为标准差单位。合并前先确认高分代表改善还是恶化。", aliases: ["MD", "SMD", "mean difference", "标准化均数差"] },
      { heading: "二分类结局先看参照组", text: "假设事件率为干预组 12%、对照组 15%。按干预组减对照组，风险差为 −3 个百分点。按干预组除以对照组，风险比为 0.80。记录效应量时写明事件定义，尤其要区分康复和复发。", aliases: ["risk difference", "RD", "RR", "二分类结局"] },
    ],
  },
  {
    id: "guide-rob2",
    kind: "reference",
    title: "RoB 2｜逐项判断随机试验的偏倚风险",
    sourceUrl: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-08",
    parts: [
      { heading: "从分组到实际干预", text: "先选定要评价的结局、时间点和效应。查阅随机序列的生成方式、分配前能否预知下一组，以及分组后是否出现影响结果的干预偏离。把每项判断对应到原文或方案的具体位置。", aliases: ["RoB 2", "随机化", "分配隐藏", "allocation concealment"] },
      { heading: "从缺失数据到结果选择", text: "比较各组失访原因，追问缺失是否可能与真实结局有关。再看测量方法和评估者是否知晓分组。最后对照注册方案与统计分析计划，核对作者从多个量表、时间点或分析中选择了哪些结果。", aliases: ["missing outcome data", "失访", "选择性报告", "盲法"] },
    ],
  },
  {
    id: "guide-forest-plot",
    kind: "reference",
    title: "森林图｜合并效应、异质性与预测区间",
    sourceUrl: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-10",
    parts: [
      { heading: "沿横轴读单项研究", text: "先确认无效线的位置。比值指标通常取 1，差值指标通常取 0。看每行方块的位置、横线范围和研究权重，最后再读合并菱形。左右哪一侧有利取决于事件定义和分组顺序。", aliases: ["forest plot", "森林图", "无效线", "置信区间"] },
      { heading: "判断平均结果能说明什么", text: "如果效应方向不同，先比较各研究的人群、干预剂量与随访时间。结合 I² 和研究间方差阅读异质性。随机效应模型的合并置信区间反映平均效应的精度，预测区间则提示类似新研究中真实效应可能的范围。", aliases: ["I²", "I2", "异质性", "prediction interval", "随机效应模型"] },
    ],
  },
  {
    id: "guide-missing-evidence",
    kind: "reference",
    title: "漏斗图｜识别小样本效应与缺失证据",
    sourceUrl: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-13",
    parts: [
      { heading: "检查哪些结果没有出现", text: "将试验注册记录、研究方案和论文逐项比对。记录已完成却找不到结果的研究，以及论文提到测量、却没有给出可合并数据的结局。进一步查看结果缺失是否可能与效应方向有关。", aliases: ["missing evidence", "发表偏倚", "未报告结局"] },
      { heading: "谨慎解释不对称", text: "观察小型研究的效应是否系统性偏向一侧。漏斗图不对称可能来自选择性发表，也可能来自人群差异、方法差异或偶然波动。研究很少时，图形和统计检验能提供的信息都有限。", aliases: ["funnel plot", "small-study effects", "小样本效应", "漏斗图"] },
    ],
  },
  {
    id: "guide-grade-summary",
    kind: "reference",
    title: "GRADE｜逐行阅读证据概要表",
    sourceUrl: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-14",
    parts: [
      { heading: "每个结局单独读", text: "先核对表头的人群、干预和对照，再逐行记录随访时长、参与者人数、相对效应和每千人的绝对变化。同一综述里，死亡和生活质量可能有不同的证据确定性。", aliases: ["GRADE", "Summary of findings", "SoF", "证据确定性"] },
      { heading: "沿脚注找判断依据", text: "把降级说明对应到偏倚风险、不一致性、间接性、不精确性或发表偏倚。例如区间同时容纳明显获益和可能伤害时，查看作者怎样解释不精确性。将效应大小和证据确定性分开记录。", aliases: ["imprecision", "不精确性", "间接性", "证据分级"] },
    ],
  },
  {
    id: "guide-absolute-benefit",
    kind: "reference",
    title: "绝对获益｜从基线风险读懂 NNT",
    sourceUrl: "https://www.cochrane.org/authors/handbooks-and-manuals/handbook/current/chapter-15",
    parts: [
      { heading: "把相对变化换成每千人的差异", text: "假设一年内某不良事件风险从 10% 降至 8%，相对降低 20%，绝对降低 2 个百分点。换成相同分母，一年内每千人预计少发生 20 例。用绝对风险降低值的倒数计算，NNT 为 50。", aliases: ["NNT", "需治疗人数", "absolute risk reduction", "ARR"] },
      { heading: "换人群时重新核对", text: "如果另一人群的基线风险为 2%，假定风险比仍为 0.8，则一年风险降至 1.6%，每千人少 4 例，NNT 变为 250。引用 NNT 时一并记录比较对象、结局、时间范围和估计的不确定性。", aliases: ["基线风险", "baseline risk", "绝对效应", "相对效应"] },
    ],
  },
];

export const bundledDocuments = [...dictionary, ...references];
