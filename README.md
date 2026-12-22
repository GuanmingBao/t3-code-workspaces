# T3 Code Workspaces

这是为 macOS 版 [T3 Code](https://github.com/pingdotgg/t3code) 制作的非官方工作区前端。左侧按环境、工作区和项目组织会话，顶部用标签切换同一项目里的 Agent。它沿用 T3 Connect、原生会话和服务端权限。

- 同时查看多台主机上的项目，拖动调整工作区、项目和标签的顺序。
- 在项目内查看运行状态，按名称、路径或时间搜索历史记录。
- 用 ✓ 或鼠标中键标记会话完成。连接同一环境的其他设备可收到状态更新。未发送的草稿仅在本机收起。
- Side Chat 保留在父会话右侧。工作区布局可以手动导出和导入。

[使用说明](overlay/WORKSPACES.md) · [上游版本](upstream.json) · [MIT 许可](LICENSE)

## 从源码安装

当前基于 [T3 Code v0.1.16](https://github.com/pingdotgg/t3code/tree/64fe9a63cd58b36bf61ef950796c1a2f7fcfcbff)。请先安装对应版本的桌面客户端，并准备 Git、Python 3、Node.js 和 pnpm。验证时使用 Node.js 26.14.0 和 pnpm 12.26.0。

### 1. 获取源码

在一个可新建目录的位置执行。脚本会将指定版本的上游源码检出到相邻的 `t3-workspace-mac` 目录，校验提交，应用[接入补丁](integration.patch)，再复制[工作区组件](overlay/apps/web/src/components/workspaces)和 [Agent 命名逻辑](overlay/apps/web/src/components/chat/agentLaunchTitle.ts)。如果目标目录已存在，脚本会停止。

```sh
git clone https://github.com/GuanmingBao/t3-code-workspaces.git
cd t3-code-workspaces
python3 layout.py restore ../t3-workspace-mac
```

### 2. 构建前端

在同一终端继续执行。保持两个服务地址变量未设置，让桌面端管理连接。

```sh
cd ../t3-workspace-mac
unset VITE_HTTP_URL VITE_WS_URL
pnpm --filter @t3tools/web... --filter . install --frozen-lockfile --ignore-scripts
node_modules/.bin/effect-tsgo tsc --noEmit -p apps/web/tsconfig.json
cd apps/web
APP_VERSION=0.1.16 ./node_modules/.bin/vp build
```

### 3. 在桌面端启用

将 `apps/web/dist` 中的构建产物复制到单独目录。下面的命令从上一步所在的 `apps/web` 目录运行，每次都会创建新目录。

```sh
mkdir -p "$HOME/.local/share/t3-code-workspaces"
frontend=$(mktemp -d "$HOME/.local/share/t3-code-workspaces/v0.1.16.XXXXXXXX")
ditto dist "$frontend"
printf '%s\n' "$frontend"
```

保存未发送的内容，在桌面端选择 **查看 → 使用自定义前端…**，输入终端打印的目录。自定义前端拥有客户端的环境访问权限，请只加载可信的构建。保留所选目录，直到切回 **查看 → 恢复内置前端** 或更换构建。

## 分享与隐私

可以直接分享这个仓库的链接。仓库只包含代码、测试和文档。个人工作区、会话和登录凭据保留在各自的设备或服务器上。

在 **筛选环境 → 备份与迁移布局…** 可单独导出布局。导出的 JSON 包含工作区名称、项目关联与标签 ID，请勿随代码公开。导入时只匹配相同的环境 ID。

## 保存下一次布局改动

在相邻的 `t3-workspace-mac` 源码目录开发和测试后，回到本仓库根目录执行以下命令。导出会读取工作树中已提交和未提交的改动，不会自动推送。

```sh
python3 layout.py export ../t3-workspace-mac
git status --short
git diff --stat
git add overlay integration.patch integration-files.txt upstream.json
git diff --cached
git commit -m "feat: update workspace layout"
git push
```

脚本只导出工作区目录内的 TypeScript 和 CSS、Agent 命名模块、使用说明及 [接入文件清单](integration-files.txt) 内的差异。新增官方接入点时先更新清单。遇到清单外的 Web 改动会停止，防止漏备份或混入其他改动。

## 适配官方新版本

1. 在独立的新目录运行 `python3 layout.py restore ../t3-next --version vX.Y.Z`，将版本替换成实际桌面端版本。保留当前可用的构建目录。
2. 如果补丁检查失败，脚本会停在干净的官方检出。在新目录中逐项合并补丁并补入 `overlay/` 对应文件。核对上游接口和文件清单。
3. 用对应版本的依赖和 `APP_VERSION` 构建。验证多环境筛选、拖动、Agent 命名与归档恢复，再切换独立前端目录。
4. 回到本仓库运行 `python3 layout.py export ../t3-next --version vX.Y.Z`，核对新版基线和差异，提交并推送。切换前可为当前版本创建 Git 标签，方便回退。

## 验证范围

当前版本通过 Web TypeScript 检查、生产构建与 197 项 Web 针对性测试（浏览器用例使用本机 Chrome），另有 20 项客户端会话命令测试通过。上游完整的变更检查尚未通过，包括稀疏开发环境缺少的移动端依赖和 Playwright 浏览器、定制界面的文案及样式规则，以及三个组件的 React Compiler 优化检查。

T3 Code 的原始许可见 [LICENSE](LICENSE)。
