# RelayDesk Desktop v0.2.0

RelayDesk 在本机整理多 AI 开发中的项目约束、提示词和审查报告。它不调用模型，不执行仓库命令，也不读取项目路径下的源文件。

## Windows 桌面版

从 [GitHub Releases](https://github.com/zqs534/RelayDesk/releases) 下载 Windows x64 独立应用或安装包。同一版本的 `SHA256SUMS.txt` 列出两个文件的校验值。本版未签名。

双击 `src-tauri/target/release/relaydesk.exe` 即可启动。也可使用 `src-tauri/target/release/bundle/nsis/RelayDesk_0.2.0_x64-setup.exe` 安装到当前用户。运行时使用 Windows WebView2，无需 Node.js、Rust 或本地 HTTP 服务。第二次启动会唤醒已有窗口。

桌面版默认把业务数据写入 `%APPDATA%\com.zqs534.relaydesk\data`。要便携使用，将 EXE 放入可写目录，在同目录创建空的 `portable.flag`，或启动时加 `--portable`。这两种方式都使用 EXE 同级的 `data\`。若设置了 `RELAYDESK_DATA_DIR`，则优先使用该路径。更改路径后请完全退出并重启。可在「备份与恢复」核对或打开当前目录。

已有 Web 数据不会自动迁移。建议先从 Web 版导出完整 JSON，在桌面版核对目标目录、备份当前内容，再确认恢复。两端可以轮流读写同一数据目录，请勿同时写入。

### 开发与打包

在 Windows x64 上准备 Node.js、Rust stable MSVC、Visual Studio C++ Build Tools、Windows SDK 和 WebView2。首次运行 `npm ci`。在项目根目录选择相应命令。

| 命令 | 用途 |
| --- | --- |
| `npm run desktop:dev` | 启动 Vite 127.0.0.1:1420 和 Tauri 开发窗口 |
| `npm run desktop:build` | 严格类型检查、构建前端、编译原生 EXE、生成 NSIS 安装包 |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust 文件存储、命令路由和兼容性测试 |
| `npm test` | 原有核心与 Web 服务测试 |

桌面版由 `src/api.ts` 选择 Tauri IPC，`src-tauri/src/api.rs` 处理请求，`store.rs` 管理文件与恢复日志。报告对比复用 `src/core/diff.ts`。更新 Web 端契约或种子时，同步核对 Rust 校验、报告解析及 `src-tauri/src/seed.json`。

在干净的 PowerShell 会话中打公开发行包时，可先映射 Rust 编译路径，避免把开发者主目录写入依赖的诊断信息。以下设置只影响当前会话。

```powershell
$env:CARGO_ENCODED_RUSTFLAGS = @(
    "--remap-path-prefix=$env:USERPROFILE=home"
    "--remap-path-prefix=$((Get-Location).Path)=relaydesk"
) -join [char]31
npm run desktop:build
```

## Web 版启动

使用 Node.js 22.13 或以上版本。项目自带 npm 锁文件，首次安装和启动可在本目录执行以下命令。

```powershell
npm ci
npm run dev
```

打开 Vite 输出的本机地址。前端默认尝试 5173，已占用时会顺延。API 只监听 `127.0.0.1:4789`。在当前 PowerShell 会话中设置以下变量后再启动，可以切换端口和数据目录。

```powershell
$env:RELAYDESK_PORT = '4797'
$env:RELAYDESK_DATA_DIR = Join-Path $env:LOCALAPPDATA 'RelayDesk\data'
npm run dev
```

- `npm run server` 单独运行 Node API。
- `npm test` 运行 Vitest。每个 API 用例使用独立的临时目录和随机回环端口。
- `npm run build` 严格检查前端、服务端和测试代码，然后生成前端 `dist/`。生产静态资源需要同源的 `/api` 转发或桌面适配器。

## 使用顺序

1. 在「项目约束」里核对示例版本与路径，或新建项目。命令和排除路径每行写一项。
2. 在「Prompt 工坊」选角色和模板。用 `{{focus}}` 这类变量添加输入框。内置变量为 `project_name`、`repo_path`、`version`、`invariants`、`verify_cmds`、`excluded_paths`。技术栈和约束合并到 `invariants`。未填项保留占位符，复制前会提示确认。
3. 「术语规则」保存后对全部模板生效。替换仅改变当前预览与复制内容。切换模板、项目或页面前，请先复制需要保留的临时输入。
4. 在「报告归档」选择「导入报告」，拖入、选择 UTF-8 Markdown 或粘贴文本。勾选两份报告，先勾选的在左边。搜索覆盖当前项目的完整正文。
5. 在「备份与恢复」下载包含所有正文的 JSON。恢复会替换当前全部项目、模板、规则及归档，操作前先另存现有备份。

## 文件与维护

默认的 `data/` 只在空目录初始化。项目、模板、规则和报告索引分别保存在 `projects.json`、`templates.json`、`phrase-rules.json`、`reports/index.json`。正文保存在 `reports/<id>.md`。单份报告上限 512 KiB，常规 JSON 请求上限 4 MiB，完整数据按缩进后的备份计最多 16 MiB。

同一目录只运行一个服务实例。写入时的 `.pending.json` 用来在重启时继续未完成的提交。请勿在运行时手改数据。遇到损坏时，停止服务并保留原目录副本，在新的空目录启动，再从有效备份恢复。明文备份包含路径和报告内容，请妥善存放。

前端入口在 `src/main.tsx`，双端传输适配器在 `src/api.ts`。共享协议和纯函数在 `src/core/`，Web 版的 Node 路由与文件存储在 `server/`。
