# Create desktop shortcuts for MedReader on Windows.
# All values (including the Chinese shortcut names) come from env vars so this
# file stays pure ASCII and works under Windows PowerShell 5.1.
$ErrorActionPreference = 'Stop'

$shell = New-Object -ComObject WScript.Shell
$specs = @(
  @{ Name = $env:MEDREADER_SHORTCUT_START; Arguments = '' },
  @{ Name = $env:MEDREADER_SHORTCUT_STOP; Arguments = ' stop' }
)

foreach ($spec in $specs) {
  $path = Join-Path $env:MEDREADER_SHORTCUT_DESKTOP ($spec.Name + '.lnk')
  $shortcut = $shell.CreateShortcut($path)
  $shortcut.TargetPath = $env:MEDREADER_SHORTCUT_NODE
  $shortcut.Arguments = '"' + $env:MEDREADER_SHORTCUT_RUNNER + '"' + $spec.Arguments
  $shortcut.WorkingDirectory = $env:MEDREADER_SHORTCUT_CWD
  $shortcut.Description = 'MedReader Agent'
  $shortcut.WindowStyle = 1
  $shortcut.Save()
}
