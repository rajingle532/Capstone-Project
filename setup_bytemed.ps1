param(
  [string]$WeightsFile = "",
  [string]$WeightsUrl = "",
  [switch]$SkipInstall,
  [switch]$SkipSeed
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

Write-Host "==============================================" -ForegroundColor Cyan
Write-Host "   ByteMed + BharatDerm AI Setup Assistant    " -ForegroundColor Cyan
Write-Host "==============================================" -ForegroundColor Cyan

# 1. Check required runtimes
foreach ($cmd in @("node", "npm", "python")) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) {
    Write-Host "[ERROR] '$cmd' is not installed or not in PATH." -ForegroundColor Red
    Write-Host "Please install Node.js v18+ (https://nodejs.org) and Python 3.10-3.12 (https://python.org) and re-run." -ForegroundColor Yellow
    exit 1
  }
}
Write-Host "[OK] Node ($(node -v)) & Python ($(python --version 2>&1)) detected." -ForegroundColor Green

# 2. Initialize backend/.env if missing
$envFile = Join-Path $Root "backend\.env"
$envExample = Join-Path $Root "backend\.env.example"
if (-not (Test-Path $envFile) -and (Test-Path $envExample)) {
  Copy-Item $envExample $envFile
  Write-Host "[OK] Created backend/.env from backend/.env.example." -ForegroundColor Green
} else {
  Write-Host "[OK] backend/.env already present." -ForegroundColor Green
}

# 3. Ensure Swin-CBM checkpoint exists (> 5 MB)
$weightsDir = Join-Path $Root "ml_service\weights"
$targetCkpt = Join-Path $weightsDir "CBM_ByteMed_finetuned.pth"
$fallbackCkpt = Join-Path $Root "dataverse_files\checkpoints\CBM_SC_MC_type2.pth"
New-Item -ItemType Directory -Force -Path $weightsDir | Out-Null

$hasCkpt = ((Test-Path $targetCkpt) -and ((Get-Item $targetCkpt).Length -gt 5000000)) -or ((Test-Path $fallbackCkpt) -and ((Get-Item $fallbackCkpt).Length -gt 5000000))

if (-not $hasCkpt -and $WeightsFile) {
  if ((Test-Path $WeightsFile) -and ((Get-Item $WeightsFile).Length -gt 5000000)) {
    Write-Host "[INFO] Copying ML checkpoint from $WeightsFile ..." -ForegroundColor Cyan
    Copy-Item $WeightsFile $targetCkpt -Force
    $hasCkpt = $true
  } else {
    Write-Host "[WARN] Provided -WeightsFile not found or invalid: $WeightsFile" -ForegroundColor Yellow
  }
}

if (-not $hasCkpt -and $WeightsUrl) {
  Write-Host "[INFO] Downloading ML checkpoint from $WeightsUrl ..." -ForegroundColor Cyan
  $part = "$targetCkpt.part"
  try {
    Invoke-WebRequest -Uri $WeightsUrl -OutFile $part -UseBasicParsing
    if ((Test-Path $part) -and ((Get-Item $part).Length -gt 5000000)) {
      Move-Item $part $targetCkpt -Force
      $hasCkpt = $true
      Write-Host "[OK] Downloaded weights cleanly to $targetCkpt" -ForegroundColor Green
    }
  } catch {
    if (Test-Path $part) { Remove-Item $part -Force -ErrorAction SilentlyContinue }
    Write-Host "[WARN] Download failed: $($_.Exception.Message)" -ForegroundColor Yellow
  }
}

if ($hasCkpt) {
  Write-Host "[OK] Fine-tuned Swin-CBM ML checkpoint verified locally." -ForegroundColor Green
} else {
  Write-Host "[ACTION NEEDED] Trained ML weights not found locally (~348 MB)." -ForegroundColor Yellow
  Write-Host "  Option A (LAN/Friend PC): Copy CBM_ByteMed_finetuned.pth to: $targetCkpt" -ForegroundColor Yellow
  Write-Host "  Option B (Auto LAN copy): Run .\setup_bytemed.ps1 -WeightsUrl `"http://<TEAMMATE-IP>:9000/CBM_ByteMed_finetuned.pth`"" -ForegroundColor Yellow
  Write-Host "  Option C (Auto Release):  Publish v1.0-weights release on GitHub so ml_service downloads it on startup." -ForegroundColor Yellow
}

# 4. Install dependencies
if (-not $SkipInstall) {
  Write-Host "[INFO] Installing Python ML packages..." -ForegroundColor Cyan
  python -m pip install -r (Join-Path $Root "ml_service\requirements.txt")
  Write-Host "[INFO] Installing Backend Node packages..." -ForegroundColor Cyan
  npm --prefix (Join-Path $Root "backend") install
  Write-Host "[INFO] Installing Frontend Node packages..." -ForegroundColor Cyan
  npm --prefix (Join-Path $Root "frontend") install
}

# 5. Seed MongoDB if reachable
if (-not $SkipSeed) {
  $envContent = if (Test-Path $envFile) { Get-Content $envFile -Raw } else { "" }
  $usesAtlas = $envContent -match "mongodb\+srv://"
  $mongoReady = $usesAtlas

  if (-not $mongoReady) {
    try {
      $tcp = New-Object System.Net.Sockets.TcpClient
      $iar = $tcp.BeginConnect("127.0.0.1", 27017, $null, $null)
      $mongoReady = $iar.AsyncWaitHandle.WaitOne(1500, $false) -and $tcp.Connected
      $tcp.Close()
    } catch {
      $mongoReady = $false
    }
  }

  if ($mongoReady) {
    Write-Host "[INFO] Seeding MongoDB demo accounts & consultations..." -ForegroundColor Cyan
    npm --prefix (Join-Path $Root "backend") run seed
  } else {
    Write-Host "[WARN] Local MongoDB not listening on 127.0.0.1:27017 (and no MongoDB Atlas URI in backend/.env)." -ForegroundColor Yellow
    Write-Host "       Start MongoDB service or paste your Atlas MONGODB_URI into backend/.env, then run: npm --prefix backend run seed" -ForegroundColor Yellow
  }
}

Write-Host "`nSetup check complete! Run .\start_bytemed.ps1 to launch all 3 ByteMed services." -ForegroundColor Green
