#!/usr/bin/env node
const admin = require('firebase-admin')

async function init() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) })
  } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    admin.initializeApp()
  } else {
    console.error('No credentials found: set FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS')
    process.exit(2)
  }
}

async function listCounts() {
  const businessId = process.env.FIREBASE_BUSINESS_ID
  if (!businessId) { console.error('Set FIREBASE_BUSINESS_ID'); process.exit(2) }
  await init()
  const db = admin.firestore()
  const collections = ['products','staff','recipes','ingredients','lots','stock_movements','sales']
  for (const col of collections) {
    try {
      const snap = await db.collection(`businesses/${businessId}/${col}`).get()
      console.log(`${col}: docs=${snap.size}`)
    } catch (e) {
      console.error(`${col}: error`, e && e.message)
    }
  }
  process.exit(0)
}

listCounts().catch(e => { console.error('list error', e && e.message); process.exit(1) })
