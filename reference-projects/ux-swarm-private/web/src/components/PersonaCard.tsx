'use client'

import type { Tables } from '@/types/database'
import styles from './PersonaCard.module.css'

type PersonaRow = Tables<'personas'>

interface Props {
  persona: PersonaRow
  totalWeight: number
  onEdit: () => void
}

export default function PersonaCard({ persona, totalWeight, onEdit }: Props) {
  const weightPct = totalWeight > 0
    ? `${Math.round((persona.weight / totalWeight) * 100)}%`
    : '—'

  return (
    <button className={styles.card} onClick={onEdit}>
      <div className={styles.topRow}>
        <span className={styles.label}>{persona.label}</span>
        {persona.accessibility && (
          <span className={styles.accessBadge}>a11y</span>
        )}
        <span className={styles.weight}>{weightPct}</span>
      </div>
      {persona.description && (
        <p className={styles.description}>{persona.description}</p>
      )}
    </button>
  )
}
