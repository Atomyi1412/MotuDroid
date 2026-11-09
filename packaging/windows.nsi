#pragma codepage utf-8
Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "StrFunc.nsh"
${StrStr}
Name "MotuDroid"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\MotuDroid"
RequestExecutionLevel user
SetCompressor /SOLID lzma
!include "${__FILEDIR__}\install-location.nsh"
!include "${__FILEDIR__}\install-preflight.nsh"
ShowInstDetails show
BrandingText "MotuDroid"
!define MUI_ICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\MotuDroid.exe"
!define MUI_FINISHPAGE_RUN_TEXT "打开 MotuDroid"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_LANGUAGE "SimpChinese"
VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "MotuDroid"
VIAddVersionKey /LANG=2052 "FileDescription" "MotuDroid 安装与更新"
VIAddVersionKey /LANG=2052 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${VERSION}"
Var TestMode
Function ReleaseBundledAdb
  System::Call 'kernel32::SetEnvironmentVariableW(w "MOTUDROID_INSTALL_ADB", w "$INSTDIR\resources\vendor\win32\platform-tools\adb.exe") i .r0'
  InitPluginsDir
  File /oname=$PLUGINSDIR\stop-bundled-adb.ps1 "${__FILEDIR__}\stop-bundled-adb.ps1"
  nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\stop-bundled-adb.ps1" detect'
  Pop $R0
  Pop $R1
  ${If} $R0 == 10
    IfSilent adb_not_released
    MessageBox MB_ICONQUESTION|MB_YESNO "MotuDroid 自带的 ADB 后台服务仍在运行，正在占用安装文件。$\r$\n$\r$\n是否关闭该后台服务并继续安装？其他使用同一 ADB 服务的工具会暂时断开，之后可重新连接。" IDYES adb_release IDNO adb_not_released
adb_release:
    nsExec::ExecToStack '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\stop-bundled-adb.ps1" stop'
    Pop $R0
    Pop $R1
    ${If} $R0 != 0
      IfSilent +2
        MessageBox MB_ICONSTOP "无法关闭 MotuDroid 自带的 ADB 后台服务。请关闭占用该文件的程序后重新运行安装器。$\r$\n$R1"
      SetErrorLevel 2
      Abort
    ${EndIf}
  ${EndIf}
  Return
adb_not_released:
  SetErrorLevel 2
  Abort
FunctionEnd
Function .onInit
  StrCpy $TestMode "0"
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/TESTMODE" $R1
  ${IfNot} ${Errors}
    StrCpy $TestMode "1"
  ${EndIf}
  Call ResolveMotuDroidInstallDirectory
  Call WaitForMotuDroid
FunctionEnd

Function WaitForMotuDroid
  ; The updater starts NSIS before the old Electron process has fully released
  ; AdbWinApi.dll. Wait briefly so the installer can replace the portable folder.
  StrCpy $R2 "0"
wait_for_exit:
  nsExec::ExecToStack '"$SYSDIR\tasklist.exe" /FI "IMAGENAME eq MotuDroid.exe" /NH'
  Pop $R0
  Pop $R1
  ${StrStr} $R3 $R1 "MotuDroid.exe"
  ${If} $R3 == ""
    Return
  ${EndIf}
  IntOp $R2 $R2 + 1
  ${If} $R2 >= 120
    MessageBox MB_ICONSTOP "MotuDroid 仍在运行，无法覆盖旧文件。请先关闭 MotuDroid 后重新运行安装程序。"
    Abort
  ${EndIf}
  Sleep 250
  Goto wait_for_exit
FunctionEnd
Section "MotuDroid"
  ; The app can be restarted while the directory page is open.
  Call WaitForMotuDroid
  Call ReleaseBundledAdb
  !include "${PROBE_FILE}"
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "${SOURCE}\*.*"
  ${If} $TestMode != "1"
    CreateShortCut "$DESKTOP\MotuDroid.lnk" "$INSTDIR\MotuDroid.exe" "" "$INSTDIR\MotuDroid.exe" 0
    !insertmacro RememberMotuDroidInstallDirectory
  ${EndIf}
SectionEnd
