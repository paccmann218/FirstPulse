# Build the web app and deploy a FirstSignal stage to the Naomi account.
#   .\scripts\deploy.ps1 -Stage before        (FirstSignal-Before)
#   .\scripts\deploy.ps1 -Stage after         (FirstSignal-After)
#   add -Hotswap for fast Lambda-only iterations
param(
    [Parameter(Mandatory = $true)][ValidateSet('before', 'after')][string]$Stage,
    [switch]$Hotswap,
    [string]$Root = (Split-Path -Parent $PSScriptRoot)
)
$ErrorActionPreference = 'Continue'

& (Join-Path $PSScriptRoot 'assert-naomi.ps1')
if ($LASTEXITCODE -ne 0) { exit 1 }

Push-Location (Join-Path $Root 'web')
npm run build
if ($LASTEXITCODE -ne 0) { Pop-Location; Write-Error 'web build failed'; exit 1 }
Remove-Item -ErrorAction SilentlyContinue dist\config.dev.json
Pop-Location

Push-Location (Join-Path $Root 'infra')
$stageName = (Get-Culture).TextInfo.ToTitleCase($Stage)
$extra = @()
if ($Hotswap) { $extra += '--hotswap-fallback' }
npx cdk deploy "FirstSignal-$stageName" -c stage=$Stage --profile homesafe --require-approval never `
    --outputs-file (Join-Path $Root "evidence\$Stage\stack-outputs.json") @extra
$code = $LASTEXITCODE
Pop-Location
exit $code
