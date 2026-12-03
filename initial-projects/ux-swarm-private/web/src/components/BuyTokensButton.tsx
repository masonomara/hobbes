'use client'

import { useState } from 'react'
import BuyTokensModal from './BuyTokensModal'

interface Props {
  className?: string
}

export default function BuyTokensButton({ className }: Props) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <button className={className} onClick={() => setOpen(true)}>
        + Buy tokens
      </button>
      {open && <BuyTokensModal onClose={() => setOpen(false)} />}
    </>
  )
}
