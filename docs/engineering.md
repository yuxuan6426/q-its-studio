# 工程与运行边界

[English](engineering.en.md) · [首页](../README.md) · [快速开始](quickstart.md) · [研究档案](archive.md) · [随身实验](pocket.md) · [验收记录](verification.md) · [第三方声明](../THIRD_PARTY_NOTICES.md)

## 使用范围

以下步骤针对单机开发与复验。公网运行需按[部署手册](../deploy/README.md)显式开启 HTTPS 代理、单独的会话和额度数据库。自备 Key 由独立浏览器 Worker 直连用户批准的平台。主页面仍限制为同源连接。共享与自备模式复用相同的目标校验和教学回答约束。执行 `npm run test:public` 时，使用固定 Chromium 和两个本地 HTTPS 测试域名，需要项目环境提供 OpenSSL，全程使用模拟模型响应。

## 从干净检出开始

需要 Git、Conda 和 Bash。Windows 使用 Git Bash。建议为项目保留独立的父目录。仓库放在 `Q-ITS/app`，同级的 `.runtime` 存放环境和运行数据。在代码仓库根目录执行。

```bash
bash scripts/isolated.sh build
bash scripts/isolated.sh start
```

打开[编排台](http://127.0.0.1:43189/#play)。前台服务按 Ctrl+C 结束。`start` 已有构建时直接启动，拉取新代码后请重新 `build`。`bash scripts/isolated.sh dev` 启动只使用本地规则的 Vite 预览。真实服务、离线缓存和正式验收使用生产构建。

[隔离脚本](../scripts/isolated.sh)只在子进程设置路径。默认环境为 `../.runtime/conda`，检查 Node 24 和 Python 3.12 的实际位置与版本。包缓存、临时目录、SDK 和运行回执也在项目运行目录。另有 `node_modules`、`dist`、`test-results`，均排除在版本控制之外。若项目共享父目录，可先设置 `export QITS_RUNTIME_HOME="$PWD/.runtime"`。不要让无关项目共享运行目录。

[环境定义](../environment.yml)固定主次版本，[npm 锁文件](../package-lock.json)固定前端依赖。首次安装需要访问 conda-forge、npm 和所选扩展的 Python 包源。Conda 补丁版本可能随平台和求解时间而变化。本机实测见[验收记录](verification.md)。

| 命令，在 `bash scripts/isolated.sh` 后面加 | 结果 |
| --- | --- |
| `build`、`check`、`dev`、`verify` | 使用锁文件重装项目依赖，分别构建、检查类型、开发预览或完整回归。请勿与同一目录中的开发服务并发重装 |
| `compiler` | 在运行目录安装 [Cqlib 与天衍 SDK](../tools/requirements-cloud.txt)及 [Qiskit](../tools/requirements-compiler.txt)，启用额外编译候选与目标态制备。安装与本地编译不需要云密钥 |
| `cloud` | 仅准备天衍适配器及依赖。已用 `compiler` 时无需再装 |
| `samples` | 从当前源码构建三份独立 HTML，写到 `test-results/pocket` 并复算 |
| `gallery` | 生成[离线作品预览](assets.md)、六份独立实验、影片、两份带声音的谱面和跨时段复测数据，输出到 `test-results/gallery/` |
| `recompute 文件名` | [离线复算](offline-checks.md)单份编辑文件、实验记录、分析结果、题卡或随身实验 |
| `audits` | 依次运行 13 组独立数值核验，将结果写到 `test-results/references`。首次按需准备额外依赖，不向量子云提交任务 |

Windows 上构建后，也可在 PowerShell 7.4 或更高版本用[预览脚本](../scripts/preview.ps1)管理隐藏的本机服务。`Status` 查看状态，`Start` 启动，`Restart` 加载新构建，`Stop` 关闭本目录启动的服务。使用自定义运行目录时传同一 `-RuntimeDirectory`。切换构建前请先核对是否有正在回读的任务。

```powershell
pwsh -NoProfile -File ./scripts/preview.ps1 Start
pwsh -NoProfile -File ./scripts/preview.ps1 Status
```

点顶栏的模式标签，或「入门与说明 → 查看运行状态与离线缓存」。[健康检查](http://127.0.0.1:43189/api/health)提供版本、修订号、静态内容摘要与模型配置状态。状态页只查询本机和控制当前页面的 Service Worker。看到「本版离线文件已就绪」后再断网。离线时可用本地计算和导出，保留当前端口与浏览器。首次载入、换端口或升级时需要重新缓存。清除站点数据也会清除本地进度。

## 一份谱面怎样跑起来

![浏览器里的编排与实验簿、本地验证服务和可选外部调用](images/flow.svg)

| 位置 | 职责 |
| --- | --- |
| [编排器](../src/composer) | 谱面、状态矢量、声音、拆门、目标态与助教提案。每一位的独立测量基与制备门分开表示 |
| [编译器](../src/composer/compiler.ts)与[本机服务](../server/compiler.mjs) | 基础分解始终可用。可选 Cqlib 和 Qiskit 经本地 Python 子进程编译。服务端和前端都核对原生门、末布局与共同整体相位 |
| [双比特与研究工具](../src/lab) | 原生门模拟、读出噪声、统计估计、任务跟踪、回执补录和实验簿 |
| [交互界面](../src/studio)与[随身页](../src/pocket) | 交互编辑、挑战和记录。独立文件内联所需代码，不依赖主站或存档 |
| [引导课](../src/domain)与[课程界面](../src/components) | 用 10 份固定观测训练换基推理。分别保留快速和完整路径，支持打印与匿名导出 |
| [本地服务](../server/app.mjs) | 固定文件清单、同源检查、请求限额与按功能分开的处理器。仅监听 `127.0.0.1`，适合单用户本机预览 |

逻辑谱面最多 6 轨、64 拍、64 个门。双比特工坊的制备门上限为 24。多轨云路径限制为 320 个原生门。门数、深度、路由和末态重排的口径见[多轨复核](composer-method.md)。[数据来源](archive.md)区分本地伪随机数、设备回读和带噪模拟。教学挑战的答案在源代码内可查，适合自学。

## 可选服务与环境变量

[变量样例](../config/local.env.example)只列名称。真实值由本机启动进程提供，应用不主动读取工作目录里的密钥文件。不要使用 `VITE_` 前缀传递服务器凭据。安装可选编译器或更新配置后重启服务。

| 服务端变量 | 用途 |
| --- | --- |
| `QITS_MODEL_URL` | 兼容聊天补全接口的 HTTPS 基址，含版本前缀，本机服务补上 `/chat/completions` |
| `QITS_MODEL_KEY`、`QITS_MODEL_NAME` | 大模型开放平台的访问密钥和选定模型。与基址一同提供 |
| `QITS_GUIDE_MODEL` | 可单独指定工坊与编排助教使用的模型名。省略时沿用上项 |
| `QITS_CLOUD_KEY` | 天衍连接密钥。准备 SDK 后可开启仿真。真机还要求正的本机每日上限 |
| `QITS_QPU_SHOTS` | 北京时间自然日的本地真机采样上限。默认 0，允许 0 到 262144 的整数。与平台账户余额、机时和可用额度分开 |
| `QITS_PORT` | 服务端口，默认 43189 |

隔离脚本自动提供 `QITS_CLOUD_PYTHON`、`QITS_CLOUD_LIB`、`QITS_COMPILER_LIB` 和 `QITS_CLOUD_HOME`。需要额外编译候选时，即使不配置天衍凭据也可本机编译。

### 大模型接收哪些内容

- `POST /api/arrange` 用于[编排助教](assistant.md)。主动调优或发送需求时，输入包括当前谱面、约束、目标、理想预测、本轮和至多三条相关需求。明确的代码与粘贴表格先走本地。建议必须过本地重算。调优先按可执行规则试跑，保留已得到的结果。自然语言改稿须点采用才会改动谱面。
- `POST /api/guide` 用于双比特工坊与研究档案。允许读取对应线路、预测、已选计数、候选对照和至多三条相关问题。建议仅能指向程序列出的行动。
- `POST /api/coach` 用于引导课的「换个问法」。只上传理由代码到本机，服务按代码构造预设教学提示。迁移挑战不提供追问。
- 三类接口共用每进程 2 个并发、每分钟 16 次的上限。服务端等待时间分别为 24 秒、22 秒、8.5 秒。异常、超时或无配置时保留本地方案。模型建议仍可能误解自然语言。请不要发送个人信息、密钥或敏感实验内容。

### 量子云调用与回执

编辑、理想分布、首轮门分解和等价性校验在浏览器完成。公网访客主动选择「比较服务器编译器」或要求额外制备时，才使用 `/api/compile` 或 `/api/prepare`。Python 编译进程按需启动，空闲 15 秒退出。编译不计入天衍额度。只有选择后端并主动确认，才通过 `/api/jobs` 提交双比特或通过 `/api/perform` 提交多轨线路。

| 天衍资源 | 使用边界 |
| --- | --- |
| 全振幅 `tianyan_sw` | 对照理想分布与有限采样 |
| 张量网络 `tianyan_tn` | 换一种云端仿真方法核对同一线路 |
| 稳定子 `tianyan_s` | 支持 Clifford 线路。把半转脉冲与 90° 整数倍的 Z 轴旋转[等价改写](../src/lab/simulators.ts)到支持的门集。遇到不支持的角度会阻止提交，原线路不变 |
| 带噪密度矩阵 `tianyan_swn` | 按指定噪声设置取样，结果标记为仿真 |
| 超导真机 `tianyan176` | 额外核对物理位、耦合边和真机预算 |
| 单振幅 `tianyan_sa` | 仅显示平台状态。现有实验要求完整逐次测量，不能用单个振幅填充计数 |

运行状态按需请求 `GET /api/resources`，只公开六个设备的可用标志和查询时间。服务端成功缓存 5 分钟，异常退避 1 分钟。模型输出不会直接交给 SDK。[提交适配器](../tools/tianyan_bridge.py)在每次提交时复查设备运行和免费标志，关闭读出矫正。标志不保证可执行或无资源消耗，以平台记录为准。

[回执服务](../server/cloud.mjs)在个人预览下只允许一项在途任务。公网每个会话同时最多一项，真机和仿真各有一个提交进程名额。拿到平台回执后 Python 退出，等结果期间其他会话可使用不同的仿真机。每台仿真机同时等待一项。真机排队超过 3 小时后释放该设备的名额，原回执仍会继续查询。忙时拒绝且不扣额度。按北京时间分日，本地仿真每日上限 192 项，公网还受[站点限额](../deploy/README.md)约束。预算按已登记的请求计，包含失败和结果不明的请求。相同请求标识和相同内容复用回执。

原始平台任务号仅存于私有目录，一个目录只允许一个写入服务。[回读](../server/receipts.mjs)按原回执退避查询，真机最长 24 小时，仿真最长 30 分钟。重启后只恢复任务、后端、位序和采样数都匹配的回执，任何情况都不自动重提。按[天衍 SDK](https://pypi.org/project/cqlib-tianyan/)的[查询实现](https://docs.rs/cqlib-tianyan/latest/src/cqlib_tianyan/task.rs.html)读取原始测量，另做采样总数和位序核验。仅有概率时不反推次数。状态不明时按[天衍补录](cloud-recovery.md)先核对平台。

## 断线与更新

- [离线服务](../scripts/offline.js)只读构建清单内的公开资产。版本切换按路径和文件摘要复用旧缓存，在后台最多并行取回 4 份缺失资源。发布清单记录每个核心文件和中文字体分片的 SHA-256，复用时还检查来源和响应头。首次进入仅按需取得中文字体。新版本的核心文件缺失或内容不符时继续保留旧版。
- 如果站点连接临时中断，浏览器按 2 秒、15 秒、60 秒、120 秒的间隔尝试重新获取可用配置。恢复连接时可以立即刷新。后台标签页和离线浏览器暂停回执轮询，返回前台后查询原任务。自动重试仅限安全读取，不会重发线路或模型请求。
- 用项目环境执行 `npm run test:public`，覆盖断线重连、缓存更新失败及损坏文件替换。还可运行 `node tests/offline-update.mjs <上版的dist目录>`，按真实旧清单验证缓存复用。脚本只在回环地址构造缓存夹具，不读取使用者浏览器。

## 存档与验证

[本地存档](../src/infra/localSessionStore.ts)复用 EMLab 的版本、备份和冲突检测。`qits.experiment.1` 存引导课，`qits.roll.1` 存编排台，`qits.studio.2` 存双比特，备份键附 `.backup`。每份上限 2 MiB。引导课最多保留 12 次历史尝试，编排台保留 20 个作品版本、40 次运行和最近 5 个恢复点，双比特工坊保留 80 次运行。遇到冲突先导出本页。浏览器多标签写入缺少事务保证。

```bash
bash scripts/isolated.sh verify
bash scripts/isolated.sh audits
bash scripts/isolated.sh recompute audit/example.json
```

第一条运行固定 Chromium 的界面测试。Windows 使用 `C:\ProgramData\PlaywrightRuntime` 和 `C:\ProgramData\ms-playwright`，Linux 入口为 `/opt/playwright-runtime` 和 `/opt/ms-playwright`。[加载器](../tests/playwright-runtime.mjs)会核对版本及路径，缺少运行时则报错，不下载浏览器。使用网页、构建和纯数值复核都无需 Playwright。

在项目环境中，`node tests/preview.mjs --release` 还会核对本机服务与当前 Git 提交。增加 `--live` 将向大模型开放平台发送一次引导课请求和两次编排需求，可能消耗额度，不提交云任务。用 `node tests/upgrade.mjs 可信的旧版目录` 可在临时端口复验从已构建 v1 到本版的存档和离线切换。该测试执行旧版的本地服务模块，仅使用可信检出。
