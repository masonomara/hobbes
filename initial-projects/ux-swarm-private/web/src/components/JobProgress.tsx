"use client";

import React, { useState, useEffect } from "react";
import type { Tables } from "@/types/database";
import type { AgentResult } from "@/types/swarm";
import styles from "./JobProgress.module.css";

type JobRow = Tables<"jobs">;

interface PartialResult {
  partial: true;
  individual_results: AgentResult[];
}

interface LiveAgentState {
  status: "waiting" | "running" | "complete" | "failed" | "timeout";
  step: number;
  detail: string;
  user_type?: string;
}

function isPartialResult(r: unknown): r is PartialResult {
  return (
    typeof r === "object" &&
    r !== null &&
    (r as Record<string, unknown>).partial === true
  );
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

interface Props {
  job: JobRow;
}

export default function JobProgress({ job }: Props) {
  const { status, progress, total } = job;
  const pct = total > 0 ? (progress / total) * 100 : 0;

  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (status !== "running") return;
    const start = new Date(job.created_at).getTime();
    const tick = () => setElapsed(Math.floor((Date.now() - start) / 1000));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [job.created_at, status]);

  const partialAgents: AgentResult[] = isPartialResult(job.result)
    ? job.result.individual_results
    : [];

  const completedByIndex = new Map(
    partialAgents.map((a) => [a.agent_index, a]),
  );

  const agentStates = (job.agent_states ?? {}) as unknown as Record<
    string,
    LiveAgentState
  >;
  const maxSteps = (job.config as { max_steps?: number } | null)?.max_steps;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        {job.target && (
          <a
            href={job.target}
            className={styles.targetLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            {job.target}
          </a>
        )}
        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>
            {status === "running"
              ? `${progress} / ${total} agents complete`
              : "Running..."}
          </span>
          {status === "running" && (
            <span className={styles.timer}>{formatElapsed(elapsed)}</span>
          )}
        </div>
      </div>

      <div className={styles.progressBar}>
        <div className={styles.progressFill} style={{ width: `${pct}%` }} />
      </div>

      {total > 0 && (
        <div className={styles.agentGrid}>
          {
            Array.from({ length: total }, (_, i) => {
              const agent = completedByIndex.get(i);
              const live = agentStates[String(i)];

              const liveStatus = live?.status ?? "waiting";
              const displayStatus = agent
                ? (agent.status === "abandoned" ? "failed" : agent.status)
                : liveStatus;
              const slotClass =
                displayStatus === "running"
                  ? styles.active
                  : displayStatus === "complete" || displayStatus === "completed"
                    ? styles.complete
                    : displayStatus === "failed" || displayStatus === "timeout" || displayStatus === "error"
                      ? (styles[displayStatus] ?? styles.pending)
                      : styles.waiting;

              const personaName = agent?.user_type ?? live?.user_type ?? "";
              const statusLabel = displayStatus;
              const stepLabel = agent
                ? maxSteps
                  ? `${agent.steps_taken}/${maxSteps}`
                  : String(agent.steps_taken)
                : live
                  ? maxSteps
                    ? `${live.step}/${maxSteps}`
                    : String(live.step)
                  : "";
              const detail = live?.detail || agent?.comment || "";

              return {
                i,
                slotClass,
                personaName,
                statusLabel,
                stepLabel,
                detail,
              };
            }).reduce<{
              typeCounts: Record<string, number>;
              nodes: React.ReactNode[];
            }>(
              (
                { typeCounts, nodes },
                { i, slotClass, personaName, statusLabel, stepLabel, detail },
              ) => {
                if (personaName)
                  typeCounts[personaName] = (typeCounts[personaName] ?? 0) + 1;
                const label = personaName
                  ? `${personaName} ${typeCounts[personaName]}`
                  : "";
                nodes.push(
                  <div key={i} className={`${styles.agentSlot} ${slotClass}`}>
                    <span className={styles.agentPersona}>{label}</span>
                    <span className={styles.agentStatusBadge}>
                      {statusLabel}
                    </span>
                    <span className={styles.agentMeta}>{stepLabel}</span>
                    <span className={styles.agentDetail}>{detail}</span>
                  </div>,
                );
                return { typeCounts, nodes };
              },
              { typeCounts: {}, nodes: [] },
            ).nodes
          }
        </div>
      )}
    </div>
  );
}
