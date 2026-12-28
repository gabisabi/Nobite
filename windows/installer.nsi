; Installs Nobite for the current user only, so it never asks for administrator rights.
; Built by tools/build_app.mjs, which passes VERSION, SOURCE, ICON and OUTPUT.
Unicode true
ManifestDPIAware true
!include "MUI2.nsh"
!include "FileFunc.nsh"

Name "Nobite"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\Nobite"
RequestExecutionLevel user
SetCompressor /SOLID lzma
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Nobite"
VIAddVersionKey "FileDescription" "Nobite installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Nobite"

!define CLIENT "Software\Clients\StartMenuInternet\Nobite"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\Nobite"
!define RUN "Software\Microsoft\Windows\CurrentVersion\Run"
!define APPROVED "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_WELCOMEPAGE_TEXT "Nobite checks links and new downloads for warning signs.$\r$\n$\r$\nIt installs for your Windows account only. After this it shows what it reads, and stays off until you agree."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Nobite.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Open Nobite"
!insertmacro MUI_PAGE_FINISH
!define MUI_UNCONFIRMPAGE_TEXT_TOP "This removes Nobite and its settings. If Nobite is your default browser, Windows will ask you to choose another one the next time you open a link."
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; Always this folder, whatever the command line says: it is emptied on update and removal.
!macro FixFolder
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\Nobite"
  SetShellVarContext current
!macroend

; Asks a running Nobite to quit, then waits until Windows lets go of the program file.
!macro CloseNobite
  IfFileExists "$INSTDIR\Nobite.exe" 0 closed
  ExecWait '"$INSTDIR\Nobite.exe" --quit'
  StrCpy $1 0
  retry:
    ClearErrors
    FileOpen $0 "$INSTDIR\Nobite.exe" a
    IfErrors 0 free
    IntOp $1 $1 + 1
    Sleep 500
    IntCmp $1 20 0 retry 0
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Nobite is still running. Right-click its icon next to the clock, choose Quit, then press Retry." /SD IDCANCEL IDRETRY again
    Abort
  again:
    StrCpy $1 0
    Goto retry
  free:
    FileClose $0
  closed:
!macroend

Function .onInit
  !insertmacro FixFolder
FunctionEnd

Function un.onInit
  !insertmacro FixFolder
FunctionEnd

Section
  !insertmacro CloseNobite
  RMDir /r "$INSTDIR"
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\Nobite.lnk" "$INSTDIR\Nobite.exe"

  ; A link handler that Windows lists under Default apps. Nothing changes until the user picks it there.
  WriteRegStr HKCU "Software\Classes\NobiteURL" "" "Nobite link"
  WriteRegStr HKCU "Software\Classes\NobiteURL" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\NobiteURL\DefaultIcon" "" '"$INSTDIR\Nobite.exe",0'
  WriteRegStr HKCU "Software\Classes\NobiteURL\shell\open\command" "" '"$INSTDIR\Nobite.exe" -- "%1"'
  WriteRegStr HKCU "${CLIENT}" "" "Nobite"
  WriteRegStr HKCU "${CLIENT}\DefaultIcon" "" '"$INSTDIR\Nobite.exe",0'
  WriteRegStr HKCU "${CLIENT}\shell\open\command" "" '"$INSTDIR\Nobite.exe"'
  WriteRegStr HKCU "${CLIENT}\Capabilities" "ApplicationName" "Nobite"
  WriteRegStr HKCU "${CLIENT}\Capabilities" "ApplicationDescription" "Checks each link, then opens it in your browser."
  WriteRegStr HKCU "${CLIENT}\Capabilities" "ApplicationIcon" '"$INSTDIR\Nobite.exe",0'
  WriteRegStr HKCU "${CLIENT}\Capabilities\StartMenu" "StartMenuInternet" "Nobite"
  WriteRegStr HKCU "${CLIENT}\Capabilities\URLAssociations" "http" "NobiteURL"
  WriteRegStr HKCU "${CLIENT}\Capabilities\URLAssociations" "https" "NobiteURL"
  WriteRegStr HKCU "Software\RegisteredApplications" "Nobite" "${CLIENT}\Capabilities"

  ; "Check with Nobite" in the right-click menu of every file.
  WriteRegStr HKCU "Software\Classes\*\shell\Nobite" "" "Check with Nobite"
  WriteRegStr HKCU "Software\Classes\*\shell\Nobite" "Icon" '"$INSTDIR\Nobite.exe",0'
  WriteRegStr HKCU "Software\Classes\*\shell\Nobite\command" "" '"$INSTDIR\Nobite.exe" -- "%1"'

  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "Nobite"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" '"$INSTDIR\Nobite.exe",0'
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" $0
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd

Section Uninstall
  !insertmacro CloseNobite
  Delete "$SMPROGRAMS\Nobite.lnk"
  DeleteRegKey HKCU "Software\Classes\NobiteURL"
  DeleteRegKey HKCU "Software\Classes\*\shell\Nobite"
  DeleteRegKey HKCU "${CLIENT}"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Nobite"
  DeleteRegValue HKCU "${RUN}" "Nobite"
  DeleteRegValue HKCU "${APPROVED}" "Nobite"
  DeleteRegKey HKCU "${UNINSTALL}"
  RMDir /r "$APPDATA\Nobite" ; settings and the saved key
  RMDir /r "$INSTDIR"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
SectionEnd
