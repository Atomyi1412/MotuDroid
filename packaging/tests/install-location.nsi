#pragma codepage utf-8
Unicode true
!define MOTUDROID_INSTALL_REGKEY "${TEST_REGKEY}"
!ifndef REAL_DIRECTORY_PROBE
!define MOTUDROID_DESKTOP_SHORTCUT "${TEST_ROOT}\desktop\MotuDroid.lnk"
!define MOTUDROID_COMMON_DESKTOP_SHORTCUT "${TEST_ROOT}\common-desktop\MotuDroid.lnk"
!endif
!include "${__FILEDIR__}\..\install-location.nsh"
Name "MotuDroid installer directory test"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\MotuDroid"
RequestExecutionLevel user
SilentInstall silent
Function .onInit
  !ifndef REAL_DIRECTORY_PROBE
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} "$0" "/CREATE-SHORTCUT" $1
    ${IfNot} ${Errors}
      ReadEnvStr $0 "MOTUDROID_TEST_SHORTCUT"
      ReadEnvStr $1 "MOTUDROID_TEST_TARGET"
      ClearErrors
      CreateShortCut "$0" "$1"
      ${If} ${Errors}
        SetErrorLevel 2
      ${Else}
        SetErrorLevel 0
      ${EndIf}
      Quit
    ${EndIf}
  !endif
  Call ResolveMotuDroidInstallDirectory
  FileOpen $0 "${REPORT}" w
  FileWriteUTF16LE /BOM $0 "$INSTDIR"
  FileClose $0
  !ifdef REAL_DIRECTORY_PROBE
    ; Read the actual machine's defaults, then exit before any installation.
    SetErrorLevel 0
    Quit
  !else
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} "$0" "/INSTALL" $1
    ${If} ${Errors}
      SetErrorLevel 0
      Quit
    ${EndIf}
  !endif
FunctionEnd
Section
  SetOutPath "$INSTDIR"
  File /oname=MotuDroid.exe "${TEST_ROOT}\payload\MotuDroid.exe"
  !insertmacro RememberMotuDroidInstallDirectory
SectionEnd
