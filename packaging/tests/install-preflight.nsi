Unicode true
!include "${__FILEDIR__}\..\install-preflight.nsh"
Name "MotuDroid preflight test"
OutFile "${OUTPUT}"
InstallDir "${TEST_ROOT}\target"
RequestExecutionLevel user
SilentInstall silent
Section
  !insertmacro CheckInstallFile "icudtl.dat"
  !insertmacro CheckInstallFile "locales\zh-CN.pak"
  !insertmacro CheckInstallFile "new-file.dat"
  SetOutPath "$INSTDIR"
  FileOpen $0 "$INSTDIR\installation-started.txt" w
  FileWrite $0 "started"
  FileClose $0
SectionEnd
