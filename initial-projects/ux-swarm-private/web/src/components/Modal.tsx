"use client";

import { useEffect, useState } from "react";
import styles from "./Modal.module.css";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

function Spinner() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const id = setInterval(
      () => setFrame((f) => (f + 1) % SPINNER_FRAMES.length),
      80,
    );
    return () => clearInterval(id);
  }, []);
  return (
    <span className={styles.spinner} aria-hidden="true">
      {SPINNER_FRAMES[frame]}
    </span>
  );
}

interface ModalAction {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}

interface ModalProps {
  title?: string;
  onClose: () => void;
  children: React.ReactNode;
  primaryAction?: ModalAction;
  secondaryAction?: ModalAction;
  dangerAction?: ModalAction;
  maxWidth?: number;
  dismissible?: boolean;
}

export default function Modal({
  title,
  onClose,
  children,
  primaryAction,
  secondaryAction,
  dangerAction,
  dismissible = true,
}: ModalProps) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && dismissible) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, dismissible]);

  const hasActions = primaryAction || secondaryAction || dangerAction;

  return (
    <div
      className={styles.backdrop}
      onClick={(e) => {
        if (dismissible && e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.panel}>
        {title && <p className={styles.title}>{title}</p>}
        <div className={styles.content}>{children}</div>
        {hasActions && (
          <div className={styles.actions}>
            {dangerAction ? (
              <button
                className={styles.dangerBtn}
                onClick={dangerAction.onClick}
                disabled={dangerAction.disabled || dangerAction.loading}
              >
                {dangerAction.loading && (
                  <span className={styles.spinnerOverlay}>
                    <Spinner />
                  </span>
                )}
                <span
                  style={{
                    visibility: dangerAction.loading ? "hidden" : "visible",
                  }}
                >
                  {dangerAction.label}
                </span>
              </button>
            ) : (
              <span />
            )}
            <div className={styles.right}>
              {secondaryAction && (
                <button
                  className={styles.cancelBtn}
                  onClick={secondaryAction.onClick}
                  disabled={secondaryAction.disabled}
                >
                  {secondaryAction.label}
                </button>
              )}
              {primaryAction && (
                <button
                  className={styles.primaryBtn}
                  onClick={primaryAction.onClick}
                  disabled={primaryAction.disabled || primaryAction.loading}
                >
                  {primaryAction.loading && (
                    <span className={styles.spinnerOverlay}>
                      <Spinner />
                    </span>
                  )}
                  <span
                    style={{
                      visibility: primaryAction.loading ? "hidden" : "visible",
                    }}
                  >
                    {primaryAction.label}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
