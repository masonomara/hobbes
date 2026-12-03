"use client";

import Image from "next/image";
import { useEffect } from "react";
import type { AgentResult } from "@/types/swarm";
import styles from "./AgentDetail.module.css";
import { normalizeAction } from "@/lib/normalizeAction";
import { useBackButton } from "@/lib/back-button";

interface Props {
  agent: AgentResult;
  label?: string;
  hideHeader?: boolean;
  screenshotSrc?: string;
  onClose?: () => void;
}

export default function AgentDetail({
  agent,
  label,
  hideHeader,
  screenshotSrc,
  onClose,
}: Props) {
  const { setOnBack } = useBackButton();

  useEffect(() => {
    if (!onClose) return;
    setOnBack(onClose);
    return () => setOnBack(null);
  }, [onClose, setOnBack]);

  return (
    <div className={styles.container}>
      {!hideHeader && (
        <div className={styles.header}>
          <span className={styles.persona}>{label ?? agent.user_type}</span>
          <span className={`${styles.badge} ${styles[agent.status]}`}>
            {agent.status === "completed" ? "Complete" : agent.status}
          </span>
        </div>
      )}

      {agent.comment && (
        <div className={styles.section}>
          <p className={styles.synopsis}>&quot;{agent.comment}&quot;</p>
        </div>
      )}

      {agent.actions_taken && agent.actions_taken.length > 0 && (
        <div className={styles.section}>
          <p className={styles.sectionLabel}>Actions:</p>
          <ol className={styles.actionList}>
            {agent.actions_taken.map((action, i) => (
              <li key={i} className={styles.actionItem}>
                <span className={styles.actionNum}>{i + 1}.</span>
                <span>{normalizeAction(action)}</span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {agent.urls_visited && agent.urls_visited.length > 0 && (
        <div className={styles.section}>
          <p className={styles.sectionLabel}>URLs Visited</p>
          <ul className={styles.urlList}>
            {agent.urls_visited.map((url, i) => (
              <li key={i} className={styles.urlItem}>
                {url}
              </li>
            ))}
          </ul>
        </div>
      )}

      {agent.target_element && (
        <div className={styles.section}>
          <p className={styles.sectionLabel}>Screenshot:</p>
          <p className={styles.field}>{agent.target_element}</p>
          {screenshotSrc && (
              <Image
                src={screenshotSrc}
                alt="Screenshot"
                width={800}
                height={500}
                sizes="(max-width: 600px) 100vw, 800px"
                className={styles.screenshot}
                style={{ width: "100%", height: "auto" }}
              />
          )}
        </div>
      )}

      {/* {agent.reasoning && (
        <div className={styles.section}>
          <p className={styles.sectionLabel}>Reasoning</p>
          <p className={styles.field}>{agent.reasoning}</p>
        </div>
      )} */}

      {agent.friction_points.length > 0 && (
        <div className={styles.section}>
          <p className={styles.sectionLabel}>Pain Points:</p>
          <ul className={styles.frictionList}>
            {agent.friction_points.map((f, i) => (
              <li key={i} className={styles.frictionItem}>
                {f}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
