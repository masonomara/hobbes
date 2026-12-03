"use client";

import { use, useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Tables } from "@/types/database";
import type { AgentResult } from "@/types/swarm";
import RunForm from "@/components/RunForm";
import JobProgress from "@/components/JobProgress";
import SwarmResults from "@/components/SwarmResults";
import AgentDetail from "@/components/AgentDetail";
import AgentPanel from "@/components/AgentPanel";
import { buildAgentLabels } from "@/lib/agent-labels";
import styles from "./page.module.css";

type JobRow = Tables<"jobs">;

interface Props {
  params: Promise<{ id: string }>;
}

export default function RunPage({ params }: Props) {
  const { id } = use(params);
  const isNew = id === "new";
  const [job, setJob] = useState<JobRow | null>(null);
  const [userAgent, setUserAgent] = useState<AgentResult | null>(null);
  const [panelDismissed, setPanelDismissed] = useState(false);
  const leftPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    leftPanelRef.current?.scrollTo(0, 0);
  }, [id]);

  const closeAgent = useCallback(() => {
    setUserAgent(null);
    setPanelDismissed(true);
    leftPanelRef.current?.scrollTo(0, 0);
  }, []);

  const selectAgent = useCallback((agent: AgentResult) => {
    setUserAgent(agent);
    setPanelDismissed(false);
  }, []);

  const jobResult = job?.result;

  // Derive displayed agent during render — no setState-in-effect needed.
  // Auto-selects first agent on desktop once results load; user selection overrides;
  // explicit close (panelDismissed) suppresses auto-select until next selection.
  const selectedAgent = useMemo(() => {
    if (panelDismissed) return null;
    if (userAgent) return userAgent;
    // jobResult is only set after the async client-side fetch, so window is safe here
    if (!jobResult || typeof window === "undefined" || window.innerWidth <= 599)
      return null;
    const results =
      (jobResult as { individual_results?: AgentResult[] })
        .individual_results ?? [];
    return (
      [...results].sort((a, b) => a.agent_index - b.agent_index)[0] ?? null
    );
  }, [userAgent, panelDismissed, jobResult]);

  const agentLabels = useMemo(() => {
    const results =
      (jobResult as { individual_results?: AgentResult[] } | null)
        ?.individual_results ?? [];
    return buildAgentLabels(results);
  }, [jobResult]);

  const selectedAgentLabel = selectedAgent
    ? agentLabels.get(selectedAgent.agent_index)
    : undefined;

  useEffect(() => {
    if (isNew) return;
    createClient()
      .from("jobs")
      .select("*")
      .eq("id", id)
      .single()
      .then(({ data }) => {
        if (data) setJob(data);
      });
  }, [id, isNew]);

  const jobId = job?.id;
  const jobStatus = job?.status;
  useEffect(() => {
    if (!jobId || jobStatus === "complete" || jobStatus === "failed") return;
    const supabase = createClient();
    const channel = supabase
      .channel(`job-${jobId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "jobs",
          filter: `id=eq.${jobId}`,
        },
        (payload) => {
          const updated = payload.new as JobRow;
          setJob((prev) => {
            if (prev?.status === "complete" || prev?.status === "failed")
              return prev;
            return updated;
          });
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [jobId, jobStatus]);

  return (
    <div className={styles.workspace}>
      <div className={styles.leftPanel} ref={leftPanelRef}>
        {isNew && !job && <RunForm onJobCreated={setJob} />}
        {job && (job.status === "queued" || job.status === "running") && (
          <JobProgress job={job} />
        )}
        {job && (job.status === "complete" || job.status === "failed") && (
          <SwarmResults
            job={job}
            onAgentSelect={selectAgent}
            selectedAgent={selectedAgent}
          />
        )}
      </div>
      {selectedAgent &&
        (job?.status === "complete" || job?.status === "failed") && (
          <div className={styles.rightPanel}>
            {job?.mode === "browser" ? (
              <AgentPanel
                agent={selectedAgent}
                job={job}
                label={selectedAgentLabel}
                onClose={closeAgent}
              />
            ) : (
              <AgentDetail
                agent={selectedAgent}
                label={selectedAgentLabel}
                screenshotSrc={job?.target ?? undefined}
                onClose={closeAgent}
              />
            )}
          </div>
        )}
    </div>
  );
}
