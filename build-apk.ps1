# Compound: build a debug APK in one go (Windows).
# Usage (PowerShell, in the repo folder):  .\build-apk.ps1
# Needs: Node.js, Android Studio (for the SDK and its bundled Java), npm install done once.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

# Java: use JAVA_HOME if it's set, otherwise the Java that ships with Android Studio,
# otherwise any JetBrains/IntelliJ-downloaded JDK in %USERPROFILE%\.jdks
$candidates = @()
if ($env:JAVA_HOME) { $candidates += $env:JAVA_HOME }
$candidates += "$env:ProgramFiles\Android\Android Studio\jbr"
$candidates += "${env:LOCALAPPDATA}\Programs\Android Studio\jbr"
if (Test-Path "$HOME\.jdks") { $candidates += (Get-ChildItem "$HOME\.jdks" -Directory | Sort-Object Name -Descending | ForEach-Object { $_.FullName }) }
$jdk = $candidates | Where-Object { $_ -and (Test-Path "$_\bin\java.exe") } | Select-Object -First 1
if (-not $jdk) { Write-Error "No Java found. Install Android Studio (it includes Java) or set JAVA_HOME to a JDK 21." }
$env:JAVA_HOME = $jdk
$env:Path = "$jdk\bin;$env:Path"
Write-Host "Using Java at $jdk"

Write-Host "== 1/2 Syncing web code into the Android project" -ForegroundColor Cyan
npx cap sync android

Write-Host "== 2/2 Building APK (Gradle)" -ForegroundColor Cyan
Push-Location android
.\gradlew --stop | Out-Null
.\gradlew assembleDebug
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Write-Host "BUILD FAILED (exit $code)" -ForegroundColor Red; exit $code }

# android/build.gradle puts build output outside the repo (Windows file locks break Gradle otherwise)
$apkDir = "$HOME\.compound-build\app\outputs\apk\debug"
Write-Host "== Done: $apkDir\app-debug.apk" -ForegroundColor Green
explorer $apkDir
