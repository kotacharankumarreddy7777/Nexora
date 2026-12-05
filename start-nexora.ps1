# NEXORA — single-command launcher (Windows PowerShell)
# Usage (from anywhere):
#   powershell -ExecutionPolicy Bypass -File "C:\Users\ASUS\Desktop\MD1106_Development_Workspace_Complete_Starter\MD1106_Development_Workspace\start-nexora.ps1"
# Starts: Backend :8000 · Agent :4317 · Frontend :5173  (each in its own window)
$ErrorActionPreference = 'Stop'

$Root     = 'C:\Users\ASUS\Desktop\MD1106_Development_Workspace_Complete_Starter\MD1106_Development_Workspace'
$Backend  = Join-Path $Root 'backend'
$Frontend = Join-Path $Root 'frontend'
$Agent    = Join-Path $Root 'local-agent'
$Python   = Join-Path $Backend '.venv\Scripts\python.exe'

function Test-PortFree([int]$Port) {
  $busy = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  return -not [bool]$busy
}

function Start-NexoraService([string]$Title, [string]$WorkDir, [string]$Command) {
  Write-Host ""
  Write-Host "=== $Title ===" -ForegroundColor Cyan
  Write-Host "Folder : $WorkDir"
  Write-Host "Command: $Command"
  Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoExit', '-Command', "Set-Location -LiteralPath '$WorkDir'; $Command") -WindowStyle Normal
}

Write-Host 'NEXORA - One Workspace. Every Project. Unlimited Possibilities.'
Write-Host 'Root: ' -NoNewline; Write-Host $Root

# --- pre-flight checks ---
$missing = @()
if (-not (Test-Path -LiteralPath $Python))   { $missing += "Backend venv missing: $Python (create: py -3.12 -m venv .venv inside backend)" }
if (-not (Test-Path -LiteralPath (Join-Path $Frontend 'node_modules\.bin\vite.cmd'))) { $missing += 'Frontend deps missing: run npm install inside frontend' }
if (-not (Test-Path -LiteralPath (Join-Path $Agent 'node_modules\.bin\tsx.cmd')))    { $missing += 'Agent deps missing: run npm install inside local-agent' }

$ports = @{ Backend = 8000; Agent = 4317; Frontend = 5173 }
foreach ($name in $ports.Keys) {
  if (-not (Test-PortFree $ports[$name])) {
    Write-Host "WARNING: port $($ports[$name]) ($name) is already in use - that service may already be running." -ForegroundColor Yellow
  }
}

if ($missing.Count -gt 0) {
  Write-Host ''
  Write-Host 'Cannot start - fix these first:' -ForegroundColor Red
  $missing | ForEach-Object { Write-Host "  - $_" -ForegroundColor Red }
  exit 1
}

# Ensure agent .env exists (pairing code required to pair devices)
$agentEnv = Join-Path $Agent '.env'
if (-not (Test-Path -LiteralPath $agentEnv)) {
  Copy-Item -LiteralPath (Join-Path $Agent '.env.example') -Destination $agentEnv
  Write-Host ''
  Write-Host 'Created local-agent\.env from .env.example - set a long AGENT_PAIRING_CODE in it before pairing devices.' -ForegroundColor Yellow
}

# --- start all three ---
Start-NexoraService -Title 'Backend (FastAPI :8000)' -WorkDir $Backend -Command "& '$Python' -m uvicorn app.main:app --port 8000"
Start-NexoraService -Title 'Local Agent (Nexora Agent :4317)' -WorkDir $Agent -Command 'npm run dev'
Start-NexoraService -Title 'Frontend (Vite :5173)' -WorkDir $Frontend -Command 'npm run dev'

Write-Host ''
Write-Host 'All three services are starting in separate windows.' -ForegroundColor Green
Write-Host 'Open:       http://localhost:5173/'
Write-Host 'Backend:    http://127.0.0.1:8000/health'
Write-Host 'Agent:      http://127.0.0.1:4317/health'
Write-Host 'To stop: close each service window (or Ctrl+C inside it).'
