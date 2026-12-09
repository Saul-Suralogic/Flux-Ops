import React from 'react'

type Props = {
  children: React.ReactNode
  variant?: 'pink' | 'pink-600' | 'ghost'
  onClick?: () => void
}

export default function BigButton({ children, variant = 'pink', onClick }: Props) {
  const cls = `big-button ${variant}`
  return (
    <button className={cls} onClick={onClick}>
      {children}
    </button>
  )
}
