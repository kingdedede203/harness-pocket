#define AppVersion GetEnv("APP_VERSION")
[Setup]
AppId=HarnessPocket.LearnHarnessCompanion
AppName=Harness Pocket
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\Harness Pocket
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\..
OutputBaseFilename=HarnessPocket-windows-x64
Compression=lzma2/fast
SolidCompression=yes
SetupIconFile=..\..\web\icon.ico
UninstallDisplayIcon={app}\web\icon.ico
CloseApplications=yes
WizardStyle=modern

[Files]
Source: "..\..\LearnHarness-Host\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
Type: files; Name: "{userprograms}\LearnHarness Companion.lnk"

[Icons]
Name: "{userprograms}\Harness Pocket"; IconFilename: "{app}\web\icon.ico"; Filename: "{app}\desktop\electron.exe"; WorkingDir: "{app}"

[Run]
Filename: "{app}\desktop\electron.exe"; WorkingDir: "{app}"; Description: "Launch Harness Pocket"; Flags: nowait postinstall skipifsilent
