# Onboarding Guide: Orca

> 代码库分析文档（生成于 2026-11-29，基于当时的代码结构）

## Overview

Orca（stably.ai 出品，MIT 开源）是一个 **"Next-gen IDE for parallel agentic development"** —— 面向使用 Claude Code / Codex 等 agent CLI 的开发者。核心能力：Orca Bots（从 Slack/Linear/GitHub 接活，交付 tested PR）、Chat/Terminal 双模式跑 agent、coordinator 把大任务拆给多个 worker agent（各自独立 workspace）、远程主机/SSH/cloud VM、移动端 companion app。支持 macOS/Windows/Linux + iOS/Android。

## Tech Stack

| 层         | 技术                                                                                                | 版本                |
| ---------- | --------------------------------------------------------------------------------------------------- | ------------------- |
| 运行时     | Node（engines 锁定）                                                                                | 24                  |
| 包管理     | pnpm monorepo（desktop 主体） + `mobile/`、`cloud/` 为**独立 workspace**                            | pnpm 12.18          |
| 桌面       | Electron + electron-vite + electron-builder                                                         | Electron 45.4       |
| 前端       | React（含 React Compiler）+ Tailwind CSS 4 + **shadcn/ui**（new-york-v4）                           | React 19.2          |
| 状态管理   | **zustand**（slice 化全局 store）                                                                   | 5.1                 |
| Agent 集成 | `@anthropic-ai/claude-agent-sdk`、node-pty、`@xterm/*`、monaco、tiptap                              | -                   |
| 云后端     | **Hono + ws + Postgres**（`cloud/`，Orca Relay）                                                    | node >=24 <27       |
| 移动       | Expo + React Native（Metro 8081，desktop 在 6768 端口 host 移动端 RPC）                             | Expo 58 / RN 0.88   |
| 其他       | zod、i18next（8 语言）、ssh2、electron-updater                                                      | -                   |
| 工具链     | TypeScript 原生 tsc、vitest、Playwright（E2E）、oxlint/oxfmt（非 ESLint/Prettier）、ast-grep、husky | TS 7.0 / vitest 5.1 |

注意：`pnpm-workspace.yaml` 只含 `native/windows-*` 和 `src/packages/*`；`mobile/` 与 `cloud/` 各自带独立 lockfile（有意排除递归发现）。依赖补丁在 `config/patches/`，pnpmfile 为 `config/pnpmfile.cjs`。

## Architecture

Electron 三段式 + CLI + 云/移动端：

```
src/renderer (React, 4 入口: index/popout/space/web)
   │  zustand slices (src/renderer/src/store/)
   │  IPC（preload contextBridge）
src/preload  (src/preload/api/**/*-bridge.ts 按域组织，类型契约 api-types.ts)
   │
src/main  (163 个域模块: daemon/pty/native-chat/bots/workspaces/git/ssh/wsl/
   │       providers/browser/computer/skills/plugins/updater…)
   ├─► orcad daemon (src/main/daemon/，独立进程，重活+协议准入守卫)
   ├─► @orca/process-host (src/packages/process-host，desktop/cloud/mobile 三方复用)
   └─► native/ (17 个平台原生组件)

cloud/  Orca Relay（director 分配 cell，手机↔桌面各开 outbound WS，relay 拼帧；
        push: APNs/FCM；wire contract 在 cloud/packages/relay-contract）
mobile/ Expo RN companion app，经 relay 或 LAN 直连 desktop（端口 6768）
```

- **web 版**：`vite.web.config.ts` 纯 vite 构建 renderer，`src/renderer/src/web/web-preload-api.ts` 模拟与 Electron 相同的 preload API。
- **skills 三件套**：`skills/<name>/SKILL.md`（完整源）→ `skill-stubs/<name>.md`（发现 stub，指示运行 `ORCA skills get <name>`）→ `skill-guides/<name>.md`（版本化指南，构建时打包进 `src/cli/skills/bundled-skill-guides.ts`）。

## Key Entry Points

- **Main 进程**：`src/main/index.ts`（→ `out/main/index.js`）；辅助入口（daemon/backend/computer-sidecar/sqlite worker 等）统一登记在 `config/build-plugins/main-build-entry-points.ts`
- **Preload**：`src/preload/index.ts`（组装约 60 个域 bridge API）；guest preload：`browser-guest.ts`、`plugin-frame-guest.ts` 等
- **Renderer**：`src/renderer/src/main.tsx`（主窗口）、`popout.tsx`、`space.tsx`；web 版 `src/renderer/src/web/main.tsx`
- **CLI**：`src/cli/`（`orca` 命令：agents、bots、orchestration、jira、linear、slack、skills、hosts…）
- **构建配置**：`electron.vite.config.ts`（main 多入口 + dark-build 开关 + 编译期注入 ORCA_BUILD_IDENTITY 等；preload 全量打包；renderer oxc minify）

## Directory Map

