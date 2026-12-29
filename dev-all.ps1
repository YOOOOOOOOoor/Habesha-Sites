# Starts the Ethio Sites dev servers, each in its own PowerShell window:
#   Web 5173         Vite frontend      http://localhost:5173
#   API 3001         Express API        http://127.0.0.1:3001
#   Prototypes 5190  static prototypes  http://127.0.0.1:5190
# A server whose port is already in use is left alone and not started again.
# Stop them with dev-stop.ps1 (npm run dev:stop), or Ctrl-C in each window.

$ErrorActionPreference = 'Stop'

$repo = $PSScriptRoot
$prototypes = Join-Path (Split-Path $repo -Parent) 'Ethio-Sites-prototypes'

# Node reads the user's identity (os.userInfo / os.homedir). When these are
# missing it can fail with "uv_os_get_passwd returned ENOMEM", so set them
# from the current user. Started windows inherit them.
$userName = [Environment]::UserName
$userProfile = [Environment]::GetFolderPath('UserProfile')
$env:USERNAME = $userName
$env:USERPROFILE = $userProfile
$env:HOMEDRIVE = Split-Path $userProfile -Qualifier
$env:HOMEPATH = Split-Path $userProfile -NoQualifier

function Test-PortListening([int] $Port) {
    $listener = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue
    return [bool] $listener
}

$servers = @(
    @{ Title = 'API 3001';        Port = 3001; Dir = $repo;       Command = 'npm run dev --workspace=@habesha/api --ignore-scripts'; Url = 'http://127.0.0.1:3001' },
    @{ Title = 'Web 5173';        Port = 5173; Dir = $repo;       Command = 'npm run dev --workspace=@habesha/web --ignore-scripts'; Url = 'http://localhost:5173/' },
    @{ Title = 'Prototypes 5190'; Port = 5190; Dir = $prototypes; Command = 'node serve.mjs 5190';                                   Url = 'http://127.0.0.1:5190/' }
)

$toStart = @($servers | Where-Object { -not (Test-PortListening $_.Port) })
foreach ($server in $servers) {
    if ($toStart -notcontains $server) {
        Write-Host "$($server.Title): port $($server.Port) is already in use, leaving it running."
    }
}

if (-not (Test-Path (Join-Path $prototypes 'serve.mjs'))) {
    Write-Host "Prototypes folder not found at $prototypes; skipping the prototypes server." -ForegroundColor Yellow
    $toStart = @($toStart | Where-Object { $_.Port -ne 5190 })
}

# The API and the frontend both import the compiled packages/contracts output.
# Build it once here; the servers then start with --ignore-scripts so their own
# predev hooks don't run the same build twice at the same moment.
$needsContracts = @($toStart | Where-Object { $_.Port -in 3001, 5173 })
if ($needsContracts.Count -gt 0) {
    Write-Host 'Building packages/contracts...'
    Push-Location $repo
    try {
        npm run build:contracts
        if ($LASTEXITCODE -ne 0) { throw "packages/contracts build failed (exit code $LASTEXITCODE)." }
    } finally {
        Pop-Location
    }
}

foreach ($server in $toStart) {
    $dir = $server.Dir.Replace("'", "''")
    $command = "`$Host.UI.RawUI.WindowTitle = '$($server.Title)'; Set-Location -LiteralPath '$dir'; $($server.Command)"
    Start-Process powershell -WorkingDirectory $server.Dir -ArgumentList '-NoExit', '-Command', $command | Out-Null
    Write-Host "$($server.Title): started in a new window."
}

if ($toStart.Count -gt 0) {
    # Give the servers time to bind: Vite and the prototypes are quick, the API
    # takes a few seconds longer.
    $deadline = (Get-Date).AddSeconds(30)
    Start-Sleep -Seconds 5
    while ((Get-Date) -lt $deadline -and @($servers | Where-Object { -not (Test-PortListening $_.Port) }).Count -gt 0) {
        Start-Sleep -Seconds 1
    }
}

Write-Host ''
$failed = 0
foreach ($server in $servers) {
    if (Test-PortListening $server.Port) {
        Write-Host ("OK      {0,-16} {1}" -f $server.Title, $server.Url) -ForegroundColor Green
    } else {
        Write-Host ("FAILED  {0,-16} nothing is listening on port {1}; see its window." -f $server.Title, $server.Port) -ForegroundColor Red
        $failed++
    }
}

if ($failed -gt 0) { exit 1 }
