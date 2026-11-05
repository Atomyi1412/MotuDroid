#!/bin/bash
set -e
cd "$(dirname "$0")"
APP="$PWD/MotuDroid.app"
if [ ! -d "$APP" ]; then
  echo '请把本文件和 MotuDroid.app 放在同一个目录后再运行。'
  read -r -p '按回车退出…'
  exit 1
fi
echo '正在为本机构建的 MotuDroid 准备本地签名…'
chmod +x "$APP/Contents/MacOS/Electron" "$APP/Contents/Resources/vendor/darwin/platform-tools/adb"
chmod +x "$APP/Contents/Resources/vendor/darwin/go-ios/ios"
/usr/bin/codesign --force --sign - "$APP/Contents/Resources/vendor/darwin/platform-tools/adb"
/usr/bin/codesign --force --sign - "$APP/Contents/Resources/vendor/darwin/go-ios/ios"
/usr/bin/codesign --force --deep --sign - "$APP"
/usr/bin/codesign --verify --deep --strict "$APP"
echo '本地签名已完成，正在打开 MotuDroid。'
/usr/bin/open "$APP"
