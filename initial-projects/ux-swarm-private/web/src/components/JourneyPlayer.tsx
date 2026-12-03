'use client'

import Image from 'next/image'
import { useState, useEffect } from 'react'
import type { Tables } from '@/types/database'
import type { AgentResult } from '@/types/swarm'
import styles from './JourneyPlayer.module.css'
import { normalizeAction } from '@/lib/normalizeAction'
import { useBackButton } from '@/lib/back-button'

type JobRow = Tables<'jobs'>

interface AgentStep {
  screenshotUrl: string | null
  action: string
  navigatedTo: string | null
  friction: string[]
  thinking: string | null
}

function buildSteps(agent: AgentResult): AgentStep[] {
  const screenshots = agent.step_screenshots ?? []
  const frictions = agent.step_frictions ?? []
  const thinkings = agent.step_thinking ?? []
  const actions = agent.actions_taken ?? []

  // screenshots[i] and frictions[i] = state before the i-th real action
  // actions_taken interleaves real actions and "→ navigated to:" entries
  const steps: AgentStep[] = []
  let screenshotIdx = 0
  let i = 0

  while (screenshotIdx < screenshots.length && i < actions.length) {
    const entry = actions[i]
    if (entry.startsWith('→ navigated to:')) {
      if (steps.length > 0) {
        steps[steps.length - 1].navigatedTo = entry.replace('→ navigated to:', '').trim()
      }
      i++
    } else {
      steps.push({
        screenshotUrl: screenshots[screenshotIdx] ?? null,
        action: entry,
        navigatedTo: null,
        friction: frictions[screenshotIdx] ?? [],
        thinking: thinkings[screenshotIdx] ?? null,
      })
      screenshotIdx++
      i++
    }
  }

  // If more actions remain (no corresponding screenshots), append them
  while (i < actions.length) {
    const entry = actions[i]
    if (entry.startsWith('→ navigated to:')) {
      if (steps.length > 0) steps[steps.length - 1].navigatedTo = entry.replace('→ navigated to:', '').trim()
    } else {
      steps.push({ screenshotUrl: null, action: entry, navigatedTo: null, friction: [], thinking: null })
    }
    i++
  }

  return steps
}

const PANEL_WIDTH = 380
const VIEWPORT_HEIGHT = 900

interface Props {
  agent: AgentResult
  job: JobRow
  label?: string
  initialStep?: number
  onBack?: () => void
}

export default function JourneyPlayer({ agent, job, label, initialStep = 0, onBack }: Props) {
  const [stepIndex, setStepIndex] = useState(initialStep)
  const { setOnBack } = useBackButton()

  const steps = buildSteps(agent)

  useEffect(() => {
    if (!onBack) return
    setOnBack(onBack)
    return () => setOnBack(null)
  }, [onBack, setOnBack])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft') setStepIndex(i => Math.max(0, i - 1))
      if (e.key === 'ArrowRight') setStepIndex(i => Math.min(steps.length - 1, i + 1))
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [steps.length])

  const config = job.config as { viewport?: number } | null
  const viewportWidth = config?.viewport ?? 1280
  const scale = PANEL_WIDTH / viewportWidth
  const displayedHeight = Math.round(VIEWPORT_HEIGHT * scale)

  const badgeClass = `${styles.badge} ${styles[agent.status]}`

  if (steps.length === 0) {
    return (
      <div className={styles.container}>
        <div className={styles.header}>
          {onBack && <button className={styles.backBtn} onClick={onBack}>&#8592;</button>}
          <span className={styles.agentLabel}>{label ?? agent.user_type}</span>
          <span className={badgeClass}>{agent.status}</span>
        </div>
        <p className={styles.empty}>No pages visited.</p>
        {agent.abandonment_reason && <p className={styles.hint}>{agent.abandonment_reason}</p>}
      </div>
    )
  }

  const currentStep = steps[stepIndex]
  const isLastStep = stepIndex === steps.length - 1

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        {onBack && (
          <button className={styles.backBtn} onClick={onBack}>&#8592;</button>
        )}
        <span className={styles.agentLabel}>{label ?? agent.user_type}</span>
        <span className={badgeClass}>{agent.status}</span>
      </div>

     
      {/* Screenshot */}
      <div className={styles.screenshotWrapper}>
        {currentStep.screenshotUrl ? (
          <Image
            key={`${agent.agent_index}-${stepIndex}`}
            src={currentStep.screenshotUrl}
            alt={`Step ${stepIndex + 1}`}
            className={styles.screenshot}
            width={PANEL_WIDTH}
            height={displayedHeight}
            sizes={`${PANEL_WIDTH}px`}
            style={{ height: 'auto', objectFit: 'contain', objectPosition: 'top' }}
          />
        ) : (
          <div className={styles.screenshotMissing} style={{ height: displayedHeight }}>
            no screenshot
          </div>
        )}
      </div>

      <div className={styles.controls}>
        <button className={styles.navBtn} onClick={() => setStepIndex(stepIndex - 1)} disabled={stepIndex === 0}>
          &#8592; prev
        </button>
        <span className={styles.stepCounter}>{stepIndex + 1} / {steps.length}</span>
        <button className={styles.navBtn} onClick={() => setStepIndex(stepIndex + 1)} disabled={isLastStep}>
          next &#8594;
        </button>
      </div>

      <div className={styles.actionsPanel}>
        <p className={styles.actionText}>{normalizeAction(currentStep.action)}</p>
        {currentStep.navigatedTo && (
          <p className={styles.navLabel}>&#8594; {currentStep.navigatedTo}</p>
        )}
        {currentStep.thinking && (
          <p className={styles.thinkingText}>{currentStep.thinking}</p>
        )}
        {currentStep.friction.length > 0 && (
          <ul className={styles.frictionList}>
            {currentStep.friction.map((f, i) => (
              <li key={i} className={styles.frictionItem}>&#9654; {f}</li>
            ))}
          </ul>
        )}
      </div>

      {isLastStep && agent.abandonment_reason && (
        <div className={styles.finalPanel}>
          <p className={styles.abandonReason}>{agent.abandonment_reason}</p>
        </div>
      )}
    </div>
  )
}
