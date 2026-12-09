import { initializeApp, getApps, type FirebaseApp } from 'firebase/app'
import { getFirestore, type Firestore } from 'firebase/firestore'

type FirebaseClientConfig = {
  apiKey: string
  authDomain?: string
  projectId: string
  storageBucket?: string
  messagingSenderId?: string
  appId: string
}

let cachedApp: FirebaseApp | null = null
let cachedDb: Firestore | null = null

function readConfig(): FirebaseClientConfig | null {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID
  const appId = import.meta.env.VITE_FIREBASE_APP_ID

  if (!apiKey || !projectId || !appId) return null

  return {
    apiKey,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId
  }
}

export function isFirebaseWebEnabled() {
  return String(import.meta.env.VITE_FIREBASE_USE_WEBSDK || '').toLowerCase() === 'true' || String(import.meta.env.VITE_FIREBASE_USE_WEBSDK || '') === '1'
}

export function getBusinessId() {
  return import.meta.env.VITE_FIREBASE_BUSINESS_ID || 'default-business'
}

export function getFirestoreClient() {
  if (cachedDb) return cachedDb

  const config = readConfig()
  if (!config) return null

  cachedApp = getApps()[0] || initializeApp(config)
  cachedDb = getFirestore(cachedApp)
  return cachedDb
}
