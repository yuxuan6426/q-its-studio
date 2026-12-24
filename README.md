# Q-ITS · 互动产品介绍页（`gh-pages`）

[English](README.en.md) · [在线访问 Pages](https://yuxuan6426.github.io/q-its-studio/) · [主仓源码](https://github.com/yuxuan6426/q-its-studio/tree/main) · [在线编排台](https://qits.yuxuan.wiki/#play) · [llms.txt](llms.txt)

本分支承载 Q-ITS 的零外部依赖静态产品页（A2 锐利工程蓝图风），内置可交互的 `H + CX + Z` 双比特相位实验、天衍 176 真机归档算式拆解、中英明暗实时联动的三层纯矢量架构图，以及 4 场景 AI-Native 接入舱。页面不连接外部 CDN、字体、大模型或量子云。

## 回放一次真实改稿

打开[纠错回放](https://yuxuan6426.github.io/q-its-studio/#repair)，依次选择「首稿」「修正」「仿真」，对照首稿的四个概率峰、修正后的两个峰和天衍全振幅仿真的 2,048 次计数。[两版门序和原始计数](https://github.com/yuxuan6426/q-its-studio/blob/main/docs/examples/repair.json)随页面一起保存在本地，回放不调用模型或云端。跨分支核验也会比对该样例。

## 本机预览

在 `gh-pages` 根目录用 Node 24 执行：

```bash
node preview.mjs
```

打开 [中文版](http://127.0.0.1:43219/)、[English](http://127.0.0.1:43219/?lang=en) 或 [英文深色版](http://127.0.0.1:43219/?lang=en&theme=dark)。指定端口可用 `node preview.mjs 43229`。页面同时托管 [`llms.txt`](llms.txt)，按 Ctrl+C 停止预览。

<details>
<summary>交给编程助手的只读复核提示词</summary>

> 请检查固定永久目录 ~/Projects/q-its-studio 与 ~/Projects/q-its-studio-pages；分别读取 https://github.com/yuxuan6426/q-its-studio 的 main 与 gh-pages 分支（保留已有本地改动）。在 pages 目录运行 node verify.mjs ../q-its-studio，独立复算 0°–90° 全部 728 组投影概率，并核对天衍 176 原始计数、4 份架构蓝图 SVG 与 LICENSE 一致性。不调用模型或量子云。

</details>

## 数值与跨分支一致性核验

- [`experiment.js`](experiment.js)：计算两轨从 Z 向 X 同步旋转时的理想概率及两组天衍归档计数。
- [`sign-study.json`](https://github.com/yuxuan6426/q-its-studio/blob/main/src/content/sign-study.json) 与 [`ry-study.json`](https://github.com/yuxuan6426/q-its-studio/blob/main/src/content/ry-study.json)：主仓归档原始计数与 QCIS 指令来源。
- 执行 `node verify.mjs` 复算 0°–90° 全部 728 个概率值；带主仓路径执行 `node verify.mjs <main-dir>` 额外校验原始计数、4 份 `flow*.svg` 字节一致性与 `LICENSE`。

[Apache-2.0 许可证](LICENSE) · [项目署名 NOTICE](NOTICE)
