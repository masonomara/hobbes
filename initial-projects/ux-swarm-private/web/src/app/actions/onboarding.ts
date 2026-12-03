'use server'

import { createClient } from '@/lib/supabase/server'
import { DEFAULT_PERSONAS } from '@/lib/personas'

export async function initializeAccount(): Promise<{ error?: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Not authenticated' }
  const { error } = await supabase
    .from('users')
    // 750_000 tokens (= $10 equivalent) — covers 3 free runs at any setting.
    // free_runs_used >= 3 is the actual gate; balance just must not block first.
    .upsert({ id: user.id, email: user.email ?? '', balance_cents: 750_000, is_onboarded: true })
  if (error) return { error: error.message }

  const { data: existing } = await supabase
    .from('personas')
    .select('id')
    .eq('user_id', user.id)
    .limit(1)

  if (!existing || existing.length === 0) {
    await supabase.from('personas').insert(
      DEFAULT_PERSONAS.map((p, i) => ({
        user_id: user.id,
        label: p.label,
        weight: p.weight,
        description: p.description,
        accessibility: p.accessibility ?? null,
        is_active: true,
        sort_order: i,
      })),
    )
  }

  return {}
}
