# 第三方材料与改动

本项目的代码许可见 [Apache License 2.0](LICENSE)，署名见 [NOTICE](NOTICE)。锁定的运行依赖、图标及字体的许可全文汇集在 [LICENSES.txt](third_party/LICENSES.txt)。构建时会校验清单。引导课的使用帮助和随身实验的页脚均提供许可入口。

## 从 EMLab 复用的内容

EM Particle Virtual Lab 的源仓库目前需访问权限。本项目使用的本地源版本为 `254458564f9b772c305501f4372e4d0f27fd68fb`，版权属于 EM Particle Virtual Lab contributors。遵循 Apache-2.0，源文件附出处，保留版权与许可。

| 上游文件 | 本仓库文件 | 处理 |
| --- | --- | --- |
| `src/services/localSessionStore.ts` | [localSessionStore.ts](src/infra/localSessionStore.ts) | 更换存储键，保留版本、主副本、写入冲突与容量保护。新记录校验见 [session.ts](src/domain/session.ts) |
| `src/services/tutorSession.ts` | [tutorSession.ts](src/infra/tutorSession.ts) | 保留请求失效与取消顺序，增加来源声明 |
| `tests/playwright-runtime.mjs` | [playwright-runtime.mjs](tests/playwright-runtime.mjs) | 复用预装运行时检查，增加来源声明 |

借鉴预测、对照、回看顺序及本地 KaTeX 排版方法。量子计算、图表、内容、服务接口和测试在本仓库实现。未接入原粒子引擎。插图由 [Orbital.tsx](src/components/Orbital.tsx) 使用本地 Canvas 绘制，图标来自 Lucide。应用不分发操作系统字体。

## 包与字体

- React、React DOM、Scheduler、KaTeX 的软件许可为 MIT。Lucide 的 ISC 许可和源于 Feather 的图标声明都保留在汇集文件中。其他随生产依赖解析的类型和命令行包一并列入。
- [zip.js](https://github.com/gildas-lormeau/zip.js) 用于天衍补录时在浏览器里读取 XLSX 压缩包，锁定版本 2.28.1，保留 BSD-3-Clause 许可。Cqlib、天衍云 SDK、Qiskit 及其依赖按需装入本地环境，仓库仅提供版本表和调用、验证代码。
- 通过 Fontsource 引入的 Inter、JetBrains Mono、Noto Sans SC、Noto Serif SC 和 Source Serif 4 均使用 OFL-1.1。版权声明和许可见汇集文件中的对应章节。
- KaTeX 字体遵循 SIL Open Font License 1.1。参见 [OFL 正文](third_party/OFL-1.1.txt) 和 [版权、保留名及源字体摘要](third_party/font-notices.json)。两份文件取自 EMLab 的第三方声明，20 个 TTF 的 SHA-256 与本项目安装的字体逐个相符。浏览器优先使用同包 WOFF2。
- 检查方法见 [notices.mjs](scripts/notices.mjs)。更新依赖后运行 `npm run notices` 并审阅差异。开发工具仅用于构建或测试，版本见 [锁文件](package-lock.json)，随各自上游软件包分发。

## 实验与标识

[引导课测量记录](src/content/runs.json)和[研究档案](docs/archive.md)为项目在天衍量子计算云平台上所得的实验计数及输入线路，经字段筛选和补零后保留。来源、协议与使用边界见 [数据说明](docs/data.md)。本仓库未打包平台 SDK、平台界面、账号、第三方课程、论文全文或历史参赛材料。平台名称仅用于说明实验来源。项目的代码许可不改变第三方材料的使用条款。
