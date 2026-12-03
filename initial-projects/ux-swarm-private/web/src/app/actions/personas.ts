'use server'

import { createClient } from '@/lib/supabase/server'

export async function togglePersona(id: string, is_active: boolean) {
  const supabase = await createClient()
  await supabase.from('personas').update({ is_active }).eq('id', id)
}

export async function updatePersonaWeight(id: string, weight: number) {
  const supabase = await createClient()
  await supabase.from('personas').update({ weight }).eq('id', id)
}

export async function updatePersonaDescription(id: string, description: string) {
  const supabase = await createClient()
  await supabase.from('personas').update({ description }).eq('id', id)
}

export async function updatePersonaLabel(id: string, label: string) {
  const supabase = await createClient()
  await supabase.from('personas').update({ label }).eq('id', id)
}

export async function addPersona(
  userId: string,
  sortOrder: number,
  fields?: { label?: string; weight?: number; description?: string; accessibility?: string | null }
) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('personas')
    .insert({
      user_id: userId,
      label: fields?.label ?? 'New Persona',
      weight: fields?.weight ?? 0.0,
      description: fields?.description ?? '',
      accessibility: fields?.accessibility ?? null,
      is_active: true,
      sort_order: sortOrder,
    })
    .select()
    .single()
  return data
}

export async function updatePersona(
  id: string,
  fields: { label?: string; weight?: number; description?: string; accessibility?: string | null }
) {
  const supabase = await createClient()
  await supabase.from('personas').update(fields).eq('id', id)
}

export async function deletePersona(id: string) {
  const supabase = await createClient()
  await supabase.from('personas').delete().eq('id', id)
}
