import { createClient } from '@/lib/supabase/server'
import { signOut } from '@/app/actions/auth'
import { TokenBalance } from '@/components/TokenBalance'
import BuyTokensButton from '@/components/BuyTokensButton'
import PaymentSuccessModal from '@/components/PaymentSuccessModal'
import styles from './page.module.css'

type Props = { searchParams: Promise<{ topup?: string }> }

export default async function AccountPage({ searchParams }: Props) {
  const { topup } = await searchParams
  const supabase = await createClient()
  const { data: userData } = await supabase
    .from('users')
    .select('balance_cents, free_runs_used, has_purchased, email')
    .single()

  return (
    <div className={styles.page}>
      <div className={styles.container}>
        {topup === 'success' && <PaymentSuccessModal />}
        <div className={styles.header}>
          <p className={styles.title}>Account</p>
          <BuyTokensButton className={styles.addBtn} />
        </div>
        <div className={styles.headerDescription}>
          <p className={styles.subtitle}>
            Manage your email, token balance, and account settings.
          </p>
        </div>

        <hr className={styles.divider} />

        <div className={styles.section}>
          <p className={styles.sectionLabel}>Email</p>
          <p className={styles.field}>{userData?.email}</p>
        </div>

        <hr className={styles.divider} />

        <div className={styles.section}>
          <p className={styles.sectionLabel}>Balance</p>
          {userData?.has_purchased ? (
            <TokenBalance tokens={userData.balance_cents ?? 0} />
          ) : (
            <p className={styles.field}>
              {3 - (userData?.free_runs_used ?? 0)} {userData?.free_runs_used === 2 ? 'free run left' : 'free runs left'}
            </p>
          )}
        </div>

        <hr className={styles.divider} />

        <div className={styles.section}>
          <p className={styles.sectionLabel}>Account management</p>
          <form action={signOut}>
            <button type="submit" className={styles.signOut}>
              Sign out
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
