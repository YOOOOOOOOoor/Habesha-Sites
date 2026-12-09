$ErrorActionPreference = 'Stop'

$processEnvironmentNames = @(
  'HABESHA_RUNTIME_MODE',
  'DATABASE_TARGET_CLASS',
  'QA_DATABASE_URL',
  'DATABASE_URL',
  'PGPASSWORD',
  'PORT',
  'CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY'
)
$previousEnvironment = @{}
foreach ($name in $processEnvironmentNames) {
  $previousEnvironment[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
}

$repositoryRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\..'))
$qaEnvPath = Join-Path $repositoryRoot '.env.qa'
$qaConfigPath = Join-Path $PSScriptRoot '..\src\database\qaDatabaseConfig.json'
if (-not (Test-Path -LiteralPath $qaConfigPath -PathType Leaf)) {
  throw 'QA database configuration is missing. Create the ignored apps/api/src/database/qaDatabaseConfig.json with the local QA host, port, database, and role.'
}
$qaConfig = Get-Content -LiteralPath $qaConfigPath -Raw | ConvertFrom-Json
if ($qaConfig.host -ne '127.0.0.1' -or [int]$qaConfig.port -lt 1 -or [int]$qaConfig.port -gt 65535 -or [string]$qaConfig.database -notmatch '^[A-Za-z0-9_]+$' -or [string]$qaConfig.role -notmatch '^[A-Za-z0-9_]+$') {
  throw 'The approved QA database configuration is invalid.'
}
$qaDatabaseUrl = "postgresql://$([Uri]::EscapeDataString([string]$qaConfig.role))@$($qaConfig.host):$([int]$qaConfig.port)/$([Uri]::EscapeDataString([string]$qaConfig.database))"
$securePassword = $null
$passwordPointer = [IntPtr]::Zero
$passwordText = $null
$activationEncryptionKey = $null
$exitCode = 1

$loadQaEncryptionKey = @'
const fs = require('node:fs');
const dotenv = require('dotenv');
let value;
try {
  value = dotenv.parse(fs.readFileSync(process.argv[1], 'utf8')).CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY;
} catch {
  console.error('QA activation encryption key is unavailable. Create the ignored repository-root .env.qa file and set CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY to canonical base64 for exactly 32 random bytes.');
  process.exit(2);
}
value = value?.trim();
if (!value) {
  console.error('QA activation encryption key is missing. Set CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY in the ignored repository-root .env.qa file to canonical base64 for exactly 32 random bytes.');
  process.exit(2);
}
const decoded = Buffer.from(value, 'base64');
if (decoded.length !== 32 || decoded.toString('base64') !== value) {
  console.error('QA activation encryption key is invalid. Set CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY in .env.qa to canonical base64 that decodes to exactly 32 bytes.');
  process.exit(2);
}
process.stdout.write(value);
'@

Push-Location $repositoryRoot
try {
  $activationEncryptionKey = & node -e $loadQaEncryptionKey $qaEnvPath
  if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($activationEncryptionKey)) {
    throw 'QA API startup stopped because CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY is missing or invalid in .env.qa.'
  }
}
finally {
  Pop-Location
}

try {
  $env:CUSTOMER_ACTIVATION_TOKEN_ENCRYPTION_KEY = $activationEncryptionKey
  $activationEncryptionKey = $null
  $securePassword = Read-Host 'QA PostgreSQL password' -AsSecureString
  if ($securePassword.Length -eq 0) { throw 'QA PostgreSQL password is required.' }
  $passwordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($securePassword)
  $passwordText = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($passwordPointer)

  $env:HABESHA_RUNTIME_MODE = 'qa'
  $env:DATABASE_TARGET_CLASS = 'test'
  $env:QA_DATABASE_URL = $qaDatabaseUrl
  Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue
  $env:PGPASSWORD = $passwordText
  $env:PORT = '3001'

  Push-Location $repositoryRoot
  try { npm.cmd run dev:api; $exitCode = $LASTEXITCODE }
  finally { Pop-Location }
}
finally {
  foreach ($name in $processEnvironmentNames) {
    [Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
  }
  if ($passwordPointer -ne [IntPtr]::Zero) {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($passwordPointer)
  }
  $passwordText = $null
  $activationEncryptionKey = $null
  if ($securePassword) {
    $securePassword.Dispose()
  }
}

exit $exitCode
