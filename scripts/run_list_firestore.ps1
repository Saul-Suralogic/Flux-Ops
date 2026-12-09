$env:GOOGLE_APPLICATION_CREDENTIALS = 'C:\Users\ADMRAPPI\Documents\SaulCofe\secrets\service-account.json'
$env:FIREBASE_BUSINESS_ID = 'app-cafeteria-81234'
Write-Host "Using GOOGLE_APPLICATION_CREDENTIALS=$env:GOOGLE_APPLICATION_CREDENTIALS"
Write-Host "Using FIREBASE_BUSINESS_ID=$env:FIREBASE_BUSINESS_ID"
node .\scripts\list_firestore.js
