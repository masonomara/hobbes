"use client";

import { useState, useEffect } from "react";
import { useSearchParams, useRouter } from "next/navigation";
import Image from "next/image";
import styles from "./page.module.css";
import ScrollingTextBackground from "./components/ScrollingTextBackground";
import AuthModal from "@/components/AuthModal";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";

export default function HomeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const openOnboarding = searchParams.get("onboarding") === "true";

  const [authOpen, setAuthOpen] = useState(openOnboarding);
  const [initialStep, setInitialStep] = useState<
    "email" | "verify" | "account"
  >(openOnboarding ? "account" : "email");

  // Resolve auth state in the background so the landing page paints instantly.
  // We no longer redirect; we just use this to deep-link the "Web" button.
  // `null` means "not resolved yet" so the click handler can wait it out.
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);
  useEffect(() => {
    createClient()
      .auth.getUser()
      .then(({ data: { user } }) => {
        setIsLoggedIn(!!user);
        // Warm the route so the deep-link push feels instant.
        if (user) router.prefetch("/runs/new");
      });
  }, [router]);

  // Route logged-in users straight into the app; otherwise open auth.
  // If auth state hasn't resolved yet, resolve it on demand so an early
  // click doesn't fall through to the modal for a signed-in user.
  const handleWebClick = async () => {
    let loggedIn = isLoggedIn;
    if (loggedIn === null) {
      const {
        data: { user },
      } = await createClient().auth.getUser();
      loggedIn = !!user;
      setIsLoggedIn(loggedIn);
    }
    if (loggedIn) {
      router.push("/runs/new");
      return;
    }
    setInitialStep("email");
    setAuthOpen(true);
  };

  return (
    <div className={styles.page}>
      <ScrollingTextBackground />
      <main className={styles.main}>
        <div
          className={
            authOpen ? `${styles.hero} ${styles.heroHidden}` : styles.hero
          }
        >
          <Image
            className={styles.logo}
            src="/ux-swarm-logo.svg"
            alt="ux-swarm"
            width={346}
            height={88}
            priority
          />
          <div className={styles.buttonRow}>
            <Link
              href="https://github.com/masonomara/ux-swarm"
              target="_blank"
              rel="noopener noreferrer"
              className={styles.button}
            >
              GitHub
            </Link>
            <Link
              href="https://pypi.org/project/ux-swarm/"
              target="_blank"
              rel="noopener noreferrer"
              className={styles.button}
            >
              PyPi
            </Link>
            <Link
              href="https://www.npmjs.com/package/ux-swarm"
              target="_blank"
              rel="noopener noreferrer"
              className={styles.button}
            >
              npm
            </Link>
            <button className={styles.button} onClick={handleWebClick}>
              Web
            </button>
          </div>
        </div>
        {authOpen && (
          <AuthModal
            initialStep={initialStep}
            onClose={() => setAuthOpen(false)}
          />
        )}
      </main>
    </div>
  );
}
