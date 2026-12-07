# Widget API v2 三端回归

Web 是规范内 DSL 和宿主行为的对照。运行时用例固定时钟、账本数据和初始状态，比较可见内容、节点顺序、回调状态和宿主调用载荷。浏览器和模拟器 UI 测试检查弹窗、表单、真实离线账本和动图帧。

## 执行

从 Web 仓库根目录运行。本套件按需验证。

```sh
node apps/cent/scripts/widget-parity/run.mjs web runtime
CENT_WIDGET_CASE=372-empty node apps/cent/scripts/widget-parity/run.mjs web runtime

# 先在 Web 仓库启动 pnpm dev --port 4581，再运行完整矩阵。
CENT_PLAYWRIGHT=/path/to/node_modules/playwright-core \
CENT_WIDGET_IOS_DEVICE=<iOS-simulator-UDID> \
CENT_WIDGET_ANDROID_DEVICE=emulator-5554 \
node apps/cent/scripts/widget-parity/run.mjs all
```

- `web`、`ios`、`android` 可单独运行。使用 `CENT_WIDGET_CASE` 选一个运行时用例。浏览器使用独立 Chromium 会话，`CENT_WIDGET_WIDTH`、`CENT_WIDGET_THEME` 可切换画布和主题，截图默认位于 `/tmp/cent-widget-parity`。
- iOS 使用 `CentX` 和 `WidgetParityUI` schemes。UI 测试只在 Debug 模拟器启动参数下构建内存账本。Android 使用 `.widgetqa` 独立包和模拟器，Compose 用例截图位于测试目标应用的 external files。
- `cases.json` 和脚本是测试源。修改后运行 `node apps/cent/scripts/widget-parity/sync.mjs --write` 更新 iOS 与 Android 的测试资源和哈希。完整矩阵会检查副本，原生测试会核验包内资源。App 正式资源继续走现有 mobile-assets 流程。
- #372 原稿由 ZenQing-Tao 发布，SHA-256 可在同步命令输出中核对。周期预算和报销夹源码取自 Showcase；动图用例使用自制红蓝两帧 WebP 复现与 #378 相同的数据 URI 和播放路径。 [#372 源码出处](https://github.com/glink25/Cent/discussions/372) · [周期预算](https://github.com/glink25/Cent/discussions/375) · [报销夹](https://github.com/glink25/Cent/discussions/376) · [#378](https://github.com/glink25/Cent/discussions/378)

## 规范边界

- 应用内按 API 文档对齐正文和交互。系统弹窗外壳、键盘、系统选择器、触感和字体栅格化保留平台差异。系统桌面 WidgetKit 和 Glance 使用各自的展示机制。
- #379 原稿使用 `clamp(..., vw, ...)`，属于规范外 CSS。仅保留浏览器网格和日／年弹窗对照。日历原稿不进入 App 一致性断言。 [#379 源码出处](https://github.com/glink25/Cent/discussions/379) · [Widget API v2](../../src/components/widget/core/WIDGET_V2_API.md)
