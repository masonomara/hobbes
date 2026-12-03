'use client'

import Image from 'next/image'
import { useState, useEffect } from 'react'
import type { Tables } from '@/types/database'
import type { AgentResult } from '@/types/swarm'
import styles from './AgentPanel.module.css'
import { normalizeAction } from '@/lib/normalizeAction'
import { useBackButton } from '@/lib/back-button'

type JobRow = Tables<'jobs'>

interface Props {
  agent: AgentResult
  job: JobRow
  label?: string
  onClose?: () => void
}

export default function AgentPanel({ agent, label, onClose }: Props) {
  const [selectedStep, setSelectedStep] = useState<number | null>(() =>
    (agent.actions_taken ?? []).filter(a => !a.startsWith('→ navigated to:')).length > 0 ? 0 : null
  )
  const { setOnBack } = useBackButton()

  useEffect(() => {
    if (!onClose) return
    setOnBack(onClose)
    return () => setOnBack(null)
  }, [onClose, setOnBack])

  const actionSteps = (agent.actions_taken ?? [])
    .filter(a => !a.startsWith('→ navigated to:'))
    .map((label, stepIndex) => ({ label, stepIndex }))

  const preview = selectedStep !== null ? {
    screenshot: (agent.step_screenshots ?? [])[selectedStep] ?? null,
    frictions:  (agent.step_frictions  ?? [])[selectedStep] ?? [],
    action:     actionSteps[selectedStep],
  } : null

  const badgeClass = `${styles.badge} ${styles[agent.status]}`

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <span className={styles.persona}>{label ?? agent.user_type}</span>
        <span className={badgeClass}>
          {agent.status === 'completed' ? 'Complete' : agent.status}
        </span>
      </div>

      {agent.comment && (
        <div className={styles.section}>
          <p className={styles.synopsis}>&quot;{agent.comment}&quot;</p>
        </div>
      )}

      {actionSteps.length > 0 && (
        <div className={styles.section}>
          <p className={styles.sectionLabel}>Actions:&nbsp;<span style={{color: "var(--muted)"}}>(click for more details)</span></p>
          <ol
            className={styles.actionList}
            style={{ '--action-num-width': `${String(actionSteps.length).length + 1}ch` } as React.CSSProperties}
          >
            {actionSteps.map(({ label: action, stepIndex: si }, i) => {
              const stepFriction = agent.step_frictions?.[si] ?? []
              return (
                <li key={i} className={styles.actionItem}>
                  <button
                    className={`${styles.actionBtn} ${selectedStep === si ? styles.selected : ''}`}
                    onClick={() => setSelectedStep(si)}
                  >
                    <span className={`${styles.indicator} ${selectedStep === si ? styles.indicatorActive : ''}`}>›</span>
                    <span className={styles.actionNum}>{i + 1}.</span>
                    <div className={styles.actionLabel}><span style={{flex: 1}}>{normalizeAction(action)}</span><span style={{color: "var(--muted)"}}>{stepFriction.length > 1 ? ` (${stepFriction.length} pain points)` : stepFriction.length > 1 ? ` (${stepFriction.length} pain point)` : ''}</span></div>
                  </button>
                 
                </li>
              )
            })}
          </ol>
        </div>
      )}

      {preview && (
        <div className={styles.stepPreview}>
          {preview.action && (
            <p className={styles.sectionLabel}>Step {(selectedStep ?? 0) + 1}. {normalizeAction(preview.action.label)}</p>
          )}
          {preview.screenshot && (
            <Image
              src={preview.screenshot}
              alt={`Step ${selectedStep! + 1}`}
              width={800}
              height={500}
              sizes="(max-width: 600px) 100vw, 800px"
              className={styles.stepPreviewImg}
              style={{ width: '100%', height: 'auto' }}
            />
          )}
          {preview.frictions.length > 0 && (
            <>
            <p>Pain points:</p>
            <ul className={styles.stepPreviewFrictions}>
              {preview.frictions.map((f, fi) => (
                <li key={fi} className={styles.stepPreviewFrictionItem}>{f}</li>
              ))}
            </ul>
            </>
          )}
          <div className={styles.stepNav}>
            <button
              className={styles.stepNavBtn}
              onClick={() => setSelectedStep(s => Math.max(0, (s ?? 0) - 1))}
              disabled={selectedStep === 0}
            >
              &lt; Prev
            </button>
            <button
              className={styles.stepNavBtn}
              onClick={() => setSelectedStep(s => Math.min(actionSteps.length - 1, (s ?? 0) + 1))}
              disabled={selectedStep === actionSteps.length - 1}
            >
              Next &gt;
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
