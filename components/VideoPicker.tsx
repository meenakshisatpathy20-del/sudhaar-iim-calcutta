"use client";

import { CameraCapture } from "./CameraCapture";
import { useLang } from "./LanguageProvider";

/**
 * Records the karigar's repair video with the in-app camera (no gallery) and uploads it.
 * The order tag, date and time are stamped on every frame, and the karigar also shows the tag at the start.
 */
export function VideoPicker({ tag, onUploaded }: { tag: string; onUploaded: (file: string, url: string) => void }) {
  const { t } = useLang();
  return (
    <div className="space-y-1.5" data-demo="repair-video">
      <p className="rounded-xl bg-marigold/15 px-3 py-2 text-xs text-gold">
        {t("rvHint")} <b className="font-mono">{tag}</b>
      </p>
      <CameraCapture mode="video" tag={tag} step="Repair video" onUploaded={onUploaded} />
    </div>
  );
}

/** Plays a saved repair video with its tag and time. */
export function RepairVideo({ video, compact }: { video: { file: string; at: string; tag: string }; compact?: boolean }) {
  const { t } = useLang();
  return (
    <figure className="space-y-1">
      <video src={`/api/uploads/${video.file}`} controls playsInline preload="metadata" className={`w-full rounded-2xl bg-black object-cover ring-1 ring-border ${compact ? "aspect-video" : "aspect-video"}`} />
      <figcaption className="text-xs text-muted-foreground">
        {t("rvCaption", { tag: video.tag, time: new Date(video.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) })}
      </figcaption>
    </figure>
  );
}
