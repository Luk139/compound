@echo off
REM Compound: build the Android app, put the website online, upload everything to GitHub.
REM Just double-click this file.
cd /d "%~dp0"

where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed yet. Download it from https://git-scm.com/download/win
  echo ^(click through the installer with the default settings^), then double-click this file again.
  pause
  exit /b 1
)
if not exist ".git" (
  echo === First run: connecting this folder to GitHub ===
  git init -b main
  git remote add origin https://github.com/Luk139/compound.git
)

echo.
echo === 1/3 Building Android app ===
powershell -ExecutionPolicy Bypass -File "%~dp0build-apk.ps1"

echo.
echo === 2/3 Deploying website (incl. the iPhone home-screen app at /app) ===
REM keep the installable iPhone web app identical to the phone app
robocopy "%~dp0www" "%~dp0website\app" /MIR /NFL /NDL /NJH /NJS /NP >nul
if errorlevel 8 echo Copying the phone app into website\app FAILED.
pushd "%~dp0website"
call firebase deploy --only hosting
popd

echo.
echo === 3/3 Uploading to GitHub (the Mac gets it from there) ===
git config user.email >nul 2>nul
if errorlevel 1 (
  echo Git doesn't know who you are yet, so nothing was uploaded. Run once:
  echo   git config --global user.name "Your Name"
  echo   git config --global user.email "you@example.com"
  goto :done
)
git add -A
git commit -q -m "Update %date% %time%" || echo Nothing new to upload.
git push -u origin main

:done
echo.
echo All done. You can close this window.
pause
