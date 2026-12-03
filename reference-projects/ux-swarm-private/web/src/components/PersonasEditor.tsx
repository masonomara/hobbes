'use client'

import { useState } from 'react'
import type { Tables } from '@/types/database'
import PersonaCard from './PersonaCard'
import PersonaEditModal from './PersonaEditModal'
import styles from './PersonasEditor.module.css'

type PersonaRow = Tables<'personas'>

interface Props {
  initialPersonas: PersonaRow[]
  userId: string
}

export default function PersonasEditor({ initialPersonas, userId }: Props) {
  const [personas, setPersonas] = useState(initialPersonas)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [isAdding, setIsAdding] = useState(false)

  const totalWeight = personas.reduce((sum, p) => sum + p.weight, 0)
  const editingPersona = personas.find((p) => p.id === editingId) ?? null

  function handleSaved(updated: PersonaRow) {
    setPersonas((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
    setEditingId(null)
  }

  function handleCreated(created: PersonaRow) {
    setPersonas((prev) => [...prev, created])
    setIsAdding(false)
  }

  function handleDeleted(id: string) {
    setPersonas((prev) => prev.filter((p) => p.id !== id))
    setEditingId(null)
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <p className={styles.title}>Personas</p>
        <button className={styles.addBtn} onClick={() => setIsAdding(true)}>
          + Add persona
        </button>
      </div>
      <div className={styles.headerDescription}>
        <p className={styles.subtitle}>
          Create and manage personas to represent different user types in your project. Assign weights to indicate their importance or frequency.
        </p>
      </div>
      {personas.map((persona) => (
        <PersonaCard
          key={persona.id}
          persona={persona}
          totalWeight={totalWeight}
          onEdit={() => setEditingId(persona.id)}
        />
      ))}
      {isAdding && (
        <PersonaEditModal
          persona={null}
          userId={userId}
          sortOrder={personas.length}
          onClose={() => setIsAdding(false)}
          onSaved={handleCreated}
        />
      )}
      {editingPersona && (
        <PersonaEditModal
          persona={editingPersona}
          onClose={() => setEditingId(null)}
          onSaved={handleSaved}
          onDeleted={() => handleDeleted(editingPersona.id)}
        />
      )}
    </div>
  )
}
