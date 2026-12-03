import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { DEFAULT_PERSONAS } from '@/lib/personas'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next') ?? '/runs'

  if (code) {
    const supabase = await createClient()
    await supabase.auth.exchangeCodeForSession(code)

    const { data: userRow } = await supabase.from('users').select('is_onboarded').single()
    if (!userRow?.is_onboarded) {
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        await supabase.from('users').upsert({
          id: user.id, email: user.email ?? '', balance_cents: 750_000, is_onboarded: true,
        })
        const { data: existing } = await supabase.from('personas').select('id').eq('user_id', user.id).limit(1)
        if (!existing?.length) {
          await supabase.from('personas').insert(
            DEFAULT_PERSONAS.map((p, i) => ({
              user_id: user.id, label: p.label, weight: p.weight,
              description: p.description, accessibility: p.accessibility ?? null,
              is_active: true, sort_order: i,
            }))
          )
        }
      }
      return NextResponse.redirect(`${origin}/?onboarding=true`)
    }
  }

  return NextResponse.redirect(`${origin}${next}`)
}
