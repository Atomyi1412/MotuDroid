!ifndef MOTUDROID_INSTALL_LOCATION_INCLUDED
!define MOTUDROID_INSTALL_LOCATION_INCLUDED
!include "FileFunc.nsh"
!include "LogicLib.nsh"
!include "Win\COM.nsh"

; Test harnesses override these paths and use an isolated registry namespace.
!ifndef MOTUDROID_INSTALL_REGKEY
!define MOTUDROID_INSTALL_REGKEY "Software\MotuDroid"
!endif
!ifndef MOTUDROID_DESKTOP_SHORTCUT
!define MOTUDROID_DESKTOP_SHORTCUT "$DESKTOP\MotuDroid.lnk"
!endif

!macro MotuDroidLocationTrace message
  !ifdef MOTUDROID_INSTALL_LOCATION_TRACE
    Push $9
    FileOpen $9 "${MOTUDROID_INSTALL_LOCATION_TRACE}" a
    FileSeek $9 0 END
    FileWriteUTF16LE $9 "${message}$\r$\n"
    FileClose $9
    Pop $9
  !endif
!macroend

Function ValidateMotuDroidDirectory
  Exch $0
  Push $1
  ${GetRoot} "$0" $1
  ${If} $1 == ""
    StrCpy $0 ""
  ${ElseIfNot} ${FileExists} "$0\MotuDroid.exe"
    StrCpy $0 ""
  ${Else}
    GetFullPathName $0 "$0"
  ${EndIf}
  Pop $1
  Exch $0
FunctionEnd

Function ReadMotuDroidShortcutDirectory
  Exch $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  StrCpy $4 ""
  ; Read the Unicode target directly; never execute a shortcut or PowerShell.
  System::Call 'ole32::CoInitialize(p 0) i .r6'
  !insertmacro MotuDroidLocationTrace "Shortcut: $0; CoInitialize: $6"
  !insertmacro ComHlpr_CreateInProcInstance ${CLSID_ShellLink} ${IID_IShellLinkW} r1 ".r2"
  !insertmacro MotuDroidLocationTrace "CoCreateInstance: $2"
  ${If} $2 = 0
    StrCpy $3 0
    ${IUnknown::QueryInterface} $1 '("${IID_IPersistFile}",.r3).r2'
    !insertmacro MotuDroidLocationTrace "QueryInterface: $2"
    ${If} $2 = 0
      ${IPersistFile::Load} $3 '(r0,${STGM_READ}).r2'
      !insertmacro MotuDroidLocationTrace "Load: $2"
      ${If} $2 = 0
        ${IShellLink::GetPath} $1 '(.r4,${NSIS_MAX_STRLEN},0,4).r2'
        !insertmacro MotuDroidLocationTrace "GetPath: $2; target: $4"
        ${If} $2 = 0
          ExpandEnvStrings $4 "$4"
          ${GetFileName} "$4" $5
          ${If} $5 == "MotuDroid.exe"
            ${GetParent} "$4" $4
            Push $4
            Call ValidateMotuDroidDirectory
            Pop $4
          ${Else}
            StrCpy $4 ""
          ${EndIf}
        ${Else}
          StrCpy $4 ""
        ${EndIf}
      ${EndIf}
      ${IUnknown::Release} $3 ""
    ${EndIf}
    ${IUnknown::Release} $1 ""
  ${EndIf}
  ${If} $6 = 0
  ${OrIf} $6 = 1
    System::Call 'ole32::CoUninitialize()'
  ${EndIf}
  StrCpy $0 $4
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Exch $0
FunctionEnd

Function ResolveMotuDroidInstallDirectory
  Push $0
  Push $1
  ; NSIS already applied /D to $INSTDIR, but may remove it from $CMDLINE.
  ; Read the original command line so an explicit target always wins.
  System::Call 'kernel32::GetCommandLineW() w .r0'
  ClearErrors
  ${GetOptions} "$0" "/D=" $1
  ${IfNot} ${Errors}
    Goto install_directory_resolved
  ${EndIf}

  ReadRegStr $0 HKCU "${MOTUDROID_INSTALL_REGKEY}" "InstallDir"
  Push $0
  Call ValidateMotuDroidDirectory
  Pop $0
  ${If} $0 != ""
    StrCpy $INSTDIR $0
    Goto install_directory_resolved
  ${EndIf}

  ; Versions through 1.4.1 only saved a desktop shortcut, with no registry entry.
  SetShellVarContext current
  Push "${MOTUDROID_DESKTOP_SHORTCUT}"
  Call ReadMotuDroidShortcutDirectory
  Pop $0
  ${If} $0 != ""
    StrCpy $INSTDIR $0
    Goto install_directory_resolved
  ${EndIf}

  !ifdef MOTUDROID_COMMON_DESKTOP_SHORTCUT
    Push "${MOTUDROID_COMMON_DESKTOP_SHORTCUT}"
  !else
    SetShellVarContext all
    Push "$DESKTOP\MotuDroid.lnk"
    SetShellVarContext current
  !endif
  Call ReadMotuDroidShortcutDirectory
  Pop $0
  ${If} $0 != ""
    StrCpy $INSTDIR $0
  ${EndIf}

install_directory_resolved:
  Pop $1
  Pop $0
FunctionEnd

!macro RememberMotuDroidInstallDirectory
  WriteRegStr HKCU "${MOTUDROID_INSTALL_REGKEY}" "InstallDir" "$INSTDIR"
!macroend
!endif
