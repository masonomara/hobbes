"use client";

import { useState } from "react";
import type { Tables } from "@/types/database";
import type { AgentResult, SwarmResult } from "@/types/swarm";
import { buildAgentLabels } from "@/lib/agent-labels";
import styles from "./SwarmResults.module.css";

type JobRow = Tables<"jobs">;

interface Props {
  job: JobRow;
  onAgentSelect: (agent: AgentResult) => void;
  selectedAgent?: AgentResult | null;
}

const AGENTS_INITIAL = 5;
const FRICTION_INITIAL = 10;

function fmtDuration(secs: number) {
  if (secs < 60) return `${secs}s`;
  return `${Math.floor(secs / 60)}m ${secs % 60}s`;
}

function fmtDate(d: Date) {
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export default function SwarmResults({
  job,
  onAgentSelect,
  selectedAgent,
}: Props) {
  const [agentsExpanded, setAgentsExpanded] = useState(false);
  const [frictionExpanded, setFrictionExpanded] = useState(false);

  if (!job.result) {
    return (
      <div className={styles.container}>
        <p style={{ fontSize: 13, color: "var(--muted)" }}>
          No results available.
        </p>
      </div>
    );
  }

  const result = job.result as unknown as SwarmResult;
  const completionPct = Math.round(result.completion_rate * 100);
  const moePct = Math.round(result.margin_of_error * 100);

  const totalTokens = (result.individual_results ?? []).reduce(
    (sum, a) => sum + a.input_tokens + a.output_tokens,
    0,
  );
  const runAt = new Date(result.timestamp);
  const timeTaken = job.completed_at
    ? Math.round(
        (new Date(job.completed_at).getTime() -
          new Date(job.created_at).getTime()) /
          1000,
      )
    : null;

  const labelCounts: Record<string, { done: number; total: number }> = {};
  for (const agent of result.individual_results ?? []) {
    if (!labelCounts[agent.user_type])
      labelCounts[agent.user_type] = { done: 0, total: 0 };
    labelCounts[agent.user_type].total++;
    if (agent.status === "completed") labelCounts[agent.user_type].done++;
  }

  const agents = [...(result.individual_results ?? [])].sort(
    (a, b) => a.agent_index - b.agent_index,
  );
  const agentLabels = buildAgentLabels(agents);
  const maxLabelLen = Math.max(
    0,
    ...agents.map((a) => (agentLabels.get(a.agent_index) ?? "").length),
  );
  const personaWidth = `${maxLabelLen}ch`;

  const badgeText = (agent: AgentResult) =>
    agent.status === "completed"
      ? "Complete"
      : agent.status === "abandoned"
        ? "Failed"
        : agent.status.charAt(0).toUpperCase() + agent.status.slice(1);
  const maxBadgeLen = Math.max(0, ...agents.map((a) => badgeText(a).length));
  const badgeWidth = `${maxBadgeLen}ch`;

  const stepsText = (agent: AgentResult) => `${agent.steps_taken} steps`;
  const maxStepsLen = Math.max(0, ...agents.map((a) => stepsText(a).length));
  const stepsWidth = `${maxStepsLen}ch`;
  const visibleAgents = agentsExpanded
    ? agents
    : agents.slice(0, AGENTS_INITIAL);
  const hasMoreAgents = agents.length > AGENTS_INITIAL;

  const frictionPoints = result.friction_points ?? [];
  const visibleFriction = frictionExpanded
    ? frictionPoints
    : frictionPoints.slice(0, FRICTION_INITIAL);
  const hasMoreFriction = frictionPoints.length > FRICTION_INITIAL;

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <div className={styles.headerTop}>
          <a
            className={styles.target}
            href={result.target}
            target="_blank"
            rel="noopener noreferrer"
          >
            {result.target}
          </a>
          <span className={styles.task}>{result.task}</span>
        </div>
      </div>

      <div className={styles.statsSection}>
        <div className={styles.statsBlock}>
          <p className={styles.statLine}>
            {result.users} simulated user{result.users !== 1 ? "s" : ""}{" "}
            <span className={styles.dimText}>(±{moePct}% margin of error)</span>
          </p>
          <p className={styles.statLine}>
            {completionPct}% of users completed the task
          </p>
        </div>
        {Object.entries(result.user_breakdown ?? {}).map(([label, rate]) => {
          const counts = labelCounts[label];
          return (
            <div key={label} className={styles.personaRow}>
              <span className={styles.personaLabel}>{label}</span>
              <span className={styles.personaRate}>
                {Math.round(rate * 100)}%
              </span>
              <div className={styles.personaBarWrap}>
                <div
                  className={styles.personaBarFill}
                  style={{ width: `${Math.round(rate * 100)}%` }}
                />
              </div>
              <span className={styles.personaCount}>
                {counts?.done ?? 0}/{counts?.total ?? 0} users
              </span>
            </div>
          );
        })}
        {result.avg_steps_to_completion > 0 && (
          <p
            className={styles.stepsLine}
          >{`Avg steps to completion: ${result.avg_steps_to_completion.toFixed(1)}`}</p>
        )}
      </div>

      <div className={styles.section}>
        <div className={styles.sectionHeader}>
          <p className={styles.sectionLabel}>
            Users:{" "}
            <span style={{ color: "var(--muted)" }}>
              {" "}
              (click for more details)
            </span>
          </p>
        </div>
        <div className={styles.agentList}>
          {visibleAgents.map((agent) => {
            const isSelected = agent.agent_index === selectedAgent?.agent_index;
            return (
              <div
                key={agent.agent_index}
                className={`${styles.agentRow} ${isSelected ? styles.selected : ""}`}
                onClick={() => onAgentSelect(agent)}
              >
                <span className={styles.indicator}>›</span>
                <span
                  className={styles.agentPersona}
                  style={{ width: personaWidth }}
                >
                  {agentLabels.get(agent.agent_index)}
                </span>
                <span
                  className={`${styles.badge} ${styles[agent.status === "abandoned" ? "failed" : agent.status]}`}
                  style={{ width: badgeWidth }}
                >
                  {badgeText(agent)}
                </span>
                <span
                  className={styles.agentSteps}
                  style={{ width: stepsWidth }}
                >
                  {stepsText(agent)}
                </span>
                {(() => {
                  const base = agent.comment || agent.reasoning || "";
                  const synopsis =
                    agent.status === "timeout"
                      ? `User ran out of steps.${base ? ` ${base}` : ""}`
                      : base;
                  return synopsis ? (
                    <span className={styles.agentSynopsis}>
                      &quot;{synopsis}&quot;
                    </span>
                  ) : null;
                })()}
              </div>
            );
          })}
        </div>
        {hasMoreAgents && (
          <button
            className={styles.expandToggle}
            onClick={() => setAgentsExpanded((v) => !v)}
          >
            {agentsExpanded ? "- Collapse" : "+ Expand"}
          </button>
        )}
      </div>

      {frictionPoints.length > 0 && (
        <div className={styles.section}>
          <div className={styles.sectionHeader}>
            <p className={styles.sectionLabel}>Most common pain points:</p>
          </div>
          <ol className={styles.frictionList}>
            {visibleFriction.map((f, i) => {
              const count = result.friction_counts?.[i];
              return (
                <li key={i} className={styles.frictionItem}>
                  {count != null && count > 0 ? (
                    <span className={styles.frictionNum}>{count}×</span>
                  ) : (
                    <span className={styles.frictionNum}>{i + 1}.</span>
                  )}
                  <span>{f}</span>
                </li>
              );
            })}
          </ol>
          {hasMoreFriction && (
            <button
              className={styles.expandToggle}
              onClick={() => setFrictionExpanded((v) => !v)}
            >
              {frictionExpanded ? "- Collapse" : "+ Expand"}
            </button>
          )}
        </div>
      )}

      <div className={styles.metaFooter}>
        <span>{totalTokens.toLocaleString()} tokens</span>
        {timeTaken != null && <span>{fmtDuration(timeTaken)}</span>}
        <span>{fmtDate(runAt)}</span>
      </div>
    </div>
  );
}
