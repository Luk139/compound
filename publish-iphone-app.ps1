# Compound: publish the phone app as an installable web app for iPhone.
# Copies www\ into website\app\ and deploys the website, so the app lives at
#   https://iron-log-5324e.firebaseapp.com/app/
# Usage (PowerShell, in this folder):  .\publish-iphone-app.ps1
Set-Location $PSScriptRoot
Write-Host "== 1/2 Copying the phone app into website\app" -ForegroundColor Cyan
robocopy www website\app /MIR /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Write-Host "COPY FAILED (robocopy exit $LASTEXITCODE)" -ForegroundColor Red; exit 1 }

Write-Host "== 2/2 Deploying to Firebase Hosting" -ForegroundColor Cyan
Push-Location website
firebase deploy --only hosting
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Write-Host "DEPLOY FAILED (exit $code)" -ForegroundColor Red; exit $code }
Write-Host "== Done: open https://iron-log-5324e.firebaseapp.com/app/ in Safari on the iPhone" -ForegroundColor Green
