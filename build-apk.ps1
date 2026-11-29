# Compound: build a debug APK in one go.
# Usage (from PowerShell in this folder):  .\build-apk.ps1
$ErrorActionPreference = "Stop"
$jdk = "$HOME\.jdks\jbr-21.0.11"
if (-not (Test-Path "$jdk\bin\java.exe")) { Write-Error "Java 21 not found at $jdk" }
$env:JAVA_HOME = $jdk
$env:Path = "$jdk\bin;$env:Path"

Set-Location $PSScriptRoot
Write-Host "== 1/3 Syncing web code into Android project" -ForegroundColor Cyan
npx cap sync android

Write-Host "== 2/3 Building APK (Gradle)" -ForegroundColor Cyan
Push-Location android
.\gradlew --stop | Out-Null
.\gradlew assembleDebug
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Write-Host "BUILD FAILED (exit $code)" -ForegroundColor Red; exit $code }

$apkDir = "$HOME\.compound-build\app\outputs\apk\debug"
Write-Host "== 3/3 Done: $apkDir\app-debug.apk" -ForegroundColor Green
explorer $apkDir
