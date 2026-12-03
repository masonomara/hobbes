"use client";

import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { Tables } from "@/types/database";
import { relativeTime } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import styles from "./Sidebar.module.css";
import Image from "next/image";
import { useBackButton } from "@/lib/back-button";
import BuyTokensModal from "./BuyTokensModal";

type Job = Pick<Tables<"jobs">, "id" | "mode" | "target" | "created_at">;
type UserData = Pick<
  Tables<"users">,
  "balance_cents" | "free_runs_used" | "has_purchased"
> | null;

function jobLabel(job: Job): string {
  if (job.mode === "browser") {
    try {
      return new URL(job.target).hostname;
    } catch {
      return job.target;
    }
  }
  return job.target.split("/").pop() ?? job.target;
}

interface Props {
  jobs: Job[];
  userData: UserData;
}

export default function Sidebar({ jobs, userData: initialUserData }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [userData, setUserData] = useState<UserData>(initialUserData);
  const [openedForPath, setOpenedForPath] = useState<string | null>(null);
  const isOpen = openedForPath === pathname;
  const { onBack } = useBackButton();
  const [jobListScrolled, setJobListScrolled] = useState(false);
  const jobListRef = useRef<HTMLDivElement>(null);
  const [showNewRun, setShowNewRun] = useState(pathname === "/runs/new");
  const [trackedPathname, setTrackedPathname] = useState(pathname);
  const [buyOpen, setBuyOpen] = useState(false);

  if (pathname !== trackedPathname) {
    setTrackedPathname(pathname);
    if (pathname === "/runs/new") {
      setShowNewRun(true);
    } else if (trackedPathname === "/runs/new" && pathname.startsWith("/runs/")) {
      setShowNewRun(false);
    }
  }

  useEffect(() => {
    const el = jobListRef.current;
    if (!el) return;
    const onScroll = () => setJobListScrolled(el.scrollTop > 0);
    el.addEventListener("scroll", onScroll);
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    createClient()
      .from("users")
      .select("balance_cents, free_runs_used, has_purchased")
      .single()
      .then(({ data }) => {
        if (data) setUserData(data);
      });
  }, [pathname]);

  function handleNewRun() {
    setShowNewRun(true);
    router.push("/runs/new");
  }

  return (
    <>
      {onBack ? (
        <button
          className={styles.goBack}
          onClick={onBack}
          aria-label="Go back"
        >
          &#8592;
        </button>
      ) : (
        <button
          className={`${styles.hamburger} ${isOpen ? styles.hidden : ""}`}
          onClick={() => setOpenedForPath(pathname)}
          aria-label="Open menu"
        >
          ☰
        </button>
      )}
      {isOpen && (
        <div
          className={styles.backdrop}
          onClick={() => setOpenedForPath(null)}
        />
      )}
      <aside className={`${styles.sidebar} ${isOpen ? styles.open : ""}`}>
        <div className={styles.header}>
          <Link href="/runs" className={styles.logo}>
            <Image
              className={styles.logo}
              src="/ux-swarm-logo.svg"
              alt="ux-swarm"
              width={346}
              height={88}
              priority
            />
          </Link>
          <button onClick={handleNewRun} className={styles.newRun}>
            + New run
          </button>
        </div>

        <div
          ref={jobListRef}
          className={`${styles.jobList} ${jobListScrolled ? styles.jobListScrolled : ""}`}
        >
          {showNewRun && (
            <Link
              href="/runs/new"
              className={`${styles.jobItem} ${pathname === "/runs/new" ? styles.active : ""}`}
            >
              <span className={styles.indicator}>›&nbsp;</span>
              <div className={styles.jobMeta}>
                <span className={styles.jobMode}>New run</span>
              </div>
            </Link>
          )}
          {jobs.map((job) => (
            <Link
              key={job.id}
              href={`/runs/${job.id}`}
              className={`${styles.jobItem} ${pathname === `/runs/${job.id}` ? styles.active : ""}`}
            >
              <span className={styles.indicator}>›&nbsp;</span>
              <div className={styles.jobMeta}>
                <span className={styles.jobMode}>{jobLabel(job)}</span>
                <span className={styles.jobTime}>
                  {relativeTime(job.created_at)}
                </span>
              </div>
            </Link>
          ))}
        </div>

        <nav className={styles.bottomNav}>
          <Link
            href="/personas"
            className={`${styles.navLink} ${pathname.startsWith("/personas") ? styles.navLinkActive : ""}`}
          >
            <span className={styles.indicator}>›&nbsp;</span>
            Personas
          </Link>
          <Link
            href="/account"
            className={`${styles.navLink} ${pathname.startsWith("/account") ? styles.navLinkActive : ""}`}
          >
            <span className={styles.indicator}>›&nbsp;</span>
            Account
            {userData &&
              (userData.has_purchased ? (
                <button
                  className={styles.tokenBalance}
                  onClick={() => setBuyOpen(true)}
                >
                  {userData.balance_cents.toLocaleString()} tokens
                </button>
              ) : (
                <span className={styles.freePlan}>
                  {3 - (userData?.free_runs_used ?? 0)}{" "}
                  {userData?.free_runs_used === 2
                    ? "free run left"
                    : "free runs left"}
                </span>
              ))}
          </Link>
        </nav>
      </aside>
      {buyOpen && <BuyTokensModal onClose={() => setBuyOpen(false)} />}
    </>
  );
}
