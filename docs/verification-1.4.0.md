# 1.4.0 验证范围

新增应用操作管理、APKS / APKM 导入和诊断包导出。

## 可重复验证

- `npm test`：应用操作的确认、包名与设备校验、系统应用保护、成功回读与单条失败任务；使用真实二进制 AndroidManifest.xml 的 APKM 导入与安装协议模拟；bundletool toc.pb 的 SDK / ABI 变体选择；压缩包损坏、身份混入、重复文件和拆分标识；诊断字段白名单、脱敏、离线导出和防覆盖。
- `npm run build`：TypeScript 与生产构建。
- `node scripts/check-update-ui.mjs`：原有更新界面检查。
- `node scripts/check-management-ui.cjs`：隔离的 Electron 窗口、模拟 IPC，无真实设备写入。检查删除确认、取消、错误重试、固定目标、卸载后刷新列表、诊断入口与结果、APKS 预览、明亮/黑暗/绿色主题、紧凑窗口和 iOS 清数据/导出限制。截图保存在 `.build/management-ui/`。
- `node scripts/verify-release.mjs`：发行包内模块、资源、版本和界面文案。

## 验收边界

本轮本机 ADB 设备列表为空。真实 Android 启动、强停、清数据、卸载及 APKS / APKM 安装尚未现场验证；iOS 真机操作与原生 macOS 桌面验收也未完成。协议模拟和 Windows Electron 界面检查不替代这些测试。

APKS 支持普通应用的 SDK / 单 ABI 定向变体、唯一主 APK 的拆分集合和 universal APK；保留语言/密度配置 APK。按需模块不随首装安装；带 Play Asset Delivery 的包及匹配到特殊定向、条件模块、运行时 SDK 的变体会明确拒绝，请开发者先用 bundletool 按目标设备提取。不会声称缺失的动态资源已安装。

诊断包只包含白名单字段和最近 50 条任务，不读取原始安装包、私有数据、配对记录和全量设备日志。自动脱敏覆盖已知设备/应用标识、本机路径、常见地址和凭据模式；自由错误文本仍需分享前审阅。
