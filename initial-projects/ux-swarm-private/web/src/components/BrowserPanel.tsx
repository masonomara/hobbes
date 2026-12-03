import Image from "next/image";
import type { Tables } from "@/types/database";
import styles from "./BrowserPanel.module.css";

type JobRow = Tables<"jobs">;

const PANEL_WIDTH = 380;
const VIEWPORT_HEIGHT = 900;

interface Props {
  job: JobRow | null;
}

export default function BrowserPanel({ job }: Props) {
  if (!job) return null;

  if (job.mode === "screenshot") {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const imageUrl = `${supabaseUrl}/storage/v1/object/public/screenshots/${job.target}`;
    return (
      <div className={styles.container}>
        <p className={styles.label}>Screenshot</p>
        <Image
          src={imageUrl}
          alt="Screenshot target"
          className={styles.screenshot}
          width={380}
          height={0}
          style={{ height: "auto" }}
        />
      </div>
    );
  }

  const config = job.config as { viewport?: number } | null;
  const viewportWidth = config?.viewport ?? 1280;
  const scale = PANEL_WIDTH / viewportWidth;
  const displayedHeight = Math.round(VIEWPORT_HEIGHT * scale);

  return (
    <div className={styles.container}>
      <div className={styles.iframeWrapper} style={{ height: displayedHeight }}>
        <iframe
          src={job.target}
          className={styles.iframe}
          style={{
            width: viewportWidth,
            height: VIEWPORT_HEIGHT,
            transform: `scale(${scale})`,
          }}
          sandbox="allow-same-origin allow-scripts"
          title="Target URL"
        />
      </div>
    </div>
  );
}
