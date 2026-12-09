const fs = require('fs')
const path = require('path')
const admin = require('firebase-admin')

const csvArg = process.argv[2]
const csvFile = csvArg ? path.resolve(process.cwd(), csvArg) : path.join(process.cwd(), 'staff.csv')
const businessId = process.env.FIREBASE_BUSINESS_ID || 'default-business'

if (!fs.existsSync(csvFile)) {
  console.error('CSV no encontrado:', csvFile)
  process.exit(1)
}

if (!process.env.GOOGLE_APPLICATION_CREDENTIALS && !process.env.FIREBASE_SERVICE_ACCOUNT) {
  console.error('Falta credencial de Firebase. Configura GOOGLE_APPLICATION_CREDENTIALS o FIREBASE_SERVICE_ACCOUNT.')
  process.exit(1)
}

if (!admin.apps.length) {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) })
  } else {
    admin.initializeApp()
  }
}

const firestore = admin.firestore()
const text = fs.readFileSync(csvFile, 'utf8')
const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0)

if (lines.length <= 1) {
  console.error('CSV vacío o sin filas')
  process.exit(1)
}

const splitCsv = (line) => line.split(/,(?=(?:[^\"]*\"[^\"]*\")*[^\"]*$)/)
const unquote = (value) => value === undefined ? '' : (value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1).replace(/""/g, '"') : value)
const header = splitCsv(lines[0]).map(col => unquote(col).trim())
const rows = lines.slice(1).map(line => {
  const parts = splitCsv(line)
  const row = {}
  for (let index = 0; index < header.length; index++) row[header[index]] = unquote((parts[index] || '').trim())
  return row
})

async function main() {
  for (const row of rows) {
    const id = String(row.id || '').trim()
    if (!id) continue

    const payload = {}
    for (const key of header) {
      if (key === 'id') {
        payload.id = Number(row[key])
      } else {
        payload[key] = row[key] ?? ''
      }
    }

    await firestore.doc(`businesses/${businessId}/staff/${id}`).set(payload, { merge: true })
  }

  const snap = await firestore.collection('businesses').doc(businessId).collection('staff').orderBy('id').get()
  const out = snap.docs.map(doc => doc.data()).map(row => ({
    id: row.id,
    nombre: row.nombre,
    role: row.role,
    created_at: row.created_at || null,
    password: row.password || null,
  }))

  console.log(JSON.stringify({ uploaded: rows.length, staff: out }, null, 2))
}

main().catch((error) => {
  console.error('Error subiendo staff.csv a Firestore:', error && error.message)
  process.exit(1)
})
