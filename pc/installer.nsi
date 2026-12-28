; Instalador Windows do Droppi PC (item 13, 19/12/2026).
; Compilado com makensis (NSIS) a partir do win-unpacked do
; electron-builder: o electron-builder sozinho pede Wine no
; Linux para assinar o desinstalador; este script entrega o
; mesmo instalavel sem Wine. Uso: makensis installer.nsi
Unicode True
!include "MUI2.nsh"

!ifndef VERSION
  !define VERSION "2.0.23"
!endif

Name "Droppi"
OutFile "dist-installer\Droppi-PC-Windows-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\LilHub"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "Droppi ${VERSION}"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Droppi.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Abrir o Droppi agora"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "PortugueseBR"

Section "Droppi" SecMain
  SetOutPath "$INSTDIR"
  File /r "dist-installer\win-unpacked\*.*"
  CreateShortcut "$DESKTOP\Droppi.lnk" "$INSTDIR\Droppi.exe"
  CreateDirectory "$SMPROGRAMS\Droppi"
  CreateShortcut "$SMPROGRAMS\Droppi\Droppi.lnk" "$INSTDIR\Droppi.exe"
  CreateShortcut "$SMPROGRAMS\Droppi\Desinstalar.lnk" "$INSTDIR\Uninstall.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub" \
    "DisplayName" "Droppi"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub" \
    "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub" \
    "Publisher" "Lil Goat"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub" \
    "DisplayIcon" "$INSTDIR\Droppi.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub" \
    "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub" \
    "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub" \
    "NoRepair" 1
SectionEnd

Section "Uninstall"
  Delete "$DESKTOP\Droppi.lnk"
  RMDir /r "$SMPROGRAMS\Droppi"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\LilHub"
SectionEnd
