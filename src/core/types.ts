export const roles = ["Gemini", "GPT", "Antigravity", "Release"] as const;
export type Role = (typeof roles)[number];
export const reportTypes = [
  "只读审查",
  "问题分诊",
  "修复记录",
  "终检",
  "发版",
  "其他",
] as const;
export interface ProjectContext {
  id: string;
  name: string;
  repoPath: string;
  version: string;
  techStack: string;
  invariants: string;
  verifyCmds: string[];
  excludedPaths: string[];
  notes: string;
}
export interface PromptTemplate {
  id: string;
  role: Role;
  title: string;
  body: string;
  description: string;
}
export interface PhraseRule {
  id: string;
  from: string;
  to: string;
  enabled: boolean;
}
export interface ReportSummary {
  bugIds: string[];
  severity: Record<"P0" | "P1" | "P2", number>;
  conclusion: string;
  snippet: string;
}
export interface ReportInput {
  projectId: string;
  version: string;
  round: number;
  role: Role;
  type: (typeof reportTypes)[number];
  title: string;
  markdown: string;
}
export interface ReportRecord extends Omit<ReportInput, "markdown"> {
  id: string;
  summary: ReportSummary;
  createdAt: string;
  filePath: string;
}
export type ReportDetail = ReportRecord & { markdown: string };
export interface BackupBundle {
  schemaVersion: 1;
  projects: ProjectContext[];
  templates: PromptTemplate[];
  phraseRules: PhraseRule[];
  reports: ReportDetail[];
}
export const MAX_MARKDOWN = 512 * 1024;
export const MAX_BACKUP = 16 * 1024 * 1024;
export const MAX_REQUEST = 4 * 1024 * 1024;
