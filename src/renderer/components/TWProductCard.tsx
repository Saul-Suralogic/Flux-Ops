import React, { useEffect, useRef } from 'react'
import { motion } from 'framer-motion'

export default function TWProductCard({ product, onAdd, isSelected = false }: { product: any; onAdd?: (p:any)=>void; isSelected?: boolean }){
  const cardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!isSelected || !cardRef.current) return
    try {
      cardRef.current.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
    } catch (e) { /* ignore */ }
  }, [isSelected])

  const handleClick = (e: React.MouseEvent) => {
    if (!onAdd) return
    const target = e.target as HTMLElement
    if (target.tagName === 'BUTTON' || target.closest('button')) return

    onAdd({ id: product.id, nombre: product.nombre, precio: product.precio, image_url: (product as any).image_url })
  }

  return (
    <motion.div
      ref={cardRef}
      onClick={handleClick}
      whileHover={{ y: -6 }}
      animate={isSelected ? { scale: 1.02, boxShadow: '0 0 0 3px rgba(249, 115, 22, 0.45), 0 18px 40px rgba(249, 115, 22, 0.18)' } : { scale: 1, boxShadow: '0 10px 30px rgba(0,0,0,0.08)' }}
      className="product-card tw-card p-4 relative cursor-pointer flex min-h-[124px] items-center justify-center"
      style={isSelected ? { border: '2px solid #f97316', background: 'linear-gradient(180deg, #fff7ed 0%, #ffffff 100%)' } : undefined}
    >
      <div className="product-info w-full text-center">
        <div className="product-name font-semibold text-gray-800 mb-3">{product.nombre}</div>
      </div>

      <div className="product-price-badge absolute left-1/2 transform -translate-x-1/2 bottom-4">
        <div className="tw-price-badge">${product.precio}</div>
      </div>

    </motion.div>
  )
}

