import { collection, getDocs } from 'firebase/firestore'
import { getBusinessId, getFirestoreClient, isFirebaseWebEnabled } from './firebaseClient'

function normalizeDateValue(value: any) {
  if (!value) return ''
  try {
    if (typeof value === 'object' && typeof value.toDate === 'function') {
      return value.toDate().toISOString()
    }
  } catch (e) {}
  return String(value)
}

async function getFirestoreProducts() {
  const db = getFirestoreClient()
  if (!db) return null

  const snap = await getDocs(collection(db, 'businesses', getBusinessId(), 'products'))
  return snap.docs.map((doc) => {
    const data = doc.data() as any
    const fallbackId = Number(doc.id)
    const explicitId = Number(data.id)
    return {
      id: Number.isNaN(explicitId) ? (Number.isNaN(fallbackId) ? doc.id : fallbackId) : explicitId,
      nombre: data.nombre || data.product_nombre || data.name || '',
      precio: typeof data.precio !== 'undefined' ? Number(data.precio) : Number(data.price || 0),
      image_url: data.image_url || data.imageUrl || '',
      category: data.category || data.categoria || '',
      descripcion: data.descripcion || data.description || ''
    }
  })
}

export async function getProducts() {
  if (isFirebaseWebEnabled()) {
    try {
      const remote = await getFirestoreProducts()
      if (remote) return remote
    } catch (e) {
      console.error('getProducts Firestore error', e)
    }
  }

  try {
    if ((window as any).api && typeof (window as any).api.getProducts === 'function') {
      return await (window as any).api.getProducts()
    }
  } catch (e) {
  }

  const res = await fetch('/__mock_products.json')
  if (!res.ok) return []
  return await res.json()
}

export async function getAllSales() {
  if (isFirebaseWebEnabled()) {
    try {
      const db = getFirestoreClient()
      if (db) {
        const [salesSnap, products] = await Promise.all([
          getDocs(collection(db, 'businesses', getBusinessId(), 'sales')),
          getFirestoreProducts()
        ])

        const productsById = new Map<string, any>()
        for (const product of products || []) {
          productsById.set(String(product.id), product)
        }

        return salesSnap.docs.map((doc) => {
          const data = doc.data() as any
          const productId = data.product_id ?? data.productId ?? data.id_product ?? null
          const linkedProduct = productId != null ? productsById.get(String(productId)) : null
          return {
            id: Number.isNaN(Number(doc.id)) ? doc.id : Number(doc.id),
            product_id: productId,
            product: data.product_nombre || data.product || data.productName || linkedProduct?.nombre || ('#' + String(productId ?? doc.id)),
            product_nombre: data.product_nombre || data.product || data.productName || linkedProduct?.nombre || '',
            staff_id: data.staff_id ?? data.staffId ?? null,
            staff: data.staff_nombre || data.staff || data.staffName || '',
            staff_nombre: data.staff_nombre || data.staff || data.staffName || '',
            cantidad: Number(data.cantidad || data.qty || data.quantity || 1),
            total: Number(data.total || 0),
            is_delivery: data.is_delivery ? 1 : 0,
            created_at: normalizeDateValue(data.created_at || data.createdAt || data.date),
            synced: 1
          }
        }).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')))
      }
    } catch (e) {
      console.error('getAllSales Firestore error', e)
    }
  }

  try {
    if ((window as any).api && typeof (window as any).api.getAllSales === 'function') {
      return await (window as any).api.getAllSales()
    }
  } catch (e) {
  }

  return []
}

export async function getInventory() {
  try {
    if ((window as any).api && typeof (window as any).api.getInventory === 'function') {
      return await (window as any).api.getInventory()
    }
  } catch (e) {}
  return []
}
