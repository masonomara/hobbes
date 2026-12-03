import { createClient } from '@/lib/supabase/server'
import { DEFAULT_PERSONAS } from '@/lib/personas'
import PersonasEditor from '@/components/PersonasEditor'
import styles from './page.module.css'

export default async function PersonasPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  let { data: personas } = await supabase
    .from('personas')
    .select('*')
    .order('sort_order')

  if (!personas || personas.length === 0) {
    await supabase.from('personas').insert(
      DEFAULT_PERSONAS.map((p, i) => ({
        user_id: user!.id,
        label: p.label,
        weight: p.weight,
        description: p.description,
        accessibility: p.accessibility ?? null,
        is_active: true,
        sort_order: i,
      })),
    )
    const { data } = await supabase.from('personas').select('*').order('sort_order')
    personas = data
  }

  return (
    <div className={styles.page}>
      <PersonasEditor initialPersonas={personas ?? []} userId={user!.id} />
    </div>
  )
}
