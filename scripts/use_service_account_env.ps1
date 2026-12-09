#!/usr/bin/env pwsh
<#
Helper to set GOOGLE_APPLICATION_CREDENTIALS to `secrets/service-account.json` for the current PowerShell session.
Usage:
  .\scripts\use_service_account_env.ps1    # sets env var in current session
  After running, you can run node scripts that use the Admin SDK.

Do NOT commit `secrets/service-account.json` into source control.
#>

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$servicePath = Join-Path $scriptDir '..\secrets\service-account.json'

if (-not (Test-Path $servicePath)) {
  Write-Host "service-account.json not found at: $servicePath" -ForegroundColor Yellow
  Write-Host "Pega tu JSON de la cuenta de servicio en ese archivo y vuelve a correr este script." -ForegroundColor Yellow
  exit 1
}

$full = (Resolve-Path $servicePath).Path
$env:GOOGLE_APPLICATION_CREDENTIALS = $full
Write-Host "GOOGLE_APPLICATION_CREDENTIALS set to: $full" -ForegroundColor Green
Write-Host "To persist for future sessions run:`n  setx GOOGLE_APPLICATION_CREDENTIALS `"$full`"" -ForegroundColor Gray
