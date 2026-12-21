; NovaPulse PC - custom NSIS branding, first-run language page and install marker.
;
; The visual branding (sidebar + header) comes from the BMP assets referenced in
; package.json. The first page of the wizard is a fully custom full-window page:
; it shows the NovaPulse sidebar, lets the user pick the installer/app language
; and applies that choice to the rest of the wizard. The language is detected
; from Windows on first run and remembered for later installs/updates.

!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!define NP_LANG_COUNT 17

; NSIS language ids. They are only declared by MUI_LANGUAGE at the end of the
; generated script, so define the values we need here to keep this include
; self-contained and to allow the custom page to set $LANGUAGE directly.
!define NP_LANG_ENGLISH 1033
!define NP_LANG_FRENCH 1036
!define NP_LANG_GERMAN 1031
!define NP_LANG_SPANISHINTERNATIONAL 3082
!define NP_LANG_ITALIAN 1040
!define NP_LANG_PORTUGUESEBR 1046
!define NP_LANG_PORTUGUESE 2070
!define NP_LANG_DUTCH 1043
!define NP_LANG_POLISH 1045
!define NP_LANG_TURKISH 1055
!define NP_LANG_RUSSIAN 1049
!define NP_LANG_UKRAINIAN 1058
!define NP_LANG_ARABIC 1025
!define NP_LANG_JAPANESE 1041
!define NP_LANG_KOREAN 1042
!define NP_LANG_SIMPCHINESE 2052
!define NP_LANG_SWEDISH 1053

!ifndef BUILD_UNINSTALLER
Var NovaPulseWelcomePage
Var NovaPulseWelcomeImage
Var NovaPulseWelcomeImageHandle
Var NovaPulseWelcomeTitle
Var NovaPulseWelcomeText
Var NovaPulseLanguageLabel
Var NovaPulseLanguageList
Var NovaPulseVersionLabel
Var NovaPulseLangIndex
Var NovaPulseLangId

; ---------------------------------------------------------------------------
; First page strings (one entry per installer language).
; English is the fallback, so it must stay first.
; ---------------------------------------------------------------------------
LangString NP_WELCOME_TITLE ${NP_LANG_ENGLISH} "Welcome to NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_ENGLISH} "Choose the language for the installation and for NovaPulse PC. You can change the app language later in the settings."
LangString NP_LANGUAGE_LABEL ${NP_LANG_ENGLISH} "Language"

LangString NP_WELCOME_TITLE ${NP_LANG_FRENCH} "Bienvenue dans NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_FRENCH} "Choisissez la langue de l'installation et de NovaPulse PC. Vous pourrez changer la langue de l'application plus tard dans les paramètres."
LangString NP_LANGUAGE_LABEL ${NP_LANG_FRENCH} "Langue"

LangString NP_WELCOME_TITLE ${NP_LANG_GERMAN} "Willkommen bei NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_GERMAN} "Wählen Sie die Sprache für die Installation und für NovaPulse PC. Die App-Sprache können Sie später in den Einstellungen ändern."
LangString NP_LANGUAGE_LABEL ${NP_LANG_GERMAN} "Sprache"

LangString NP_WELCOME_TITLE ${NP_LANG_SPANISHINTERNATIONAL} "Bienvenido a NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_SPANISHINTERNATIONAL} "Elige el idioma de la instalación y de NovaPulse PC. Podrás cambiar el idioma de la aplicación más tarde en los ajustes."
LangString NP_LANGUAGE_LABEL ${NP_LANG_SPANISHINTERNATIONAL} "Idioma"

LangString NP_WELCOME_TITLE ${NP_LANG_ITALIAN} "Benvenuto in NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_ITALIAN} "Scegli la lingua per l'installazione e per NovaPulse PC. Potrai cambiare la lingua dell'app in seguito nelle impostazioni."
LangString NP_LANGUAGE_LABEL ${NP_LANG_ITALIAN} "Lingua"

LangString NP_WELCOME_TITLE ${NP_LANG_PORTUGUESEBR} "Bem-vindo ao NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_PORTUGUESEBR} "Escolha o idioma da instalação e do NovaPulse PC. Você poderá alterar o idioma do aplicativo mais tarde nas configurações."
LangString NP_LANGUAGE_LABEL ${NP_LANG_PORTUGUESEBR} "Idioma"

