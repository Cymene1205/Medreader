/**
 * MedReader · CNS 发表指南 — 类型定义
 *
 * 设计原则：答案、考点、干扰项解释一律不下发到客户端，
 * 只有提交后由 /api/cns/answer 返回。
 */

export type CnsQuestionKind =
  | "single_choice"
  | "data_choice"
  | "short_answer"
  | "chain_fill";

export type CnsOption = { key: string; text: string };

export type CnsRubricItem = { id: string; point: string; weight: number };

export type CnsStage = { id: string; label: string; caption: string };

export type CnsTier = { min: number; journal: string; note: string };

export type CnsBackgroundBlock = { label: string; text: string };

export type CnsSource = {
  journal: string;
  year: number;
  volume: string;
  doi: string;
  title: string;
  authors: string;
  correction?: string;
  cover?: { src: string; alt: string };
};

/** 读数据题可以直接挂原文图（public 下的路径），有图时播放器不再显示 data 文字 */
export type CnsQuestionImage = { src: string; caption?: string };
export type CnsTrack = "full" | "quick";
export type CnsEvidence = { label: string; href: string; paperPage?: number };

/** 存储态题目（含答案），只在服务端流转 */
export type CnsQuestion = {
  id: string;
  stage: string;
  kind: CnsQuestionKind;
  title: string;
  lead: string;
  embed: string;
  data: string;
  image?: CnsQuestionImage;
  stem: string;
  options: CnsOption[];
  wordbank?: string[];
  slots?: { id: string; label: string }[];
  grading?: "reflection";
  evidence?: CnsEvidence[];
  /** 单选/数据题：正确选项 key */
  answer: string | null;
  /** 链式填空：每空的正确值 */
  chainAnswer?: string[];
  /** 开放题：参考答案文本 */
  reference: string;
  /** 干扰项解释：key → 为什么错（提交后才下发，且只下发被选中的那个） */
  why: Record<string, string>;
  teach: string;
  newFlaw: string;
  note: string;
  rubric: CnsRubricItem[];
};

/** 下发态题目（无答案） */
export type CnsPublicQuestion = Omit<
  CnsQuestion,
  "answer" | "chainAnswer" | "reference" | "why" | "teach" | "newFlaw" | "rubric" | "evidence" | "note"
>;

export type CnsCaseSeed = {
  schemaVersion: number;
  version?: number;
  slug: string;
  title: string;
  subtitle: string;
  summary: string;
  estimatedMinutes: number;
  quick?: { estimatedMinutes: number; questionIds: string[]; reflectionIds?: string[] };
  source: CnsSource;
  background: { blocks: CnsBackgroundBlock[]; paradox: string };
  stages: CnsStage[];
  questions: CnsQuestion[];
  tiers: CnsTier[];
};

export type CnsQState = {
  attempts: number;
  correctFirst: boolean;
  revealed: boolean;
  passed: boolean;
  ms?: number;
  lastChoice?: string;
  lastText?: string;
  lastSlots?: string[];
  draftText?: string;
  lastGrade?: CnsGrade;
  firstMistake?: { choice?: string; text?: string; slots?: string[]; feedback?: string };
};

export type CnsAttemptState = {
  states: Record<string, CnsQState>;
  startedAt: string;
  runId?: string;
  finishedAt?: string;
};

export type CnsGrade = {
  verdict: "pass" | "partial" | "fail";
  score: number;
  total: number;
  hit: string[];
  miss: string[];
  feedback: string;
  corrected?: string;
  degraded?: boolean;
};

/** /api/cns/answer 的响应 */
export type CnsAnswerResponse = {
  correct: boolean;
  revealed: boolean;
  passed: boolean;
  answerText: string | null;
  reference: string | null;
  teach: string;
  why: string | null;
  newFlaw: string | null;
  grade: CnsGrade | null;
  evidence: CnsEvidence[];
  state: CnsQState;
  /** 全部通过时揭晓原文信息 */
  reveal: CnsSource | null;
  finishedAt?: string;
  answeredCount: number;
  firstPassCount: number;
  total: number;
  finished: boolean;
};
