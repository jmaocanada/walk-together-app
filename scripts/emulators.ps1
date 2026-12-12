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
& .\node_modules\.bin\firebase.cmd emulators:start --only auth,firestore,functions --project demo-walk-together
exit $LASTEXITCODE