LangString NP_WELCOME_TITLE ${NP_LANG_PORTUGUESE} "Bem-vindo ao NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_PORTUGUESE} "Escolha o idioma da instalação e do NovaPulse PC. Poderá alterar o idioma da aplicação mais tarde nas definições."
LangString NP_LANGUAGE_LABEL ${NP_LANG_PORTUGUESE} "Idioma"

LangString NP_WELCOME_TITLE ${NP_LANG_DUTCH} "Welkom bij NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_DUTCH} "Kies de taal voor de installatie en voor NovaPulse PC. Je kunt de taal van de app later wijzigen in de instellingen."
LangString NP_LANGUAGE_LABEL ${NP_LANG_DUTCH} "Taal"

LangString NP_WELCOME_TITLE ${NP_LANG_POLISH} "Witamy w NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_POLISH} "Wybierz język instalacji i aplikacji NovaPulse PC. Język aplikacji możesz później zmienić w ustawieniach."
LangString NP_LANGUAGE_LABEL ${NP_LANG_POLISH} "Język"

LangString NP_WELCOME_TITLE ${NP_LANG_TURKISH} "NovaPulse PC'ye hoş geldiniz"
LangString NP_WELCOME_TEXT ${NP_LANG_TURKISH} "Kurulum ve NovaPulse PC için dili seçin. Uygulama dilini daha sonra ayarlardan değiştirebilirsiniz."
LangString NP_LANGUAGE_LABEL ${NP_LANG_TURKISH} "Dil"

LangString NP_WELCOME_TITLE ${NP_LANG_RUSSIAN} "Добро пожаловать в NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_RUSSIAN} "Выберите язык установки и NovaPulse PC. Язык приложения можно изменить позже в настройках."
LangString NP_LANGUAGE_LABEL ${NP_LANG_RUSSIAN} "Язык"

LangString NP_WELCOME_TITLE ${NP_LANG_UKRAINIAN} "Ласкаво просимо до NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_UKRAINIAN} "Виберіть мову встановлення та NovaPulse PC. Мову застосунку можна змінити пізніше в налаштуваннях."
LangString NP_LANGUAGE_LABEL ${NP_LANG_UKRAINIAN} "Мова"

LangString NP_WELCOME_TITLE ${NP_LANG_ARABIC} "مرحبًا بك في NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_ARABIC} "اختر لغة التثبيت ولغة NovaPulse PC. يمكنك تغيير لغة التطبيق لاحقًا من الإعدادات."
LangString NP_LANGUAGE_LABEL ${NP_LANG_ARABIC} "اللغة"

LangString NP_WELCOME_TITLE ${NP_LANG_JAPANESE} "NovaPulse PC へようこそ"
LangString NP_WELCOME_TEXT ${NP_LANG_JAPANESE} "インストールと NovaPulse PC で使用する言語を選択してください。アプリの言語は後から設定で変更できます。"
LangString NP_LANGUAGE_LABEL ${NP_LANG_JAPANESE} "言語"

LangString NP_WELCOME_TITLE ${NP_LANG_KOREAN} "NovaPulse PC에 오신 것을 환영합니다"
LangString NP_WELCOME_TEXT ${NP_LANG_KOREAN} "설치 및 NovaPulse PC에 사용할 언어를 선택하세요. 앱 언어는 나중에 설정에서 변경할 수 있습니다."
LangString NP_LANGUAGE_LABEL ${NP_LANG_KOREAN} "언어"

LangString NP_WELCOME_TITLE ${NP_LANG_SIMPCHINESE} "欢迎使用 NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_SIMPCHINESE} "请选择安装程序和 NovaPulse PC 使用的语言。您可以稍后在设置中更改应用语言。"
LangString NP_LANGUAGE_LABEL ${NP_LANG_SIMPCHINESE} "语言"

LangString NP_WELCOME_TITLE ${NP_LANG_SWEDISH} "Välkommen till NovaPulse PC"
LangString NP_WELCOME_TEXT ${NP_LANG_SWEDISH} "Välj språk för installationen och för NovaPulse PC. Du kan byta appens språk senare i inställningarna."
LangString NP_LANGUAGE_LABEL ${NP_LANG_SWEDISH} "Språk"

; ---------------------------------------------------------------------------
; Page registration. assistedInstaller.nsh expands this instead of inserting
; its default welcome page, so this is the very first window of the installer.
; ---------------------------------------------------------------------------
!macro customWelcomePage
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGE_FUNCTION_FULLWINDOW
  Page custom NovaPulseWelcomePageShow NovaPulseWelcomePageLeave
!macroend

