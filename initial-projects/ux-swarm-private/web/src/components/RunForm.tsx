"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Tables } from "@/types/database";
import { Input } from "./Input";
import BuyTokensModal from "./BuyTokensModal";
import styles from "./RunForm.module.css";

// Mirrors cli.py _BARE_URL_RE exactly
const BARE_URL_RE =
  /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]*[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}(?::\d+)?(?:\/.*)?$|^localhost(?::\d+)?(?:\/.*)?$|^\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?(?:\/.*)?$/;

type JobRow = Tables<"jobs">;
type UserData = Pick<
  Tables<"users">,
  "balance_cents" | "free_runs_used" | "has_purchased"
>;

interface Props {
  onJobCreated: (job: JobRow) => void;
}

function sliderStyle(
  value: number,
  min: number,
  max: number,
): React.CSSProperties {
  const pct = ((value - min) / (max - min)) * 100;
  return {
    background: `linear-gradient(to right, var(--accent) ${pct}%, var(--muted) ${pct}%)`,
  };
}

export default function RunForm({ onJobCreated }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<"browser" | "screenshot">("browser");
  const [target, setTarget] = useState("");
  const [task, setTask] = useState("");
  const [users, setUsers] = useState(10);
  const [maxSteps, setMaxSteps] = useState(8);
  const [viewport, setViewport] = useState(1280);
  const [fileName, setFileName] = useState("");
  const [estimate, setEstimate] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [userData, setUserData] = useState<UserData | null>(null);
  const [buyModalOpen, setBuyModalOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const estimateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    createClient()
      .from("users")
      .select("balance_cents, free_runs_used, has_purchased")
      .single()
      .then(({ data }) => {
        if (data) setUserData(data);
      });
  }, []);

  const fetchEstimate = useCallback(() => {
    if (estimateTimer.current) clearTimeout(estimateTimer.current);
    estimateTimer.current = setTimeout(async () => {
      try {
        const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/estimate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode, users, max_steps: maxSteps }),
        });
        if (res.ok) {
          const data = (await res.json()) as { cost_tokens: number };
          setEstimate(data.cost_tokens);
        }
      } catch {
        // estimate is best-effort
      }
    }, 300);
  }, [mode, users, maxSteps]);

  useEffect(() => {
    fetchEstimate();
    return () => {
      if (estimateTimer.current) clearTimeout(estimateTimer.current);
    };
  }, [fetchEstimate]);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setError("");

    const res = await fetch("/api/upload-url", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filename: file.name }),
    });
    if (!res.ok) {
      const { error: msg } = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      setError(
        msg
          ? `Upload failed: ${msg}`
          : "Upload failed (could not get signed URL)",
      );
      return;
    }
    const { signedUrl, publicUrl } = (await res.json()) as {
      signedUrl: string;
      path: string;
      publicUrl: string;
    };

    const up = await fetch(signedUrl, {
      method: "PUT",
      body: file,
      headers: { "Content-Type": file.type || "application/octet-stream" },
    });
    if (!up.ok) {
      const text = await up.text().catch(() => "");
      setError(`Upload failed (${up.status}${text ? ": " + text : ""})`);
      return;
    }
    setTarget(publicUrl);
  }

  async function handleSubmit() {
    setError("");
    if (!target) {
      setError("Target is required");
      return;
    }
    if (!task.trim()) {
      setError("Task is required");
      return;
    }

    let normalizedTarget = target;
    if (mode === "browser") {
      if (/^https?:\/\//i.test(target)) {
        normalizedTarget = target;
      } else if (BARE_URL_RE.test(target)) {
        normalizedTarget = `https://${target}`;
      } else {
        setError("Enter a valid URL or domain (e.g. example.com)");
        return;
      }
    }

    setSubmitting(true);
    const supabase = createClient();
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      router.push("/");
      return;
    }

    const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/jobs`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        mode,
        target: normalizedTarget,
        task,
        config: {
          users,
          model: "anthropic/claude-sonnet-4-5",
          max_steps: maxSteps,
          viewport,
        },
      }),
    });

    setSubmitting(false);
    if (res.status === 402) {
      if (userData && !userData.has_purchased) {
        setError(
          "Not enough trial tokens for this config — reduce users or steps.",
        );
      } else {
        setBuyModalOpen(true);
      }
      return;
    }
    if (!res.ok) {
      setError("Submission failed");
      return;
    }

    const { job_id } = (await res.json()) as { job_id: string };
    const supabaseForJob = createClient();
    const { data: job } = await supabaseForJob
      .from("jobs")
      .select("*")
      .eq("id", job_id)
      .single();
    if (job) onJobCreated(job);
    router.push(`/runs/${job_id}`);
    router.refresh();
  }

  const isGated =
    userData !== null &&
    !userData.has_purchased &&
    userData.free_runs_used >= 3;
  const isPaidFeature =
    userData !== null && !userData.has_purchased && users > 10;

  return (
    <>
      {buyModalOpen && (
        <BuyTokensModal onClose={() => setBuyModalOpen(false)} />
      )}
      <div className={styles.container}>
        <div className={styles.header}>
          <p className={styles.title}>New Run</p>
          <div className={styles.toggle}>
            <button
              className={`${styles.toggleBtn} ${mode === "browser" ? styles.active : ""}`}
              onClick={() => {
                setMode("browser");
                setTarget("");
                setFileName("");
                setError("");
              }}
            >
              Browser
            </button>
            <button
              className={`${styles.toggleBtn} ${mode === "screenshot" ? styles.active : ""}`}
              onClick={() => {
                setMode("screenshot");
                setTarget("");
                setFileName("");
                setError("");
              }}
            >
              Screenshot
            </button>
          </div>
        </div>
        <div className={styles.headerDescription}>
          <p className={styles.subtitle}>
            {mode === "browser" ? "Enter a URL" : "Share a screenshot"} and give
            the swarm a task, configure your settings, and run to see results.
          </p>
        </div>

        <div className={styles.section} style={{ marginTop: "16px" }}>
          {mode === "browser" ? (
            <Input
              label="URL:&nbsp;"
              type="url"
              placeholder="https://example.com"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
          ) : (
            <div className={styles.dropzoneRow}>
              <label className={styles.dropzoneLabel}>Screenshot:</label>
              <div
                className={`${styles.dropzone} ${dragOver ? styles.dropzoneDrag : ""}`}
                onDragEnter={() => setDragOver(true)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={() => setDragOver(false)}
              >
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                />
                {fileName ? (
                  <>
                    <span className={styles.dropzoneName}>{fileName}</span>
                    <button
                      className={styles.removeFile}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setFileName("");
                        setTarget("");
                      }}
                      aria-label="Remove file"
                    >
                      ×
                    </button>
                  </>
                ) : (
                  <span>Drop screenshot or click to upload</span>
                )}
              </div>
            </div>
          )}
        </div>

        <div className={styles.section}>
          <Input
            label="Task:"
            placeholder="Describe what you want the users to do"
            value={task}
            onChange={(e) => setTask(e.target.value)}
          />
        </div>

        {/* <hr className={styles.divider} style={{ marginTop: "9px" }} /> */}

        <div
          className={styles.section}
          style={{ marginTop: "22px", marginBottom: "48px" }}
        >
          <div className={styles.sliderRow}>
            <span
              className={styles.sliderLabel}
              style={mode === "browser" ? {} : { width: "fit-content" }}
            >
              Users:
            </span>
            <input
              type="range"
              className={styles.slider}
              min={1}
              max={20}
              value={users}
              style={sliderStyle(users, 1, 20)}
              onChange={(e) => setUsers(Number(e.target.value))}
            />
            <span
              className={`${styles.sliderValue} ${isPaidFeature ? styles.paidValue : ""}`}
              style={mode === "browser" ? {} : { width: "fit-content" }}
            >
              {users}
            </span>
          </div>
          {isPaidFeature && (
            <p className={styles.paidHint}>
              10 users requires a paid plan.{" "}
              <button
                className={styles.linkBtn}
                onClick={() => setBuyModalOpen(true)}
              >
                Buy tokens
              </button>
            </p>
          )}
          {mode === "browser" && (
            <>
              <div className={styles.sliderRow}>
                <span className={styles.sliderLabel}>Max Steps:</span>
                <input
                  type="range"
                  className={styles.slider}
                  min={1}
                  max={20}
                  value={maxSteps}
                  style={sliderStyle(maxSteps, 1, 20)}
                  onChange={(e) => setMaxSteps(Number(e.target.value))}
                />
                <span className={styles.sliderValue}>{maxSteps}</span>
              </div>
              <div className={styles.sliderRow}>
                <span className={styles.sliderLabel}>Viewport:</span>
                <input
                  type="range"
                  className={styles.slider}
                  min={320}
                  max={1920}
                  step={80}
                  value={viewport}
                  style={sliderStyle(viewport, 320, 1920)}
                  onChange={(e) => setViewport(Number(e.target.value))}
                />
                <span className={styles.sliderValue}>
                  {viewport}px
                </span>
              </div>
            </>
          )}
          {estimate !== null && (
            <p className={styles.estimate}>
              Estimated cost: ~{estimate.toLocaleString()} tokens
            </p>
          )}
        </div>

        {/* <hr className={styles.divider} /> */}

        {error && <p className={styles.error}>{error}</p>}

        {isGated ? (
          <p className={styles.gate}>
            You&apos;ve used your 3 free runs.{" "}
            <button
              className={styles.linkBtn}
              onClick={() => setBuyModalOpen(true)}
            >
              Buy tokens
            </button>
          </p>
        ) : (
          <button
            className={styles.submit}
            onClick={handleSubmit}
            disabled={submitting || isPaidFeature}
          >
            {submitting ? "Running..." : "Run"}
          </button>
        )}
      </div>
    </>
  );
}
