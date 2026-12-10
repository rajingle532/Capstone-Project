# ByteMed Full Stack Launcher (ML Service + Node Backend + React Frontend)
# Run inside Windows PowerShell: .\start_bytemed.ps1

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Auto-create backend/.env from backend/.env.example on fresh clones
$EnvFile = Join-Path $Root "backend\.env"
$EnvExample = Join-Path $Root "backend\.env.example"
if (-not (Test-Path $EnvFile) -and (Test-Path $EnvExample)) {
  Copy-Item $EnvExample $EnvFile
  Write-Host "Created backend/.env from backend/.env.example" -ForegroundColor Yellow
}

if (-not (Test-Path (Join-Path $Root "backend\node_modules")) -or -not (Test-Path (Join-Path $Root "frontend\node_modules"))) {
  Write-Host "Missing node_modules detected! Run .\setup_bytemed.ps1 first to install dependencies and seed MongoDB." -ForegroundColor Red
  exit 1
}

Write-Host "Starting ByteMed Dermatology PyTorch ML API on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root'; python ml_service/app.py"

Write-Host "Starting ByteMed Node Backend + Socket.IO on http://localhost:5000 ..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\backend'; npm start"

Write-Host "Starting ByteMed Vite Frontend on http://localhost:5173 ..." -ForegroundColor Magenta
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$Root\frontend'; npm run dev"

Write-Host "All 3 ByteMed services launched! Open http://localhost:5173 in your browser." -ForegroundColor Yellow
