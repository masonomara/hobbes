"use client";

import { useState } from "react";
import Modal from "./Modal";
import styles from "./BuyTokensModal.module.css";

const PACKS = [
  {
    id: "750000",
    tokens: 750_000,
    price: "$10",
    runs: {
      screenshot: "~56 screenshot runs",
      browser: "~9 browser runs",
    },
  },
  {
    id: "1500000",
    tokens: 1_500_000,
    price: "$20",
    runs: {
      screenshot: "~112 screenshot runs",
      browser: "~18 browser runs",
    },
  },
  {
    id: "4000000",
    tokens: 4_000_000,
    price: "$50",
    runs: {
      screenshot: "~299 screenshot runs",
      browser: "~49 browser runs",
    },
  },
  {
    id: "8000000",
    tokens: 8_000_000,
    price: "$100",
    runs: {
      screenshot: "~598 screenshot runs",
      browser: "~98 browser runs",
    },
  },
];

interface Props {
  onClose: () => void;
  onSkip?: () => void;
  skipLoading?: boolean;
}

export default function BuyTokensModal({
  onClose,
  onSkip,
  skipLoading,
}: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleContinue() {
    if (!selected) return;
    setError("");
    setLoading(true);
    const res = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pack: selected }),
    });
    if (!res.ok) {
      setError("Checkout failed");
      setLoading(false);
      return;
    }
    const { url } = (await res.json()) as { url: string };
    window.location.href = url;
  }

  return (
    <Modal
      title="Buy tokens"
      onClose={onClose}
      dismissible={!onSkip}
      primaryAction={{
        label: "Continue",
        onClick: handleContinue,
        disabled: !selected || loading,
        loading,
      }}
      secondaryAction={
        onSkip
          ? {
              label: "Skip for now",
              onClick: onSkip,
              disabled: skipLoading,
              loading: skipLoading,
            }
          : undefined
      }
    >
      <div className={styles.grid}>
        {PACKS.map((pack) => (
          <button
            key={pack.id}
            className={`${styles.card} ${selected === pack.id ? styles.cardSelected : ""}`}
            onClick={() => setSelected(selected === pack.id ? null : pack.id)}
          >
            <div className={styles.cardHeader}>
              <span className={styles.cardTokens}>
                {pack.tokens.toLocaleString()}{" "}
                <span className={styles.cardUnit}>tokens</span>
              </span>

              <span className={styles.cardPrice}>{pack.price}</span>
            </div>
            <span className={styles.cardRuns}>
              {pack.runs.screenshot}
              <br />
              {pack.runs.browser}
            </span>
          </button>
        ))}
      </div>
      {error && <p className={styles.error}>{error}</p>}
    </Modal>
  );
}
