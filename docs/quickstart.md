# 在自己的电脑上打开第一条线路

[English](quickstart.en.md) · [首页](../README.md) · [Agent 复用](agent-reuse.md) · [工程与配置](engineering.md) · [在线编排台](https://qits.yuxuan.wiki/#play)

## 准备目录

使用能运行 `git --version` 与 `conda --version` 的 Bash。Windows 请打开 Git Bash。初次安装需要联网，默认使用 conda-forge 和 npm。下列命令把源码放到固定永久目录，运行数据自动隔离在同级 `.runtime`。如果目标目录已有内容，请先检查并保留本地修改，不要覆盖。

```bash
mkdir -p "$HOME/Projects"
git clone https://github.com/yuxuan6426/q-its-studio.git "$HOME/Projects/q-its-studio"
cd "$HOME/Projects/q-its-studio"
bash scripts/isolated.sh build
bash scripts/isolated.sh start
```

脚本将 Node 24、Python 3.12 和包缓存放到 `../.runtime`。源码目录中还会生成 `node_modules`、`dist` 和测试输出。以上内容都不应提交。共享父目录时，首次构建前运行 `export QITS_RUNTIME_HOME="$PWD/.runtime"`，后续在同一环境下启动。

## 三个检查点

1. 打开[健康检查](http://127.0.0.1:43189/api/health)。返回的 `content` 应与 `dist/build.json` 中的同名字段一致。
2. 打开[编排台](http://127.0.0.1:43189/#play)，在初始「三轨合奏」中查看 `000` 和 `111`，理想概率各为 50%。点「本地运行」后有限样本会有波动。
3. 打开[真值表盲点](http://127.0.0.1:43189/#research/truth)，比较 `0+` 输入下的 ZZ 和 XX。或从[实验簿](http://127.0.0.1:43189/#book/samples)选择两条已归档的记录。没有设置模型或天衍凭据也能完成。

首次加载时保持网络连接，等「运行状态」显示本版离线资源就绪。离线可用性取决于浏览器缓存。清除站点数据可能删除本地草稿，请先导出要保留的作品。

## 常见情况

- **端口被占用。** 用 `QITS_PORT=43199 bash scripts/isolated.sh start`，将上述链接端口一并改为 43199。不同端口的本地存储相互独立。
- **拉取后仍显示旧界面。** 用 Ctrl+C 停止自己的开发服务，重新执行 `build` 和 `start`。在「运行状态」中重新检查缓存和版本。先保存草稿。
- **模型列表无法读取。** 自备服务需要 HTTPS 和浏览器跨域支持。可以手填模型 ID。若对话端点也不允许跨域，切回仅本地模式。
- **只想看一份离线实验。** 用 `bash scripts/isolated.sh gallery` 生成可搬运的目录，详见[离线作品预览](assets.md)。
- **准备开发。** 先读[贡献说明](../CONTRIBUTING.md)。浏览器回归另有运行时要求，应用启动不依赖 Playwright。

模型和量子云默认可留空。设置前请读[数据边界](engineering.md#可选服务与环境变量)。公网必须采用[独立服务配置](../deploy/README.md)。
