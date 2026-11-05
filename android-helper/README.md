# 本地名称读取助手

`MotuDroidLabels.java` 通过 Android PackageManager 读取参数指定应用在设备当前语言下的显示名称，不访问存档、账号、网络或其他私有数据。

预编译产物位于 `assets/labels.dex`，随 Windows/Mac 包一起提供，普通用户不需要 Java 或 Android SDK。程序通过 ADB 将它放在 `/data/local/tmp/` 的随机文件名下，设为只读后用 `app_process` 运行，并在完成后清理。它不会安装 APK、注册服务或要求 root。设备若限制该方式，列表降级为包名搜索，其他导出/安装功能仍然可用。

开发者重新编译需要 JDK 和 Android SDK：

```text
javac -source 8 -target 8 -encoding UTF-8 -classpath <SDK>/platforms/android-35/android.jar -d <临时类目录> android-helper/MotuDroidLabels.java
java -cp <SDK>/build-tools/35.0.0/lib/d8.jar com.android.tools.r8.D8 --lib <SDK>/platforms/android-35/android.jar --min-api 23 --output <临时DEX目录> <临时类目录>/com/motudroid/MotuDroidLabels.class
```

将生成的 `classes.dex` 复制到 `assets/labels.dex` 后重新打包。D8 版本可能需要 JDK 11 或以上；也可使用兼容 JDK 8 的 R8 3.3.75。当前产物使用 JDK 8 + R8 3.3.75，已验证 Android 16 真机。
