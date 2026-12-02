; CastDeck vMix Bridge — instalador Windows (Inno Setup 6)

#define MyAppName "CastDeck vMix Bridge"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "CastDeck / flue.live"
#define MyAppURL "https://cast.flue.live"
#define MyAppExeName "CastDeckVMixBridge.exe"

[Setup]
AppId={{01d3845d-6cb7-4760-b9d1-9475028e6fe3}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
VersionInfoVersion=1.0.0.0
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription={#MyAppName} para vMix
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
DefaultDirName={localappdata}\Programs\CastDeck VMix Bridge
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
MinVersion=10.0.19041
OutputDir=..\dist
OutputBaseFilename=CastDeck-VMix-Bridge-{#MyAppVersion}-Setup
SetupIconFile=assets\castdeck.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
CloseApplicationsFilter=CastDeckVMixBridge.exe
RestartApplications=no
SetupLogging=yes
DisableWelcomePage=no

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na Área de Trabalho"; GroupDescription: "Atalhos:"; Flags: unchecked
Name: "startmenu"; Description: "Criar atalho no Menu Iniciar"; GroupDescription: "Atalhos:"; Flags: checkedonce

[Files]
Source: "..\dist\CastDeckVMixBridge.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion isreadme
Source: "..\EGM.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\CastDeck vMix Bridge"; Filename: "{app}\CastDeckVMixBridge.exe"; Tasks: startmenu
Name: "{group}\Como usar"; Filename: "{app}\README.md"; Tasks: startmenu
Name: "{group}\Desinstalar CastDeck vMix Bridge"; Filename: "{uninstallexe}"; Tasks: startmenu
Name: "{autodesktop}\CastDeck vMix Bridge"; Filename: "{app}\CastDeckVMixBridge.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\CastDeckVMixBridge.exe"; Description: "Abrir o CastDeck vMix Bridge"; Flags: postinstall nowait skipifsilent unchecked
Filename: "{app}\README.md"; Description: "Abrir instruções"; Flags: postinstall shellexec nowait skipifsilent unchecked

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
function InitializeSetup: Boolean;
begin
  Result := True;
  if not IsWin64 then
  begin
    MsgBox('O bridge exige Windows 10/11 64 bits.', mbError, MB_OK);
    Result := False;
  end;
end;