; Auto-detect the language before the wizard is created, so the first page and
; its buttons are already localized correctly.
!macro customInit
  Call NovaPulseDetectLanguage
!macroend

Function NovaPulseIsSupportedLanguage
  ; Input: $0 = language id. Output: $1 = "1" when supported, "0" otherwise.
  StrCpy $1 "0"
  ${If} $0 == ${NP_LANG_ENGLISH}
  ${OrIf} $0 == ${NP_LANG_FRENCH}
  ${OrIf} $0 == ${NP_LANG_GERMAN}
  ${OrIf} $0 == ${NP_LANG_SPANISHINTERNATIONAL}
  ${OrIf} $0 == ${NP_LANG_ITALIAN}
  ${OrIf} $0 == ${NP_LANG_PORTUGUESEBR}
  ${OrIf} $0 == ${NP_LANG_PORTUGUESE}
  ${OrIf} $0 == ${NP_LANG_DUTCH}
  ${OrIf} $0 == ${NP_LANG_POLISH}
  ${OrIf} $0 == ${NP_LANG_TURKISH}
  ${OrIf} $0 == ${NP_LANG_RUSSIAN}
  ${OrIf} $0 == ${NP_LANG_UKRAINIAN}
  ${OrIf} $0 == ${NP_LANG_ARABIC}
  ${OrIf} $0 == ${NP_LANG_JAPANESE}
  ${OrIf} $0 == ${NP_LANG_KOREAN}
  ${OrIf} $0 == ${NP_LANG_SIMPCHINESE}
  ${OrIf} $0 == ${NP_LANG_SWEDISH}
    StrCpy $1 "1"
  ${EndIf}
FunctionEnd

Function NovaPulseDetectLanguage
  StrCpy $LANGUAGE ${NP_LANG_ENGLISH}

  ; Reuse the language picked during a previous install/update when possible.
  ReadRegStr $0 SHCTX "Software\NovaPulse\PC" "InstallerLanguage"
  ${If} $0 != ""
    Call NovaPulseIsSupportedLanguage
    ${If} $1 == "1"
      StrCpy $LANGUAGE $0
      Return
    ${EndIf}
  ${EndIf}

  ; Otherwise follow the Windows display language.
  System::Call 'kernel32::GetUserDefaultUILanguage() i .r0'
  IntOp $1 $0 & 1023 ; primary language id

  ${If} $1 == 1
    StrCpy $LANGUAGE ${NP_LANG_ARABIC}
  ${ElseIf} $1 == 4
    ${If} $0 == ${NP_LANG_SIMPCHINESE}
    ${OrIf} $0 == 4100 ; zh-SG
      StrCpy $LANGUAGE ${NP_LANG_SIMPCHINESE}
    ${EndIf}
  ${ElseIf} $1 == 7
    StrCpy $LANGUAGE ${NP_LANG_GERMAN}
  ${ElseIf} $1 == 9
    StrCpy $LANGUAGE ${NP_LANG_ENGLISH}
  ${ElseIf} $1 == 10
    StrCpy $LANGUAGE ${NP_LANG_SPANISHINTERNATIONAL}
  ${ElseIf} $1 == 12
    StrCpy $LANGUAGE ${NP_LANG_FRENCH}
  ${ElseIf} $1 == 16
    StrCpy $LANGUAGE ${NP_LANG_ITALIAN}
  ${ElseIf} $1 == 17
    StrCpy $LANGUAGE ${NP_LANG_JAPANESE}
  ${ElseIf} $1 == 18
    StrCpy $LANGUAGE ${NP_LANG_KOREAN}
  ${ElseIf} $1 == 19
    StrCpy $LANGUAGE ${NP_LANG_DUTCH}
  ${ElseIf} $1 == 21
    StrCpy $LANGUAGE ${NP_LANG_POLISH}
  ${ElseIf} $1 == 22
    ${If} $0 == ${NP_LANG_PORTUGUESEBR}
      StrCpy $LANGUAGE ${NP_LANG_PORTUGUESEBR}
    ${Else}
      StrCpy $LANGUAGE ${NP_LANG_PORTUGUESE}
    ${EndIf}
  ${ElseIf} $1 == 25
    StrCpy $LANGUAGE ${NP_LANG_RUSSIAN}
  ${ElseIf} $1 == 29
    StrCpy $LANGUAGE ${NP_LANG_SWEDISH}
  ${ElseIf} $1 == 31
    StrCpy $LANGUAGE ${NP_LANG_TURKISH}
  ${ElseIf} $1 == 34
    StrCpy $LANGUAGE ${NP_LANG_UKRAINIAN}
  ${EndIf}
