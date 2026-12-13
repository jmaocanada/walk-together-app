param([string]$ImportPath)

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

# Prefer the portable Java installation on the setup machine, otherwise use PATH.
$portableJava = Get-Item '.firebase/java/*/bin/java.exe' -ErrorAction SilentlyContinue |
    Select-Object -First 1
if ($portableJava) {
    $env:JAVA_HOME = $portableJava.Directory.Parent.FullName
    $env:PATH = "$($portableJava.DirectoryName);$env:PATH"
}
if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
    throw 'Java 21 is required for the Firestore emulator. Install it and reopen PowerShell.'
}

$env:FIREBASE_EMULATORS_PATH = Join-Path (Get-Location).Path '.firebase/emulators'
$options = @('emulators:start', '--only', 'auth,firestore,functions,storage', '--project', 'demo-walk-together')
if ($ImportPath) { $options += @('--import', $ImportPath) }
$cleanup = Start-Job -ArgumentList (Get-Location).Path -ScriptBlock {
    param($directory)
    Set-Location -LiteralPath $directory
    while ($true) {
        node functions/cleanup-partner-content.cjs
        Start-Sleep -Seconds 300
    }
}
try {
    & .\node_modules\.bin\firebase.cmd @options
    exit $LASTEXITCODE
} finally {
    Stop-Job -Job $cleanup
    Remove-Job -Job $cleanup
}
