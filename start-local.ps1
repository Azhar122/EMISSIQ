# EMISSIQ one-command local start (Windows PowerShell).
#   .\start-local.ps1              start API + web, open the browser
#   .\start-local.ps1 -Reseed      wipe and re-seed the local SQLite database first
#   .\start-local.ps1 -NoBrowser   do not open the browser
# First run creates the Python venv, installs dependencies and seeds the DB.
param([switch]$Reseed, [switch]$NoBrowser)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$api  = Join-Path $root "services\api"
$web  = Join-Path $root "apps\web"
$py   = Join-Path $api ".venv\Scripts\python.exe"

function Test-Port($p) { [bool](Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue) }
foreach ($p in 8000, 3000) {
  if (Test-Port $p) { Write-Host "Port $p is already in use. Close the other process (or old EMISSIQ windows) and retry." -ForegroundColor Red; exit 1 }
}

# --- backend environment ---------------------------------------------------
if (-not (Test-Path (Join-Path $root ".env"))) {
  "DATABASE_URL=sqlite:///./emissiq_dev.db`nAI_PROVIDER_ORDER=groq,ollama,scripted" | Set-Content (Join-Path $root ".env") -Encoding ascii
  Write-Host "Created .env (local SQLite)."
}
if (-not (Test-Path $py)) {
  Write-Host "Creating Python venv..." -ForegroundColor Cyan
  python -m venv (Join-Path $api ".venv")
}
& $py -c "import fastapi, uvicorn, sqlalchemy, pandas" 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host "Installing backend dependencies (first run, about a minute)..." -ForegroundColor Cyan
  & $py -m pip install -q -r (Join-Path $api "requirements.txt")
}
Push-Location $api
$db = Join-Path $api "emissiq_dev.db"
# Seed dates are relative to the day of seeding, so refresh when older than 5 days.
$marker = Join-Path $api ".seeded"
$stale = (-not (Test-Path $marker)) -or ((Get-Date) - (Get-Item $marker).LastWriteTime).TotalDays -gt 5
if ($Reseed -or $stale -or -not (Test-Path $db)) {
  Write-Host "Seeding local database..." -ForegroundColor Cyan
  & $py -m emissiq.db.init
  & $py -m emissiq.db.seed
  if ($LASTEXITCODE -eq 0) { Get-Date | Set-Content $marker }
}
Pop-Location

# --- frontend environment --------------------------------------------------
$envLocal = Join-Path $web ".env.local"
if (-not (Test-Path $envLocal)) {
  "NEXT_PUBLIC_API_BASE=http://localhost:8000`nNEXT_PUBLIC_WS_BASE=ws://localhost:8000" | Set-Content $envLocal -Encoding ascii
  Write-Host "Created apps/web/.env.local."
}
if (-not (Test-Path (Join-Path $web "node_modules"))) {
  Write-Host "Installing frontend dependencies (first run)..." -ForegroundColor Cyan
  Push-Location $web; npm install; Pop-Location
}

# --- launch ----------------------------------------------------------------
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$host.UI.RawUI.WindowTitle='EMISSIQ API'; Set-Location '$api'; & '$py' -m uvicorn emissiq.main:app --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "`$host.UI.RawUI.WindowTitle='EMISSIQ Web'; Set-Location '$web'; npm run dev"

Write-Host "Waiting for the API..." -ForegroundColor Cyan
for ($i = 0; $i -lt 60; $i++) {
  try { if ((Invoke-RestMethod http://localhost:8000/health -TimeoutSec 2).status -eq "ok") { break } } catch { Start-Sleep 1 }
}
Write-Host "Waiting for the web app (first page compile takes a few seconds)..." -ForegroundColor Cyan
for ($i = 0; $i -lt 90; $i++) {
  try { Invoke-WebRequest http://localhost:3000/en/dashboard -UseBasicParsing -TimeoutSec 5 | Out-Null; break } catch { Start-Sleep 1 }
}
Write-Host "`nEMISSIQ is running:" -ForegroundColor Green
Write-Host "  Web  http://localhost:3000/en/dashboard"
Write-Host "  API  http://localhost:8000/docs"
Write-Host "Close the two 'EMISSIQ' windows to stop."
if (-not $NoBrowser) { Start-Process "http://localhost:3000/en/dashboard" }
