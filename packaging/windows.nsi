Unicode true
!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"
Name "MotuDroid"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\MotuDroid"
RequestExecutionLevel user
SetCompressor /SOLID lzma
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
Function .onInit
  StrCpy $TestMode "0"
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/TESTMODE" $R1
  ${IfNot} ${Errors}
    StrCpy $TestMode "1"
  ${EndIf}
FunctionEnd
Section "MotuDroid"
  SetOutPath "$INSTDIR"
  SetOverwrite on
  File /r "${SOURCE}\*.*"
  ${If} $TestMode != "1"
    CreateShortCut "$DESKTOP\MotuDroid.lnk" "$INSTDIR\MotuDroid.exe" "" "$INSTDIR\MotuDroid.exe" 0
  ${EndIf}
SectionEnd
