$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$target = Get-Content -LiteralPath 'functions/staging-target.json' -Raw | ConvertFrom-Json
$raw = & .\node_modules\.bin\firebase.cmd apps:sdkconfig WEB $target.webAppId --project $target.projectId --json
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$response = ($raw -join "`n") | ConvertFrom-Json
$config = $response.result.sdkConfig
if (!$config) { $config = $response.result }
if ($config.projectId -ne $target.projectId -or $config.appId -ne $target.webAppId -or
    $config.authDomain -ne "$($target.projectId).firebaseapp.com" -or $config.apiKey -notmatch '^[A-Za-z0-9_-]+$' -or
    $config.messagingSenderId -ne ($target.webAppId -split ':')[1]) {
    throw 'Firebase returned web configuration for an unexpected app.'
}

@(
    "VITE_FIREBASE_PROJECT_ID=$($config.projectId)"
    "VITE_FIREBASE_AUTH_DOMAIN=$($config.authDomain)"
    "VITE_FIREBASE_APP_ID=$($config.appId)"
    "VITE_FIREBASE_MESSAGING_SENDER_ID=$($config.messagingSenderId)"
    "VITE_FIREBASE_API_KEY=$($config.apiKey)"
) | Set-Content -LiteralPath '.env.staging.local' -Encoding ascii
Write-Output "Saved the web configuration for $($target.projectId) to .env.staging.local."
