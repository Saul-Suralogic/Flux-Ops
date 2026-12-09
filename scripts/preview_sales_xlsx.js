const path = require('path')
const fs = require('fs')
try {
  const xlsx = require('xlsx')
  const argv = process.argv.slice(2)
  const input = argv[0] ? path.resolve(argv[0]) : path.resolve(__dirname, '..', 'Firebase', 'sales.xlsx')
  if (!fs.existsSync(input)) { console.error('File not found:', input); process.exit(2) }
  const wb = xlsx.readFile(input)
  const sheetName = wb.SheetNames[0]
  const sheet = wb.Sheets[sheetName]
  const json = xlsx.utils.sheet_to_json(sheet, { defval: '' })
  const preview = json.slice(0, 20)
  console.log('Preview of', input)
  console.log('Columns:', Object.keys(preview[0] || {}))
  console.log('--- First rows ---')
  console.log(JSON.stringify(preview, null, 2))
} catch (e) {
  console.error('Error: ensure package "xlsx" is installed in the project (npm install xlsx)')
  console.error(e && e.message)
  process.exit(1)
}
