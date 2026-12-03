'use client'

import { useRouter } from 'next/navigation'
import Modal from './Modal'

export default function PaymentSuccessModal() {
  const router = useRouter()
  function dismiss() { router.replace('/account') }
  return (
    <Modal
      title="Payment successful"
      onClose={dismiss}
      primaryAction={{ label: 'Continue', onClick: dismiss }}
    >
      <p>Tokens added to your balance.</p>
    </Modal>
  )
}
