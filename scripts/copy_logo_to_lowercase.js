const fs = require('fs')
const path = require('path')

const root = path.join(__dirname, '..')
const brandDir = path.join(root, 'public', 'brand')
const src = path.join(brandDir, 'Logo.2.png')
const dst = path.join(brandDir, 'logo.png')

try {
  if (!fs.existsSync(brandDir)) {
    console.error('brand directory not found:', brandDir)
    process.exit(2)
  }
  if (!fs.existsSync(src)) {
    console.error('source logo not found:', src)
    process.exit(1)
  }
  if (fs.existsSync(dst)) {
    console.log('destination already exists:', dst)
    process.exit(0)
  }
  fs.copyFileSync(src, dst)
  console.log('copied', src, '->', dst)
  process.exit(0)
} catch (e) {
  console.error('copy error', e && e.stack ? e.stack : e)
  process.exit(3)
}