FunctionEnd

Function NovaPulseLanguageChanged
  ${NSD_CB_GetSelectionIndex} $NovaPulseLanguageList $NovaPulseLangIndex
  SendMessage $NovaPulseLanguageList ${CB_GETITEMDATA} $NovaPulseLangIndex 0 $NovaPulseLangId
  ${If} $NovaPulseLangId != ""
    StrCpy $LANGUAGE $NovaPulseLangId
  ${EndIf}

  ; Refresh this page in the newly selected language.
  SendMessage $NovaPulseWelcomeTitle ${WM_SETTEXT} 0 "STR:$(NP_WELCOME_TITLE)"
  SendMessage $NovaPulseWelcomeText ${WM_SETTEXT} 0 "STR:$(NP_WELCOME_TEXT)"
  SendMessage $NovaPulseLanguageLabel ${WM_SETTEXT} 0 "STR:$(NP_LANGUAGE_LABEL)"

  ; The wizard buttons are created once, so update them explicitly.
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$(^NextBtn)"
  GetDlgItem $0 $HWNDPARENT 2
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$(^CancelBtn)"
  GetDlgItem $0 $HWNDPARENT 3
  SendMessage $0 ${WM_SETTEXT} 0 "STR:$(^BackBtn)"
  SendMessage $HWNDPARENT ${WM_SETTEXT} 0 "STR:$(^SetupCaption)"
FunctionEnd

Function NovaPulseWelcomePageShow
  InitPluginsDir

  nsDialogs::Create 1044
  Pop $NovaPulseWelcomePage
  ${If} $NovaPulseWelcomePage == error
    Abort
  ${EndIf}

  nsDialogs::SetRTL $(^RTL)
  SetCtlColors $NovaPulseWelcomePage "" "FFFFFF"

  ; Sidebar (same artwork as the other branded pages).
  File /oname=$PLUGINSDIR\novapulse-wizard.bmp "${MUI_WELCOMEFINISHPAGE_BITMAP}"
  ${NSD_CreateBitmap} 0u 0u 109u 193u ""
  Pop $NovaPulseWelcomeImage
  ${NSD_SetStretchedImage} $NovaPulseWelcomeImage "$PLUGINSDIR\novapulse-wizard.bmp" $NovaPulseWelcomeImageHandle

  ; Small overline above the title.
  ${NSD_CreateLabel} 120u 12u 192u 9u "NOVAPULSE PC"
  Pop $0
  SetCtlColors $0 "82828F" "FFFFFF"
  CreateFont $1 "$(^Font)" "8" "700"
  SendMessage $0 ${WM_SETFONT} $1 0

  ; Title.
  ${NSD_CreateLabel} 120u 23u 192u 40u "$(NP_WELCOME_TITLE)"
  Pop $NovaPulseWelcomeTitle
  SetCtlColors $NovaPulseWelcomeTitle "000000" "FFFFFF"
  CreateFont $0 "$(^Font)" "14" "700"
  SendMessage $NovaPulseWelcomeTitle ${WM_SETFONT} $0 0

  ; Body text.
  ${NSD_CreateLabel} 120u 64u 192u 40u "$(NP_WELCOME_TEXT)"
  Pop $NovaPulseWelcomeText
  SetCtlColors $NovaPulseWelcomeText "5C5C66" "FFFFFF"
  CreateFont $1 "$(^Font)" "9" "400"
  SendMessage $NovaPulseWelcomeText ${WM_SETFONT} $1 0

  ; Divider.
  ${NSD_CreateHLine} 120u 110u 192u 0u ""
  Pop $0

  ; Language label.
  ${NSD_CreateLabel} 120u 120u 192u 9u "$(NP_LANGUAGE_LABEL)"
  Pop $NovaPulseLanguageLabel
  SetCtlColors $NovaPulseLanguageLabel "82828F" "FFFFFF"
  CreateFont $1 "$(^Font)" "8" "700"
  SendMessage $NovaPulseLanguageLabel ${WM_SETFONT} $1 0

  ; Language dropdown. Item data stores the NSIS language id.
  ${NSD_CreateDropList} 120u 132u 192u 72u ""
  Pop $NovaPulseLanguageList
  ${NSD_CB_AddString} $NovaPulseLanguageList "English"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 0 ${NP_LANG_ENGLISH}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Français"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 1 ${NP_LANG_FRENCH}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Deutsch"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 2 ${NP_LANG_GERMAN}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Español"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 3 ${NP_LANG_SPANISHINTERNATIONAL}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Italiano"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 4 ${NP_LANG_ITALIAN}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Português (Brasil)"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 5 ${NP_LANG_PORTUGUESEBR}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Português (Portugal)"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 6 ${NP_LANG_PORTUGUESE}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Nederlands"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 7 ${NP_LANG_DUTCH}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Polski"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 8 ${NP_LANG_POLISH}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Türkçe"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 9 ${NP_LANG_TURKISH}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Русский"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 10 ${NP_LANG_RUSSIAN}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Українська"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 11 ${NP_LANG_UKRAINIAN}
  ${NSD_CB_AddString} $NovaPulseLanguageList "العربية"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 12 ${NP_LANG_ARABIC}
  ${NSD_CB_AddString} $NovaPulseLanguageList "日本語"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 13 ${NP_LANG_JAPANESE}
  ${NSD_CB_AddString} $NovaPulseLanguageList "한국어"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 14 ${NP_LANG_KOREAN}
  ${NSD_CB_AddString} $NovaPulseLanguageList "简体中文"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 15 ${NP_LANG_SIMPCHINESE}
  ${NSD_CB_AddString} $NovaPulseLanguageList "Svenska"
  SendMessage $NovaPulseLanguageList ${CB_SETITEMDATA} 16 ${NP_LANG_SWEDISH}

  ; Preselect the detected language.
  StrCpy $NovaPulseLangIndex 0
  ${Do}
    SendMessage $NovaPulseLanguageList ${CB_GETITEMDATA} $NovaPulseLangIndex 0 $0
    ${If} $0 == $LANGUAGE
      ${NSD_CB_SetSelectionIndex} $NovaPulseLanguageList $NovaPulseLangIndex
      ${ExitDo}
    ${EndIf}
    IntOp $NovaPulseLangIndex $NovaPulseLangIndex + 1
  ${LoopUntil} $NovaPulseLangIndex >= ${NP_LANG_COUNT}

  ${NSD_OnChange} $NovaPulseLanguageList NovaPulseLanguageChanged

  ; Small build marker in the bottom-right corner.
  ${NSD_CreateLabel} 120u 180u 192u 8u "v${VERSION}"
  Pop $NovaPulseVersionLabel
  SetCtlColors $NovaPulseVersionLabel "A2A2AD" "FFFFFF"
  CreateFont $1 "$(^Font)" "8" "400"
  SendMessage $NovaPulseVersionLabel ${WM_SETFONT} $1 0

  Call muiPageLoadFullWindow
  nsDialogs::Show
  Call muiPageUnloadFullWindow

  ${NSD_FreeImage} $NovaPulseWelcomeImageHandle
