MotuDroid 1.2.0 增加 iPhone / iPad 连接、应用列表与包体信息、IPA 预览和安装。选中 iOS 设备后隐藏导出入口，后端同步阻止导出。设置增加临时文件和操作记录清理；保留原始包、导出文件、软件设置及设备数据。

顶部设备信息左对齐，“打开安装包”右对齐；“导出目录”移至应用详情的导出选项旁。继续提供明亮、黑暗、绿色主题。

- Windows：完整解压 Windows x64 ZIP，打开 MotuDroid.exe。
- Mac：按 CPU 选择 arm64（Apple Silicon）或 x64（Intel），解压后运行首次启动.command。应用未做 Developer ID 签名或公证。
- iOS：Windows 需要 Apple Devices / iTunes 的设备服务与驱动，设备需解锁并信任电脑。使用签名有效、描述文件允许目标设备安装的 IPA；不提供自动重签名、App Store 包下载或解密。部分系统需先准备开发者模式与匹配的开发者镜像。

43 项自动化测试通过；iOS 安装流程已通过模拟协议与版本回读测试，尚未在 iPhone / iPad 真机验收。Mac 桌面及 USB 操作亦需目标设备验收。Actions 原生构建与工具启动检查不替代这些实机测试。
