# Q-ITS · 量子电路编排与实证导学台

[English](README.en.md) · [互动介绍页](https://yuxuan6426.github.io/q-its-studio/) · [在线编排台](https://qits.yuxuan.wiki/#play) · [快速启动](docs/quickstart.md) · [Agent 复用指南](docs/agent-reuse.md) · [AGENTS.md](AGENTS.md) · [llms.txt](llms.txt)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner.dark.svg">
  <img alt="Q-ITS：H、CX、Z 门制备负相位贝尔态，在 XX 测量基下读出峰从 00/11 翻转为 01/10。" src="docs/images/banner.svg" width="100%">
</picture>

**像排乐谱一样逐拍搭量子电路，让藏在直方图背后的相位看得见、听得着、核得准。**

学习或调试量子电路时，单看最终的 `Z` 基柱状图往往只见概率不见相位：两条物理态截然不同的电路，可能给出完全一样的柱状图。**Q-ITS（Quantum Inquiry Tutoring Studio）** 在浏览器内提供零密钥、可离线运行的 1–6 轨量子电路编排台，将逐拍振幅演化、任意测量基切换、AI 助教逐拍改稿对照，以及天衍 176 超导真机的可复算原始档案整合在同一工作流中。

- **零门槛立即体验** · [打开在线编排台](https://qits.yuxuan.wiki/#play) · [在线试玩相位实验](https://yuxuan6426.github.io/q-its-studio/)  
  所有核心功能（编排、拆门试听、本地采样、缺拍挑战、查档与复算）均在浏览器本地完成，无需账号、API Key 或量子云额度。
- **人机协同的科学核验** · [了解系统架构](#系统架构与数据边界) · [离线复算说明](docs/offline-checks.md)  
  AI 助教提出的每一条改稿建议都必须通过本地物理重算并高亮第一处差异，模型永远无法越权代提量子云任务。
- **原生面向 AI Agent 复用** · [Agent 复用手册](docs/agent-reuse.md) · [AGENTS.md](AGENTS.md) · [llms.txt](llms.txt)  
  内置标准发现入口、离线校验 CLI、`qits.edit.2` 谱面格式与独立 HTML 打包链，让编程助手一步完成部署、出题、真机复算与组件复用。

> 适用说明：在线编排台主界面及大部分实验手记采用简体中文；双语内容覆盖中英文 README、互动介绍页、快速启动、架构边界、Agent 复用文档与全部 8 份明暗矢量蓝图。

---

## 三分钟上手：先体验这四件事

1. **换个方向，看见隐藏相位** · [打开真值表盲点](https://qits.yuxuan.wiki/#research/truth)  
   将输入设为 `0+`，先测 `ZZ` 再切到 `XX`。两条电路在 `ZZ` 下都只亮 `00 / 11`；换到 `XX` 后，一条仍亮 `00 / 11`，另一条只亮 `01 / 10`。全程基于本地理想概率，零密钥即开即看。
2. **拆门试听与直觉调试** · [打开三轨合奏](https://qits.yuxuan.wiki/#play) · [原理拆解](docs/omit.md)  
   在「三轨合奏」中（Q0 位于最上方，对应读数最右位），进入「拆门试听」依次关闭第 2 拍与第 4 拍的 `X` 门，观察两个概率峰先从 `000 / 111` 跳到 `011 / 100`，随后再次回到原位，理解中间 `CX` 门为何不阻断这次抵消。
3. **半截线路自动补全与调优** · [自己出一道缺门题](docs/gap-puzzles.md)  
   在 Q0 第 7 拍放一个只接一端的 `CX`，点击「一键调优并试跑」。系统会补全候选目标端、消去冗余门并做等价校验；补线猜测随时可一键撤销。
4. **给助教提目标，逐拍核对改稿** · [助教核验机制](docs/assistant.md) · [导入两份对照谱面](docs/assets.md)  
   试着要求「只让 001 和 110 亮，概率 7 比 3」，随后追问「概率不变，第二项相对第一项的相位改成 180°」。在「改动对照」中拖动播放头，一眼定位两版电路开始分叉的那一拍。

![Q-ITS 三轨电路编排台、逐拍分布与改稿对照界面](docs/images/studio.png)

更多实景素材：[24 秒操作动图](docs/images/roll.gif) · [7 比 3 改稿对照](docs/images/duet.png) · [从第一课开始](https://qits.yuxuan.wiki/?lesson=1) · [离线作品集说明](docs/assets.md)

---

## 逐轮看懂助教怎样改电路

[回放这次纠错](https://yuxuan6426.github.io/q-its-studio/#repair) · [打开编排台](https://qits.yuxuan.wiki/#play) · [下载两版门序与计数](docs/examples/repair.json)

要求只保留 `010`、`101`，概率为 3 比 2，第二项相对相位为 +90°。首稿却让四个结果各占 25%。系统把偏差反馈给模型，第二轮模型给出正确目标，Q-ITS 在本地合成五个门并复核目标态与编译结果。天衍全振幅仿真机独立采样 2,048 次，两项分别出现 **1,243 次和 805 次**。相位在测量前单独验证，单靠 Z 基计数无法确认。

在「编排助教」中展开 **改稿记录**，逐轮查看门序、读出方向和概率偏差。公网共享和自备 Key 模式需勾选才允许追加一次模型请求。模型未通过时可回退到本地合成，提交天衍仍需单独确认。

## 真实硬件档案：理想仿真与天衍 176 真机对照

仓内固化了来自天衍量子计算云平台的原始采样记录（每组各含两种输入，各采样 512 次，共 1,024 次测量）。所有判别规则均在运行前预先约定，打开链接即可交互回看或离线复算，无需再次消耗机时。

- **实验 A · 真值表藏起的相位** · [回看实验](https://qits.yuxuan.wiki/#research/truth) · [实验设计](docs/input-checks.md) · [原始数据](src/content/sign-study.json)  
  以 `0+` 为输入、在 `XX` 基下按两位读数是否相同判别线路：全振幅仿真判对 **1,024 / 1,024**，天衍 176 真机判对 **464 / 1,024**。归档完整保留了原始规则与后续排查对照。
- **实验 B · 同样的 75%，不同的旋转角** · [回看实验](https://qits.yuxuan.wiki/#research/rotation) · [复测方法](docs/ry-study.md) · [原始数据](src/content/ry-study.json)  
  单轨 `RY` 旋转 120° 与 240° 在 `Z` 基测得 `1` 的理想概率均为 75%。改测 `X` 基并按预定规则判别，全振幅仿真判对 **966 / 1,024**，天衍 176 真机判对 **935 / 1,024**。

两组实验的制备线路、物理量子位映射与深度各不相同，判对率仅描述对应归档批次。在[实验簿](https://qits.yuxuan.wiki/#book/samples)中可以并排核对原生指令（QCIS）、物理路径与原始计数，或一键导出可离网分发的[单文件 HTML 对照页](docs/pocket.md)。

---

## AI-Native 入口：把任务直接交给你的编程助手

Q-ITS 面向 Google Antigravity、Codex、Claude Code 与 Cursor 提供完整的机器可读发现链（[`AGENTS.md`](AGENTS.md) → [`llms.txt`](llms.txt) → [`docs/agent-reuse.md`](docs/agent-reuse.md)）。以下四段提示词均采用固定永久目录、精确公开路径与零密钥默认约束，复制即可执行。

<details open>
<summary><strong>场景 1 · 本机隔离构建并启动编排台（零密钥）</strong></summary>

> 请检查固定永久目录 `~/Projects/q-its-studio`（Windows 使用 Git Bash 主目录）；若不存在则从 https://github.com/yuxuan6426/q-its-studio 克隆 `main` 分支，若已存在先核对远端来源并保留本地修改。不要使用临时目录或按日期生成的会话目录。阅读 `AGENTS.md` 与 `docs/quickstart.md`，使用 `bash scripts/isolated.sh build` 构建项目独立 Conda 环境，再用 `bash scripts/isolated.sh start` 在回环地址 `127.0.0.1` 启动服务。留空所有模型与云密钥，不调用外部大模型或提交量子云任务。核验 `/api/health` 的 `content` 与 `dist/build.json` 一致后，返回实际的本机编排台与真值表盲点实验链接。

</details>

<details>
<summary><strong>场景 2 · 零密钥复算天衍 176 真机原始计数</strong></summary>

> 在固定永久目录 `~/Projects/q-its-studio` 使用 https://github.com/yuxuan6426/q-its-studio 的 `main` 分支（保留本地改动）。阅读 `docs/agent-reuse.md`、`docs/input-checks.md` 与 `src/content/sign-study.json`，只取 `primary` 批次的 `0+` 输入与 `XX` 读出，按「A 线路两位相同、B 线路两位相异」的预定规则，分别复算 `tianyan_sw` 与 `tianyan176` 的判对次数，并运行 `bash scripts/isolated.sh recompute audit/example.json` 校验离线复算器。请输出原始四格计数、完整算式与适用边界，不要提交任何云任务。

</details>

<details>
<summary><strong>场景 3 · 用 Agent 设计新谱面并导出离线单文件 HTML</strong></summary>

> 在固定永久目录 `~/Projects/q-its-studio` 使用 https://github.com/yuxuan6426/q-its-studio 的 `main` 分支。阅读 `docs/agent-reuse.md` 与 `docs/examples/phase-a.json`，生成一份符合 `qits.edit.2` 规范的 3 轨量子电路 JSON（要求在 ZZZ 下概率对称、在 XXX 下仅凭单个 Z 门实现奇偶翻转），使用 `node tools/check-report.mjs` 验证合法性，再执行 `bash scripts/isolated.sh samples` 生成三份离线单文件 HTML 并复算其中的 `hardware.html`。返回谱面与离线 HTML 路径，不请求外部模型或量子云。

</details>

<details>
<summary><strong>场景 4 · 按 Apache-2.0 抽取复用核心物理与校验模块</strong></summary>

> 阅读 https://github.com/yuxuan6426/q-its-studio 中的 `AGENTS.md`、`docs/agent-reuse.md`、`NOTICE` 与 `THIRD_PARTY_NOTICES.md`，分析 `src/composer/wave.ts`、`src/composer/observe.ts` 与 `tools/replay.mjs` 的接口契约。为我当前项目制定一份最小化的 Apache-2.0 复用方案，引入状态矢量演化、任意测量基投影与离线 JSON 复算能力，并列出所需署名文件与本地验证命令。

</details>

---

## 面向 Agent 的标准复用链路

- **发现与规范链** · [`AGENTS.md`](AGENTS.md) · [`llms.txt`](llms.txt) · [`docs/agent-reuse.md`](docs/agent-reuse.md)  
  提供操作红线、目录地图、本地 API 限制、JSON 交换格式与跨宿主 Prompt 模板；GitHub Pages 同步托管 [`/llms.txt`](https://yuxuan6426.github.io/q-its-studio/llms.txt)。
- **离线复算与实验包链** · [`tools/check-report.mjs`](tools/check-report.mjs) · [`scripts/pocket-samples.mjs`](scripts/pocket-samples.mjs) · [`docs/offline-checks.md`](docs/offline-checks.md)  
  支持离线核验 18 类以上导出 JSON 与单文件 HTML（退出码 `0/1`），并可一键运行 13 组独立 Python 参考数值对照（`bash scripts/isolated.sh audits`）。
- **本地契约与核模块链** · [`server/app.mjs`](server/app.mjs) · [`docs/examples/phase-a.json`](docs/examples/phase-a.json) · [`src/composer/`](src/composer) · [`src/lab/`](src/lab)  
  覆盖 `127.0.0.1` 回环接口（`/api/health`、`/api/compile`、`/api/prepare`、`/api/arrange`）、标准 `qits.edit.2` 谱面格式与可解耦抽取的 TypeScript 物理核。

---

## 系统架构与数据边界

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow.dark.svg">
  <img alt="Q-ITS 三层架构蓝图：零密钥浏览器核心、AI-Native 与 Agent 复用协议层、以及经显式确认才触发的天衍量子云和大模型助教边界。" src="docs/images/flow.svg" width="100%">
</picture>

- **01 · 浏览器本地核心（默认零密钥）** · [多轨方法](docs/composer-method.md) · [测量基工坊](docs/readout-lab.md)  
  在浏览器内完成 1–6 轨、最多 64 拍和 64 个逻辑门的编排、实时相位演化、本地编译等价检查、理想试听与离线缓存。
- **02 · AI-Native 与 Agent 复用层** · [Agent 复用手册](docs/agent-reuse.md) · [离线复算](docs/offline-checks.md)  
  通过 `scripts/isolated.sh` 管理同级 `.runtime` 隔离环境，串联离线复算器、13 组数值对照、单文件 HTML 生成器与本地受限 HTTP 接口。
- **03 · 显式授权外部边界（按需开启）** · [工程与数据边界](docs/engineering.md) · [公网部署与限额](deploy/README.md) · [回执恢复](docs/cloud-recovery.md)  
  大模型助教支持仅本地规则、站点共享或浏览器独立 Worker 自备 Key 直连，建议均需人工点击采用；天衍 4 种云仿真与 176 真机仅在人工显式确认且配置对应预算后提交，模型永远无法代提云任务。

---

## 本机快速启动与复现

需要 Git、Conda 与 Bash（Windows 使用 Git Bash）。首次构建会自动在同级 `../.runtime` 中创建隔离的 Node 24 与 Python 3.12 环境，不污染宿主机全局环境。

```bash
mkdir -p "$HOME/Projects"
git clone https://github.com/yuxuan6426/q-its-studio.git "$HOME/Projects/q-its-studio"
cd "$HOME/Projects/q-its-studio"
bash scripts/isolated.sh build
bash scripts/isolated.sh start
```

打开 [http://127.0.0.1:43189/#play](http://127.0.0.1:43189/#play) 即可开始编排（[端口、缓存与排错指南](docs/quickstart.md)）。

无需启动网页也可以直接离线生成并复算实验包：

```bash
# 生成 3 份可独立离线打开的 HTML 实验，并复算其中的真机对照
bash scripts/isolated.sh samples
bash scripts/isolated.sh recompute test-results/pocket/hardware.html

# 依次运行 13 组独立 Python 数值参考核验（不提交云任务）
bash scripts/isolated.sh audits
```

> 核验边界：仓内自动化测试覆盖程序逻辑、构造输入与归档设备计数，未开展真人课堂对照实验，不据此推断教学学习效果。完整浏览器回归需要预装匹配的 Chromium 运行时（见[工程与验收说明](docs/verification.md)）。

---

## 参与贡献与许可

- [参与开发指南](CONTRIBUTING.md) · [安全反馈策略](SECURITY.md) · [数据来源与归档说明](docs/archive.md)
- [Apache-2.0 许可证](LICENSE) · [项目署名 NOTICE](NOTICE) · [EMLab 与第三方材料声明](THIRD_PARTY_NOTICES.md)
