!ifndef MOTUDROID_INSTALL_PREFLIGHT_INCLUDED
!define MOTUDROID_INSTALL_PREFLIGHT_INCLUDED
!include "LogicLib.nsh"

; Check only files in the incoming package. Never create or truncate existing files.
Function CheckInstallFileWritable
  Exch $0
  Push $1
  Push $2
  ClearErrors
  IfFileExists "$INSTDIR\$0" 0 install_file_ok
  System::Call 'kernel32::CreateFileW(w "$INSTDIR\$0", i 0x40000000, i 0, p 0, i 3, i 0x80, p 0) p .r1 ?e'
  Pop $2
  ${If} $1 == -1
    SetErrorLevel 2
    IfSilent +2
      MessageBox MB_ICONSTOP|MB_OK "无法覆盖文件：$\r$\n$INSTDIR\$0$\r$\n$\r$\n请关闭 MotuDroid 和使用该文件的程序后重试；如果仍然失败，请检查目录写入权限。安装尚未开始，原有文件未被本次安装修改。"
    Abort
  ${EndIf}
  System::Call 'kernel32::CloseHandle(p r1)'
install_file_ok:
  Pop $2
  Pop $1
  Pop $0
FunctionEnd

!macro CheckInstallFile relative
  Push "${relative}"
  Call CheckInstallFileWritable
!macroend
!endif
