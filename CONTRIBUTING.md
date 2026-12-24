# 参与 Q-ITS · Contributing

[中文首页](README.md) · [English home](README.en.md) · [安全反馈 / Security](SECURITY.md)

## 先复现一个最小例子

从[本机启动](docs/quickstart.md)开始。描述使用的轨道数、门顺序、测量基、Q0 的位置和期望分布。提供一个可复制的最小输入，附上实际现象。请区分理想概率、本地抽样、云仿真和硬件返回的计数。需要讨论模型行为时，用固定响应替代在线服务。

- 编排与编译修改请加一个能复现原问题的测试，保留改写前后的测量约定。注意全局相位、物理位映射和大小端。
- 界面修改请在键盘和窄屏下复查。不要附带个人草稿、用户名、任务编号、Cookie、密钥、含身份信息的录屏或未经授权的第三方数据。
- 数据修改请记录输入、设备类型、采样数和筛选方法，保留失败记录与限制。不要用模拟结果填补缺失的硬件观测。
- 署名和第三方许可见 [NOTICE](NOTICE) 与[第三方声明](THIRD_PARTY_NOTICES.md)。依赖变化需更新锁文件，运行 `npm run notices` 并检查结果。

## Reproduce a small case first

Follow the [local setup](docs/quickstart.en.md). Include wire order, gates, measurement axes, expected probabilities and observed output. Keep ideal, sampled, simulated and hardware results distinct. Use a fixed provider response for assistant tests. Never attach credentials, raw receipts, cookies, personal drafts or participant data.

- For circuit changes, test the original failure, endpoints and bit order. Check equivalence up to global phase where appropriate.
- For interface changes, exercise the keyboard and a narrow screen. For datasets, document preparation, backend, shots, exclusions and unsuccessful attempts.
- Retain required upstream attribution. Check the dependency lock and notices together.

## 检查命令 · Checks

Run from the repository root. The Bash entry point manages its own environment and may reinstall dependencies. Do not run multiple installation steps in the same checkout at once.

```bash
bash scripts/isolated.sh check
bash scripts/isolated.sh build
bash scripts/isolated.sh verify
```

完整界面回归要求预装固定 Playwright 与匹配的 Chromium。无需浏览器的代码检查可以在项目的 Node 24、Python 3.12 环境中运行 `npm test` 和 `npm run audit:physics`。操作系统路径、可选 SDK 和测试说明见[工程说明](docs/engineering.md)。

The browser tests load a preinstalled [Playwright runtime](tests/playwright-runtime.mjs) and matching Chromium. They do not install a browser. For code-only checks, run `npm test` and `npm run audit:physics` from the project's Node 24 and Python 3.12 environment after the initial build.

- `npm run test:public` uses a pair of local HTTPS fixtures and needs OpenSSL. It does not submit cloud jobs.
- `bash scripts/isolated.sh compiler` prepares optional compiler checks. `bash scripts/isolated.sh audits` runs independent numerical checks. Both may download Python packages.
- `npm run diagrams` rebuilds all eight editable README illustrations.
- `test-results/` contains generated artifacts. Inspect changes before updating the checked-in `audit/` reference files.

A contribution should describe the problem, the smallest fix, the checks you ran and any remaining limitations. Do not launch live jobs or evaluate people as part of routine tests.