```
src/            → Electron 应用主体（main/preload/renderer/shared/cli/packages）
src/shared/     → 213 个跨进程共享域模块（contracts、类型、纯逻辑），main/renderer 共用
cloud/          → Orca Relay 后端（独立 workspace：relay/relay-edge/relay-ingress/
                  relay-fence-broker/push/connector-wake + relay-contract 等包）
mobile/         → Expo/React Native 移动端（独立 workspace）
native/         → 平台原生：windows-{notifications,registry,security}（node-addon-api）、
                  computer-use-macos（Swift）、provider-exec（C）等
config/         → "第二大脑"：几乎所有构建/lint/typecheck/打包/审计脚本都住在 config/scripts/
tests/          → Playwright E2E（e2e/ + golden-journeys/）、component-fixtures、bench 工具
skills/ + skill-stubs/ + skill-guides/  → 内置 agent skills 源/stub/版本化指南
docs/           → STYLEGUIDE.md、agents-md-refs（AGENTS.md 引用的细则）、设计文档
examples/plugins/ → 插件示例；resources/ 打包资源；Casks/ Homebrew cask
```

## Request Lifecycle

典型路径（例：渲染进程打开一个 worktree 终端）：

1. renderer 的 zustand slice 调用 preload API（`src/preload/api/*-bridge.ts`）→ IPC → `src/main/workspaces` / `pty` 域模块
2. 重活下沉到 **orcad daemon**（`src/main/daemon/`，协议边界有 `check:daemon-protocol-crossing` 守卫）或 `@orca/process-host` → 启动 PTY
3. 会话 journal（SQLite worker）持久化
4. 移动端经 relay（`cloud/packages/relay-contract` 为共享 wire contract）或 LAN WebSocket（6768）订阅同一会话；push 通知走 `cloud/apps/push`

错误模型：共享层用域化 Error 子类（如 `src/shared/agent-launch/contracts/agent-launch-tab-closed.ts`），契约用 zod；渲染侧 `src/renderer/src/runtime/errors/ipc-error.ts`。

## Conventions

- **文件命名**：全 kebab-case；**禁止** `helpers/utils/common/misc/shared-stuff` 等空泛名，必须按具体域概念命名（如 `tab-group-state.ts`）
- **注释**：尽量不写，必须写则 1 行说明 why
- **状态管理**：zustand slice；写入走 `withStatusTransaction` 状态事务边界；30+ 个 `check:*-ratchet` 静态守卫锁死 store 读写模式、启动性能、进程边界
- **UI**：必须遵循 `docs/STYLEGUIDE.md` + token 源 `src/renderer/src/assets/main.css` + shadcn primitives（`src/renderer/src/components/ui/`）
- **Git**：trunk-based，仅 `main`；提交格式 `<type>(<scope>): <subject> (#PR)`（如 `perf(main): lazy-load ...`）
- **First-class citizens**：每个改动必须考虑跨平台（mac/linux/windows）、远程主机、移动端、folder workspace（非 git worktree 场景）

## Common Tasks

```bash
pnpm dev                  # build packages → native addons → electron-vite dev
pnpm dev:web              # web 版 dev
pnpm build                # build:desktop + build:native
pnpm build:mac|win|linux  # electron-builder 打包
pnpm check:changed        # ★ 统一门禁：format+lint+typecheck+受影响测试+ratchet（AGENTS.md 指定）
pnpm test                 # vitest；迭代用 pnpm test <file> --maxWorkers=2
pnpm test:e2e             # Playwright electron-headless；golden-journeys 走 test:e2e:*golden*
pnpm tc:node|tc:web|tc:cli  # 分目标 typecheck
pnpm fixtures:shot <id>   # 组件截图（无 Electron）
```

单元测试与源码同目录 `*.test.ts`；perf 契约 `*.performance.test.ts`。仓库哲学 "Tests are the exception"：只为解析器/安全边界/持久化/并发等高危逻辑写测试，UI 行为归 `tests/e2e/golden-journeys/`，顺手删低价值测试。

## Where to Look

| I want to...               | Look at...                                                                 |
| -------------------------- | -------------------------------------------------------------------------- |
| 加一个 renderer 功能       | `src/renderer/src/store/`（slice）+ `src/renderer/src/components/`         |
| 暴露新的 IPC API           | `src/preload/api/<domain>-bridge.ts` + 类型登记 `src/preload/api-types.ts` |
| 加 main 进程域逻辑         | `src/main/<domain>/`；重活放 daemon 或 process-host                        |
| 改移动端/云同步            | `mobile/`、`cloud/packages/relay-contract`（wire contract）                |
| 改 CLI 命令                | `src/cli/`                                                                 |
| 理解构建/守卫脚本          | `config/scripts/`（几乎所有 scripts 的实现地）                             |
| 平台相关代码               | 先读 `docs/agents-md-refs/cross-platform-support.md`                       |
| git/gh/source-control 相关 | 先读 `docs/agents-md-refs/git-workflow.md`                                 |

## ⚠️ 新人必读

1. 根目录 `AGENTS.md` 是权威规则（无 CLAUDE.md）；子目录级规则：`src/main/daemon/AGENTS.md`、`tests/AGENTS.md`、`tests/e2e/AGENTS.md`
2. **门禁**：完成后跑一次 `pnpm check:changed`（有缓存勿重复跑，禁止绕过 `--no-verify`）
3. **Electron UI 验证**：必须后台启动（`ORCA_BACKGROUND_LAUNCH=1`）、隐藏窗口 + CDP 截图、禁止抢焦点
4. `opencode.json` + `.mcp.json` 注册了 `orca-component-fixtures` MCP server 和自定义 `orca-typescript` LSP，供 agent 工具使用
