import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import Sidebar from '@/components/Sidebar'
import { BackButtonProvider } from '@/lib/back-button'
import styles from './layout.module.css'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/')

  const [{ data: jobs }, { data: userData }] = await Promise.all([
    supabase
      .from('jobs')
      .select('id, status, task, mode, target, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('users')
      .select('balance_cents, free_runs_used, has_purchased')
      .single(),
  ])

  return (
    <div className={styles.shell}>
      <BackButtonProvider>
        <Sidebar jobs={jobs ?? []} userData={userData} />
        <main className={styles.content}>{children}</main>
      </BackButtonProvider>
    </div>
  )
}
