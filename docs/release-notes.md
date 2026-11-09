MotuDroid 1.4.4 改进 Windows 安装器覆盖安装时的文件占用检查。

- 覆盖前再次检查运行中的 MotuDroid，并逐个检查待覆盖文件是否被占用或缺少写入权限。
- 如果检查失败，安装器在写入前停止并显示具体路径；关闭占用程序或检查权限后可重新运行。
- 保留雷电模拟器兼容修复与 Windows 原安装目录识别。

支持 Windows x64 与 macOS Apple Silicon（arm64），不提供 Intel Mac 发行包。
