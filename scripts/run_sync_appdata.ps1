$db = Join-Path $env:APPDATA 'cafeteria-pos\cafeteria.db'
if (-not (Test-Path $db)) {
  Write-Host "DB not found at: $db"
  exit 2
}
$env:DB_PATH = $db
$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\Users\ADMRAPPI\Documents\SaulCofe\secrets\service-account.json'
$env:FIREBASE_BUSINESS_ID = 'app-cafeteria-81234'
Write-Host "Using DB_PATH=$env:DB_PATH"
Write-Host "Using GOOGLE_APPLICATION_CREDENTIALS=$env:GOOGLE_APPLICATION_CREDENTIALS"
Write-Host "Using FIREBASE_BUSINESS_ID=$env:FIREBASE_BUSINESS_ID"

Write-Host "--- Inspect DB before sync ---"
node .\scripts\inspect_db.js

Write-Host "--- Running sync_once ---"
node .\scripts\sync_once.js

Write-Host "--- Inspect DB after sync ---"
node .\scripts\inspect_db.js

Write-Host "Done"
