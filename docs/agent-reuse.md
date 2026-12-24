# 面向 Agent 的复用说明与集成链路

[English](agent-reuse.en.md) · [中文首页](../README.md) · [AGENTS.md](../AGENTS.md) · [llms.txt](../llms.txt) · [在线编排台](https://qits.yuxuan.wiki/#play) · [互动介绍页](https://yuxuan6426.github.io/q-its-studio/)

Q-ITS 不只是给人点按的网页编排台，同时也是一套**零密钥优先、契约清晰、可离线复算**的量子电路验证与教学资产库。任何 Coding Agent（Google Antigravity、Codex、Claude Code、Cursor 等）或自动化流水线，都可以按本文档中的四条标准链路直接驱动、核验或按 Apache-2.0 协议抽取复用其中模块。

## 标准发现入口

Agent 接手仓库或引用外部文档时，按以下顺序读取即可在最短上下文内掌握全局：

1. **[`AGENTS.md`](../AGENTS.md)** — 运行红线、目录地图、标准命令与任务路由。
2. **[`llms.txt`](../llms.txt)**（Pages 站点同步提供 [`https://yuxuan6426.github.io/q-its-studio/llms.txt`](https://yuxuan6426.github.io/q-its-studio/llms.txt)）— 机器可读的公开直链索引。
3. **本文档（`docs/agent-reuse.md`）** — 四条可执行复用链路、本地 HTTP/JSON 契约与标准 Prompt。

---

## 链路一：隔离环境一键启动与健康核验

适合让 Agent 在全新机器上拉起可复现的本机编排台，全程只绑定回环地址 `127.0.0.1`，不触碰宿主机全局 Node/Python 环境，也不需要任何 API Key。

```bash
# 1. 克隆到固定永久目录（避免临时目录或按日期生成的会话目录）
mkdir -p "$HOME/Projects"
git clone https://github.com/yuxuan6426/q-its-studio.git "$HOME/Projects/q-its-studio"
cd "$HOME/Projects/q-its-studio"

# 2. 在同级 ../.runtime 中创建独立 Conda 环境（Node 24 + Python 3.12）并构建
bash scripts/isolated.sh build

# 3. 启动本地服务（默认 127.0.0.1:43189，可用 QITS_PORT 改端口）
bash scripts/isolated.sh start
```

**完成验收点**：请求 `GET http://127.0.0.1:43189/api/health`，确认返回 `200 OK` 且字段 `content` 与 `dist/build.json` 中的同名摘要完全一致：

```json
{
  "application": "q-its",
  "version": "2.0.0",
  "revision": "...",
  "content": "<sha256-digest>",
  "model": "local"
}
```

若需要查询本机已安装的可选编译器（Cqlib / Qiskit）与云适配器状态，可只读请求 `GET http://127.0.0.1:43189/api/capabilities`。

---

## 链路二：离线物理复算与独立 HTML 实验包生成

这条链路完全脱离浏览器界面、模型服务和量子云运行，适合科研复核、教学课件自动生成和 CI 回归检验。

### 1. 离线复算导出文件（JSON 与随身 HTML）

[`tools/check-report.mjs`](../tools/check-report.mjs) 仅依赖本仓库代码与 Node 24 标准库，支持校验 18 类以上的导出格式（详见 [`docs/offline-checks.md`](offline-checks.md)）。退出码 `0` 表示逐项核验通过，退出码 `1` 表示发现不一致或非法数据。

```bash
# 直接使用项目内的 Node 24 复算单份导出 JSON 或独立随身 HTML
node tools/check-report.mjs audit/example.json

# 或通过隔离脚本自动切换项目环境复算
bash scripts/isolated.sh recompute test-results/pocket/hardware.html
```

### 2. 生成可离网分享的单文件实验包与完整作品集

```bash
# 生成 3 份独立单文件 HTML（三轨合奏、缺拍挑战、天衍真机对照）并自动复算
bash scripts/isolated.sh samples
# 产物：test-results/pocket/{piano,challenge,hardware}.html

# 生成完整离线作品集（含交互对比页、跨时段 CSV/JSON 与 6 份独立实验）
bash scripts/isolated.sh gallery
# 入口：test-results/gallery/index.html
```

### 3. 运行 13 组独立 Python 数值参考核验

```bash
bash scripts/isolated.sh audits
```

脚本会依次执行 `sdk`、`bench`、`composer`、`research`、`interference`、`moves`、`decision`、`gaps`、`sweep`、`ry`、`probes`、`omit`、`stability` 共 13 项独立数值对照，把结果写入 `test-results/references/*.json` 并与仓内 [`audit/`](../audit) 基线逐项比对。整个过程不向天衍云提交任何任务。

---

## 链路三：本地 HTTP 接口与标准 JSON 数据契约

### 1. 本地服务 API 契约（[`server/app.mjs`](../server/app.mjs)）

所有接口仅监听 `127.0.0.1` 并执行严格的同源与体积校验：
- 必须携带与监听端口匹配的 `Host` 请求头；
- 所有 `POST` 请求必须同时携带 `Origin: http://127.0.0.1:<port>` 与 `Content-Type: application/json`；
- 未配置外部模型密钥时，助教类接口自动回落到本地确定性规则，不会报错中断。

| 端点 | 方法 / 上限 | 作用与安全边界 |
| :--- | :--- | :--- |
| `/api/health` | `GET` | 返回应用版本、修订号、构建摘要与模型模式（`local` / `configured`） |
| `/api/capabilities` | `GET` | 返回本地模型、Cqlib / Qiskit 编译器及天衍适配器的可用状态 |
| `/api/resources` | `GET` | 按需读取 6 个天衍资源状态（成功缓存 5 分钟，不提交任务） |
| `/api/compile` | `POST` ≤ 12 KB | 调用可选本地 Cqlib / Qiskit 编译 `score` 并返回经等价校验的原生门方案（免云密钥） |
| `/api/prepare` | `POST` ≤ 6.8 KB | 按目标概率/相位草图请求本地制备方案（免云密钥） |
| `/api/arrange` | `POST` ≤ 12 KB | 编排助教改稿建议；结果必经本地物理重算，未配 Key 时返回 `{ "idea": null }` |
| `/api/guide` | `POST` ≤ 6.8 KB | 双比特工坊与研究档案问答引导；未配 Key 时返回确定性本地回复 |
| `/api/jobs` · `/api/perform` | `POST` ≤ 2 KB / 30 KB | 仅在用户显式确认且本机配置天衍凭据与预算后提交云任务；Agent 默认禁止自动调用 |

### 2. 谱面交换格式 `qits.edit.2`

Agent 可直接构造或修改符合 `qits.edit.2` 格式的 JSON 谱面，供用户从编排台「保存 → 导入」载入，或交由 [`tools/check-report.mjs`](../tools/check-report.mjs) 检验合法性。参考真实样本：[`docs/examples/phase-a.json`](examples/phase-a.json)（70/30 同相）与 [`docs/examples/phase-b.json`](examples/phase-b.json)（70/30 相对相位 180°）。

```json
{
  "format": "qits.edit.2",
  "score": {
    "n": 3,
    "steps": 8,
    "axes": ["Z", "Z", "Z"],
    "notes": [
      { "op": "RY", "q": 0, "at": 0, "to": -1, "deg": 66.42182152179817 },
      { "op": "Z",  "q": 0, "at": 1, "to": -1, "deg": 0 },
      { "op": "CX", "q": 0, "at": 2, "to": 1,  "deg": 0 }
    ]
  },
  "settings": { "bpm": 104, "mix": "blend", "objective": null }
}
```

关键字段约定：`n` 为量子轨道数（1–6，Q0 在最上方且对应读出位串最右位）；`steps` 为总拍数（≤ 64）；`axes` 为各轨道逐位测量基（`Z` / `X` / `Y`）；`notes` 最多 64 个逻辑门，单比特门 `to = -1`，受控门 `to` 指向目标轨索引，`deg` 仅对旋转门生效。

### 3. 天衍归档实验 JSON 契约

仓内已固化可供 Agent 直接读取和独立统计复算的原始设备计数档案（不依赖云端登录）：

- **[`src/content/sign-study.json`](../src/content/sign-study.json)** — 真值表盲点实验：`batches[]` 按 `type`（`primary` 等）、`backend`（`tianyan_sw` / `tianyan176`）、`shots: 512` 与 `rows[]`（`input`、`axis`、`side: "A"|"B"`、`qcis`、`counts: [c00, c01, c10, c11]`）组织。
- **[`src/content/ry-study.json`](../src/content/ry-study.json)** — 单轨 RY 旋转实验：`batches[]` 按 `stage: "scan"`、`backend`、`basis: "Z"|"X"`、`shots: 512` 与 `rows[]`（`deg`、`counts: [c0, c1]`、`qcis`）组织。
- **[`src/content/runs.json`](../src/content/runs.json)** — 引导课 10 份跨后端 ZZ 归档，附完整 SHA-256 校验与公式来源（见 [`docs/data.md`](data.md)）。

---

## 链路四：按 Apache-2.0 抽取复用 TypeScript 核心模块

如果你希望在自己的教学平台、物理仿真站或 Agent 工具里复用 Q-ITS 的底层引擎，可以直接参考或移植以下相互解耦的纯 TypeScript 目录（保留 [`LICENSE`](../LICENSE)、[`NOTICE`](../NOTICE) 与 [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) 要求）：

- **量子谱面与状态矢量核（[`src/composer/`](../src/composer)）**
  - `score.ts` / `wave.ts` / `distribution.ts`：逻辑谱面校验、逐拍复振幅演化与概率分布计算。
  - `observe.ts` / `distinguish.ts` / `omit.ts`：任意逐轨测量基投影、迹距离与「拆门试听」差值引擎。
  - `scoreDiff.ts` / `copilot.ts` / `compiler.ts`：改稿逐拍对比、目标态核对与本地门分解等价校验。
  - `music.ts`：理想量子态到多轨音色与节拍的映射引擎。
- **实验统计与真机数据核（[`src/lab/`](../src/lab)）**
  - `engine.ts` / `simulators.ts`：原生门仿真、Clifford 稳定子改写与读出噪声模拟。
  - `signStudy.ts` / `ryStudy.ts` / `stability.ts` / `notebook.ts`：原始计数判别规则、Wilson 区间与多运行并排核对。
- **单文件离线实验打包器（[`src/pocket/`](../src/pocket)）**
  - 将谱面、题卡或两组实验记录安全内联进无外部依赖的单文件 HTML，供离网课堂或评审分发。

---

## 即拷即用的 AI-Native 任务提示词

将以下任意一段粘贴给你的编程助手（Google Antigravity / Codex / Claude Code 等），即可自动跑通对应链路：

### 场景 1 · 本机隔离构建并启动编排台

> 请检查固定永久目录 `~/Projects/q-its-studio`（Windows 使用 Git Bash 主目录）；若不存在则从 https://github.com/yuxuan6426/q-its-studio 克隆 `main` 分支，若已存在则先核对远端来源并保留本地改动。不要使用临时目录或按日期命名的会话目录。阅读 `AGENTS.md` 与 `docs/quickstart.md`，执行 `bash scripts/isolated.sh build` 与 `bash scripts/isolated.sh start`（仅绑定回环地址 `127.0.0.1`），留空所有模型与云密钥，不要调用大模型或提交量子云任务。核验 `/api/health` 的 `content` 字段与 `dist/build.json` 一致后，返回实际的本机编排台链接与真值表盲点实验链接。

### 场景 2 · 零密钥独立复算天衍 176 硬件档案

> 请在固定永久目录 `~/Projects/q-its-studio` 检出 https://github.com/yuxuan6426/q-its-studio 的 `main` 分支（保留已有本地改动）。阅读 `docs/agent-reuse.md`、`docs/input-checks.md` 与 `src/content/sign-study.json`，只选取 `primary` 批次中 `0+` 输入与 `XX` 读出的数据，按「A 线路两位读数相同、B 线路两位读数相异」的预定规则，分别复算 `tianyan_sw` 全振幅仿真与 `tianyan176` 真机的判对次数，再执行 `bash scripts/isolated.sh recompute audit/example.json` 验证离线校验器。请给出原始四格计数、算式与实验适用边界，不要提交任何云任务。

### 场景 3 · 用 Agent 编写自定义谱面并生成单文件离线实验

> 请在固定永久目录 `~/Projects/q-its-studio` 使用 https://github.com/yuxuan6426/q-its-studio 的 `main` 分支。参考 `docs/agent-reuse.md` 与 `docs/examples/phase-a.json`，帮我设计一份符合 `qits.edit.2` 规范的 3 轨量子电路 JSON（要求在 ZZZ 基下得到对称分布、在 XXX 基下通过单个 Z 门让奇偶校验发生翻转），用 `node tools/check-report.mjs` 验证谱面合法性，再运行 `bash scripts/isolated.sh samples` 生成三份可离线打开的单文件 HTML 实验并复算其中的 `hardware.html`。返回谱面文件与三份离线 HTML 的绝对路径，不要请求外部模型或量子云。

### 场景 4 · 评估将 Q-ITS 物理核接入外部教学/科研项目

> 请阅读 https://github.com/yuxuan6426/q-its-studio 中的 `AGENTS.md`、`docs/agent-reuse.md`、`NOTICE` 与 `THIRD_PARTY_NOTICES.md`，并分析 `src/composer/wave.ts`、`src/composer/observe.ts` 和 `tools/replay.mjs` 的输入输出接口。给出在我当前项目中按 Apache-2.0 协议复用其「状态矢量演化 + 任意基投影 + 离线 JSON 复算」能力的最小集成方案、所需署名要求以及本地单元测试命令。