FunctionEnd

Function NovaPulseWelcomePageLeave
  ; $LANGUAGE already contains the dropdown selection.
FunctionEnd
!endif ; BUILD_UNINSTALLER

; ---------------------------------------------------------------------------
; Install marker: remembers the installer language and install path.
; ---------------------------------------------------------------------------
!macro customInstall
  WriteRegStr SHCTX "Software\NovaPulse\PC" "InstallerLanguage" "$LANGUAGE"
  WriteRegStr SHCTX "Software\NovaPulse\PC" "InstallPath" "$INSTDIR"
  ; Remove the legacy no-space shortcut created by older installer builds.
  ; The installer now owns the single canonical "NovaPulse.lnk" shortcut.
  Delete "$DESKTOP\NovaPulsePC.lnk"
  ; Keep Windows notification and taskbar identity aligned with the running app.
  ${if} ${FileExists} "$newStartMenuLink"
    WinShell::SetLnkAUMI "$newStartMenuLink" "com.novapulse.pc"
    ; Remove the legacy duplicate in this installation's Start Menu scope.
    Delete "$SMPROGRAMS\NovaPulsePC.lnk"
  ${endIf}
  ${if} ${FileExists} "$newDesktopLink"
    WinShell::SetLnkAUMI "$newDesktopLink" "com.novapulse.pc"
  ${endIf}
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

!macro customUnInstall
  ; Clean up the legacy shortcut if this installation was upgraded in place.
  Delete "$DESKTOP\NovaPulsePC.lnk"
  DeleteRegKey SHCTX "Software\NovaPulse\PC"
!macroend
