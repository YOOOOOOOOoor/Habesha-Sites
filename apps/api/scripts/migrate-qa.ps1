param(
  [Parameter(Mandatory = $true)]
  [ValidateSet('Status', 'Apply')]
  [string]$Operation
)

$ErrorActionPreference = 'Stop'
$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$qaConfigPath = Join-Path $PSScriptRoot '..\src\database\qaDatabaseConfig.json'
if (-not (Test-Path -LiteralPath $qaConfigPath -PathType Leaf)) {
  throw 'QA database configuration is missing. Create the ignored apps/api/src/database/qaDatabaseConfig.json with the local QA host, port, database, and role.'
}
$qaConfig = Get-Content -LiteralPath $qaConfigPath -Raw | ConvertFrom-Json
if ($qaConfig.host -ne '127.0.0.1' -or [int]$qaConfig.port -lt 1 -or [int]$qaConfig.port -gt 65535 -or [string]$qaConfig.database -notmatch '^[A-Za-z0-9_]+$' -or [string]$qaConfig.role -notmatch '^[A-Za-z0-9_]+$') {
  throw 'The approved QA database configuration is invalid.'
}

$databaseUrl = "postgresql://$([Uri]::EscapeDataString([string]$qaConfig.role))@$($qaConfig.host):$([int]$qaConfig.port)/$([Uri]::EscapeDataString([string]$qaConfig.database))"
$confirmedTarget = "$($qaConfig.host):$([int]$qaConfig.port)/$($qaConfig.database)"
$processEnvironmentNames = @('HABESHA_RUNTIME_MODE', 'DATABASE_TARGET_CLASS', 'QA_DATABASE_URL', 'DATABASE_URL', 'PGPASSWORD')
$previousEnvironment = @{}
foreach ($name in $processEnvironmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

$securePassword = $null
$passwordPointer = [IntPtr]::Zero
$passwordText = $null
$exitCode = 1

try {
  $securePassword = Read-Host 'QA PostgreSQL password' -AsSecureString
  if ($securePassword.Length -eq 0) { throw 'QA PostgreSQL password is required.' }
  $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  $passwordText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)

  $env:HABESHA_RUNTIME_MODE = 'qa'
  $env:DATABASE_TARGET_CLASS = 'test'
  $env:QA_DATABASE_URL = $databaseUrl
  $env:PGPASSWORD = $passwordText
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue

  $migrationOperation = if ($Operation -eq 'Status') { 'status' } else { 'up' }
  $npmArguments = @('run', 'db:migrate:qa:internal', '--', $migrationOperation, '--confirm-target', $confirmedTarget)
  Push-Location $repositoryRoot
  try {
    & npm.cmd @npmArguments
    $exitCode = $LASTEXITCODE
  }
  finally {
    Pop-Location
  }
}
catch {
  Write-Error $_.Exception.Message
  $exitCode = 1
}
finally {
  foreach ($name in $processEnvironmentNames) {
    [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
  }
  if ($passwordPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  }
  $passwordText = $null
  if ($securePassword) {
    $securePassword.Dispose()
  }
}

exit $exitCode
