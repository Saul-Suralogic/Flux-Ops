import path from 'path'

const fs = require('fs')
export const IMAGES_DIR_NAME = 'product_images'

export function ensureImagesDir(userDataPath: string) {
  const dir = path.join(userDataPath, IMAGES_DIR_NAME)
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function getImagePathForProduct(userDataPath: string, productId: number | string) {
  const dir = path.join(userDataPath, IMAGES_DIR_NAME, String(productId))
  if (!fs.existsSync(dir)) return null
  const files = fs.readdirSync(dir).filter((f: string) => !f.startsWith('.'))
  if (!files || files.length === 0) return null
  // return first file found — consumers can choose naming convention later
  return path.join(dir, files[0])
}
