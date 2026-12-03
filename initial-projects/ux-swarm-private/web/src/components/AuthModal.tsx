'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { initializeAccount } from '@/app/actions/onboarding'
import Modal from './Modal'
import BuyTokensModal from './BuyTokensModal'
import { Input } from './Input'
import styles from './AuthModal.module.css'

interface Props {
  onClose: () => void
  initialStep?: 'email' | 'verify' | 'account'
}

export default function AuthModal({ onClose, initialStep = 'email' }: Props) {
  const router = useRouter()
  const [step, setStep] = useState<'email' | 'verify' | 'account'>(initialStep)
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [emailLoading, setEmailLoading] = useState(false)
  const [codeLoading, setCodeLoading] = useState(false)

  async function handleEmailSubmit() {
    setError('')
    setEmailLoading(true)
    const supabase = createClient()
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    })
    setEmailLoading(false)
    if (error) { setError(error.message); return }
    setStep('verify')
  }

  async function handleCodeSubmit() {
    setError('')
    setCodeLoading(true)
    const supabase = createClient()
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
    if (error) { setError(error.message); setCodeLoading(false); return }
    const { data: userRow } = await supabase.from('users').select('is_onboarded').single()
    if (!userRow?.is_onboarded) {
      await initializeAccount() // best-effort; handleFreeTrial retries on skip
    }
    setCodeLoading(false)
    if (!userRow?.is_onboarded) {
      setStep('account')
    } else {
      router.push('/runs')
    }
  }

  async function handleFreeTrial() {
    setLoading(true)
    setError('')
    const result = await initializeAccount()
    if (result.error) { setError(result.error); setLoading(false); return }
    router.push('/runs')
  }

  if (step === 'account') {
    return (
      <BuyTokensModal
        onClose={onClose}
        onSkip={handleFreeTrial}
        skipLoading={loading}
      />
    )
  }

  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

  return (
    <Modal
      title={step === 'email' ? 'Get started' : 'Check your email'}
      onClose={onClose}
      dismissible={false}
      primaryAction={
        step === 'email'
          ? { label: 'Continue', onClick: handleEmailSubmit, loading: emailLoading, disabled: !emailValid || emailLoading }
          : { label: 'Continue', onClick: handleCodeSubmit, loading: codeLoading, disabled: code.length !== 6 || codeLoading }
      }
      dangerAction={
        step === 'email'
          ? { label: 'Cancel', onClick: onClose }
          : { label: 'Back', onClick: () => { setStep('email'); setCode('') } }
      }
    >
      {step === 'email' && (
        <>
          <Input
            label="Your email:"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleEmailSubmit()}
            placeholder="you@email.com"
            autoFocus
          />
          {error && <p className={styles.error}>{error}</p>}
        </>
      )}
      {step === 'verify' && (
        <>
          <p className={styles.hint}>We sent a 6-digit code to {email}.</p>
          <Input
            label="Code:"
            type="text"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            onKeyDown={(e) => e.key === 'Enter' && handleCodeSubmit()}
            placeholder="000000"
            autoFocus
          />
          {error && <p className={styles.error}>{error}</p>}
        </>
      )}
    </Modal>
  )
}
