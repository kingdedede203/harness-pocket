#define AppVersion GetEnv("APP_VERSION")
[Setup]
AppId=HarnessPocket.LearnHarnessCompanion
AppName=LearnHarness Companion
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\LearnHarness Companion
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\..
OutputBaseFilename=LearnHarness-windows-x64
Compression=lzma2/fast
SolidCompression=yes
UninstallDisplayIcon={app}\desktop\electron.exe
CloseApplications=yes
WizardStyle=modern

[Files]
Source: "..\..\LearnHarness-Host\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userprograms}\LearnHarness Companion"; Filename: "{app}\desktop\electron.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\desktop\electron.exe"; WorkingDir: "{app}"; Description: "Launch LearnHarness Companion"; Flags: nowait postinstall skipifsilent
