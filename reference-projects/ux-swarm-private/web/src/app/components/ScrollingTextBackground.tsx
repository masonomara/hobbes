"use client";

import { useEffect, useRef } from "react";
import styles from "./ScrollingTextBackground.module.css";

const COLUMN_COUNT = 18;
const IMAGES_PER_COLUMN = 6;
const IMAGE_COUNT = 54;

const COLUMNS: { duration: number; delay: number; down: boolean }[] = [
  { duration:  5, delay:   0,  down: false },
  { duration: 28, delay: -10,  down: true  },
  { duration: 11, delay:  -4,  down: false },
  { duration: 34, delay: -20,  down: false },
  { duration:  7, delay:  -2,  down: true  },
  { duration: 22, delay:  -8,  down: false },
  { duration: 16, delay:  -6,  down: true  },
  { duration: 30, delay: -18,  down: false },
  { duration:  6, delay:  -1,  down: true  },
  { duration: 19, delay:  -7,  down: false },
  { duration:  4, delay:   0,  down: true  },
  { duration: 26, delay: -14,  down: false },
  { duration: 13, delay:  -5,  down: true  },
  { duration: 32, delay: -22,  down: false },
  { duration:  8, delay:  -3,  down: true  },
  { duration: 24, delay: -12,  down: false },
  { duration:  9, delay:  -2,  down: false },
  { duration: 20, delay:  -9,  down: true  },
];

const images = Array.from({ length: IMAGE_COUNT }, (_, i) =>
  `/swarm-${String(i + 1).padStart(2, "0")}.svg`
);

function getColumnImages(colIndex: number): string[] {
  return Array.from(
    { length: IMAGES_PER_COLUMN },
    (_, i) => images[(colIndex * 6 + i) % IMAGE_COUNT]
  );
}

export default function ScrollingTextBackground() {
  const innerRefs = useRef<HTMLDivElement[]>([]);

  useEffect(() => {
    let targetRate = 1;
    let currentRate = 1;
    let rafId: number;

    const getAnimations = () =>
      innerRefs.current.flatMap(el => el?.getAnimations() ?? []);

    const onWheel = (e: WheelEvent) => {
      if (e.deltaY < 0) {
        // scrolling up — speed up
        targetRate = Math.min(targetRate + 1.2, 16);
      } else {
        // scrolling down — slow down
        targetRate = Math.max(targetRate - 1.2, 0.1);
      }
    };

    const tick = () => {
      targetRate = 1 + (targetRate - 1) * 0.9;
      currentRate += (targetRate - currentRate) * 0.08;
      getAnimations().forEach(anim => { anim.playbackRate = currentRate; });
      rafId = requestAnimationFrame(tick);
    };

    window.addEventListener("wheel", onWheel, { passive: true });
    rafId = requestAnimationFrame(tick);

    return () => {
      window.removeEventListener("wheel", onWheel);
      cancelAnimationFrame(rafId);
    };
  }, []);

  return (
    <div className={styles.background} aria-hidden="true">
      {Array.from({ length: COLUMN_COUNT }, (_, i) => {
        const { duration, delay, down } = COLUMNS[i];
        const colImages = getColumnImages(i);
        return (
          <div
            key={i}
            className={`${styles.column} ${down ? styles.down : styles.up}`}
            style={{
              "--duration": `${duration}s`,
              "--delay":    `${delay}s`,
            } as React.CSSProperties}
          >
            <div
              ref={el => { if (el) innerRefs.current[i] = el; }}
              className={styles.inner}
            >
              {[...colImages, ...colImages].map((src, j) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={j}
                  src={src}
                  alt=""
                  width={152}
                  height={195}
                  className={styles.block}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
