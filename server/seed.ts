import type { BackupBundle } from "../src/core/types";
const background = `## 项目背景
- 项目名称：{{project_name}}
- 仓库路径：{{repo_path}}
- 当前版本：{{version}}

## 范围与约束
- 项目约束：{{invariants}}
- 排除路径：{{excluded_paths}}`;
const verify = `## 验证命令
{{verify_cmds}}`;
export function seed(): BackupBundle {
  return {
    schemaVersion: 1,
    projects: [
      {
        id: "diskdesk",
        name: "DiskDesk",
        repoPath: "D:\\codex\\磁盘管理",
        version: "v1.3.7",
        techStack: "C# 5 / WPF / .NET Framework 4.x",
        invariants:
          "不引入第三方运行时依赖。仅用临时目录和模拟数据，SMART 只读，禁止真实分区操作或触发 UAC。",
        verifyCmds: ["powershell -File .\\build.ps1"],
        excludedPaths: [".git/", "bin/", "obj/", "RelayDesk/"],
        notes: "示例档案。开始前核对版本及本机路径。",
      },
    ],
    templates: [
      {
        id: "review",
        role: "Gemini",
        title: "全仓库只读 Code Review",
        description: "定位可复现的缺陷，按影响分级。",
        body: `# 全仓库只读 Code Review

请以资深代码审查工程师的身份，对「{{project_name}}」做一次全仓库只读审查。
只阅读代码和已有记录，不修改文件，不运行会写入磁盘的命令。

${background}

## 审查重点
{{focus}}

${verify}
仅列出建议的验证步骤，区分已观察的事实和待验证的推断。

## 输出要求
1. 首段给出结论，说明哪些模块仍有风险。
2. 用 BUG-01、BUG-02 依次编号，每项标注 P0、P1 或 P2。
3. 列出文件和行号、触发条件、实际影响与最小复现步骤。
4. 合并重复问题，给出修复建议，保留尚未确认的疑点。

## 补充说明
{{extra}}`,
      },
      {
        id: "fix",
        role: "Antigravity",
        title: "分批 Bug 修复单",
        description: "按已确认的编号分批修改与验证。",
        body: `# 分批 Bug 修复单

${background}

## 本批已确认的问题
{{bugs}}

逐项确认复现条件，先补回归用例，再做最小修改。保留已有改动，不处理本批以外的问题。
${verify}
仅在隔离环境中验证。逐项记录编号、修改文件、测试结果和遗留问题。未经授权不提交、不推送、不发布。`,
      },
      {
        id: "gate",
        role: "GPT",
        title: "二轮/三轮终检放行",
        description: "复核旧问题并分诊新增问题。",
        body: `# 第 {{round}} 轮终检

${background}

## 上轮问题与修复记录
{{previous_report}}

只读复核修复证据，逐项给出已解决、未解决或待确认。新增问题用 NEW-01 起编号并标明严重级别。
${verify}
对照实际验证记录，指出覆盖缺口。首段写明是否建议放行和阻塞原因，不落盘修改。`,
      },
      {
        id: "release",
        role: "Release",
        title: "版本发版收官",
        description: "整理放行证据和发布清单。",
        body: `# {{project_name}} {{version}} 版本发版收官

${background}

## 终检结论
{{decision}}

${verify}
核对版本、变更记录、构建产物和测试结果，列出未通过项、回滚步骤及发布说明草稿。缺少证据时暂停放行。仅准备清单，实际打标签、推送与发布须另行授权。`,
      },
    ],
    phraseRules: [
      { id: "review-all", from: "地毯式排查", to: "全面检查", enabled: true },
      {
        id: "rewrite",
        from: "推倒重来",
        to: "重新设计实现方案",
        enabled: true,
      },
      { id: "force", from: "强行修改", to: "按约束调整", enabled: true },
      { id: "bad-code", from: "垃圾代码", to: "需要改进的代码", enabled: true },
    ],
    reports: [],
  };
}
