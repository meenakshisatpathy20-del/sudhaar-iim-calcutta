"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Circle, RefreshCw, Square, Video, X } from "lucide-react";
import { useLang } from "./LanguageProvider";

/**
 * In-app camera for proof photos and the repair video. There is no gallery or file option: the picture
 * is taken live, and every frame is stamped with the order tag, the step, the date and the time, so an
 * old photo or someone else's video can't be passed off as this handover or this repair.
 */

const stampTime = (d = new Date()) =>
  d.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

/** Burns the tag, step and current time into the bottom of the frame. */
function drawStamp(ctx: CanvasRenderingContext2D, w: number, h: number, tag: string, step: string, recording?: boolean, recSeconds = 0) {
  // Digital order tag: the first seconds of a repair video open with a large tag card (order, date, time),
  // so the video is tied to this order without any paper slip.
  if (recording && recSeconds < 3) {
    const cw = w * 0.56, ch = h * 0.34, x = (w - cw) / 2, y = (h - ch) / 2 - h * 0.04;
    ctx.fillStyle = "rgba(251,247,238,0.94)";
    ctx.beginPath();
    ctx.roundRect(x, y, cw, ch, w * 0.015);
    ctx.fill();
    ctx.fillStyle = "#d9572b";
    ctx.font = `800 ${Math.round(w * 0.026)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText("SUDHAAR · DIGITAL ORDER TAG", x + cw * 0.06, y + ch * 0.1);
    ctx.fillStyle = "#1b1b1b";
    ctx.font = `800 ${Math.round(w * 0.06)}px ui-monospace, monospace`;
    ctx.fillText(tag, x + cw * 0.06, y + ch * 0.32);
    ctx.fillStyle = "#444";
    ctx.font = `600 ${Math.round(w * 0.024)}px ui-monospace, monospace`;
    ctx.fillText(stampTime(), x + cw * 0.06, y + ch * 0.72);
  }
  const pad = Math.round(w * 0.02);
  const size = Math.max(14, Math.round(w * 0.03));
  const band = size * 2 + pad * 2.4;
  ctx.fillStyle = "rgba(20,14,10,0.62)";
  ctx.fillRect(0, h - band, w, band);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "top";
  ctx.font = `700 ${size}px ui-sans-serif, system-ui, sans-serif`;
  ctx.fillText(`SUDHAAR · ${tag}`, pad, h - band + pad);
  ctx.font = `500 ${Math.round(size * 0.85)}px ui-monospace, monospace`;
  ctx.fillStyle = "#ffd27a";
  ctx.fillText(`${step} · ${stampTime()}`, pad, h - band + pad + size * 1.15);
  if (recording) {
    ctx.fillStyle = "#e11d48";
    ctx.beginPath();
    ctx.arc(w - pad - size * 0.5, pad + size * 0.5, size * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(size * 0.8)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = "right";
    ctx.fillText("REC", w - pad - size * 1.1, pad + size * 0.1);
    ctx.textAlign = "left";
  }
}

async function upload(blob: Blob, name: string) {
  const form = new FormData();
  form.append("file", blob, name);
  const res = await fetch("/api/uploads", { method: "POST", body: form });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error ?? "Upload failed");
  return json as { file: string; url: string };
}

export function CameraCapture({
  mode = "photo",
  tag,
  step,
  label,
  onUploaded,
  compact = true,
}: {
  mode?: "photo" | "video";
  /** Order id (or other tag) stamped on the picture. */
  tag: string;
  /** What this picture is, e.g. "Pickup handover". */
  step: string;
  label?: string;
  onUploaded: (file: string, url: string) => void;
  compact?: boolean;
}) {
  const { t } = useLang();
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function done(blob: Blob) {
    setBusy(true);
    setError(null);
    try {
      const r = await upload(blob, mode === "photo" ? "photo.jpg" : blob.type.includes("mp4") ? "repair.mp4" : "repair.webm");
      setResult(r.url);
      onUploaded(r.file, r.url);
      setOpen(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div data-demo={mode === "photo" ? "camera-photo" : "camera-video"}>
      {result ? (
        <div className="relative">
          {mode === "photo" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={result} alt={step} className={`w-full rounded-2xl object-cover ring-1 ring-border ${compact ? "h-32" : "h-48"}`} />
          ) : (
            <video src={result} controls playsInline className="aspect-video w-full rounded-2xl bg-black object-cover ring-1 ring-border" />
          )}
          <button type="button" onClick={() => setOpen(true)} className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1 text-[11px] font-semibold text-white">
            <RefreshCw className="size-3" /> {t("camRetake")}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`flex w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-primary/40 bg-primary/[0.06] text-sm font-semibold text-primary transition hover:bg-primary/[0.12] ${compact ? "h-24" : "h-40"}`}
        >
          {mode === "photo" ? <Camera className="size-5" /> : <Video className="size-5" />} {busy ? t("uploading") : (label ?? (mode === "photo" ? t("camTake") : t("rvRecord")))}
        </button>
      )}
      <p className="mt-1 text-[11px] text-muted-foreground">{t("camNote")}</p>
      {error && <p className="mt-1 text-xs text-destructive">{error}</p>}
      {open && <CameraSheet mode={mode} tag={tag} step={step} busy={busy} onClose={() => setOpen(false)} onDone={done} />}
    </div>
  );
}

function CameraSheet({ mode, tag, step, busy, onClose, onDone }: { mode: "photo" | "video"; tag: string; step: string; busy: boolean; onClose: () => void; onDone: (b: Blob) => void }) {
  const { t } = useLang();
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const raf = useRef<number>(0);
  const recordingRef = useRef(false);
  const recStart = useRef(0);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<"environment" | "user">("environment");

  const stop = useCallback(() => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((tr) => tr.stop());
    stream.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error(t("camNone"));
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: mode === "video" });
        if (cancelled) return s.getTracks().forEach((tr) => tr.stop());
        stream.current = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play();
        // Draw the live picture with the stamp on a canvas: what you see is exactly what is saved.
        const draw = () => {
          const c = canvas.current;
          if (c && v.videoWidth) {
            if (c.width !== v.videoWidth) {
              c.width = v.videoWidth;
              c.height = v.videoHeight;
            }
            const ctx = c.getContext("2d")!;
            ctx.drawImage(v, 0, 0, c.width, c.height);
            drawStamp(ctx, c.width, c.height, tag, step, recordingRef.current, recordingRef.current ? (performance.now() - recStart.current) / 1000 : 0);
          }
          raf.current = requestAnimationFrame(draw);
        };
        draw();
      } catch (e) {
        setError((e as Error).name === "NotAllowedError" ? t("camDenied") : (e as Error).message || t("camNone"));
      }
    })();
    return () => {
      cancelled = true;
      stop();
    };
  }, [facing, mode, step, tag, stop, t]);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  function snap() {
    const c = canvas.current;
    if (!c || !c.width) return;
    c.toBlob((b) => b && onDone(b), "image/jpeg", 0.88);
  }

  function startRec() {
    const c = canvas.current;
    if (!c || !stream.current) return;
    const out = c.captureStream(24);
    stream.current.getAudioTracks().forEach((tr) => out.addTrack(tr));
    const type = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"].find((x) => MediaRecorder.isTypeSupported(x)) ?? "";
    const rec = new MediaRecorder(out, type ? { mimeType: type, videoBitsPerSecond: 1_200_000 } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => onDone(new Blob(chunks, { type: (rec.mimeType || "video/webm").split(";")[0] }));
    rec.start(1000);
    recorder.current = rec;
    recStart.current = performance.now();
    recordingRef.current = true;
    setSeconds(0);
    setRecording(true);
  }

  function stopRec() {
    recordingRef.current = false;
    setRecording(false);
    recorder.current?.stop();
  }

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-black/90 p-3 sm:items-center sm:justify-center" role="dialog" aria-label={step}>
      <div className="relative mx-auto w-full max-w-2xl">
        <video ref={video} playsInline muted className="hidden" />
        <canvas ref={canvas} className="aspect-video w-full rounded-2xl bg-black object-contain" />
        {error && <p className="absolute inset-x-4 top-1/2 -translate-y-1/2 rounded-xl bg-black/70 p-3 text-center text-sm text-white">{error}</p>}
        <button type="button" onClick={() => { if (recording) stopRec(); onClose(); }} className="absolute right-2 top-2 grid size-9 place-items-center rounded-full bg-black/60 text-white" aria-label="Close">
          <X className="size-5" />
        </button>
        {recording && <span className="absolute left-3 top-3 rounded-full bg-rose-600 px-2 py-0.5 font-mono text-xs font-bold text-white">● {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}</span>}
      </div>
      <div className="mx-auto mt-3 flex w-full max-w-2xl items-center justify-between gap-3 text-white">
        <p className="min-w-0 text-xs text-white/80">{mode === "video" ? t("camVideoHint", { tag }) : t("camPhotoHint")}</p>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" disabled={recording} onClick={() => setFacing((f) => (f === "environment" ? "user" : "environment"))} className="grid size-11 place-items-center rounded-full bg-white/15" aria-label="Switch camera">
            <RefreshCw className="size-5" />
          </button>
          {mode === "photo" ? (
            <button type="button" disabled={busy || Boolean(error)} onClick={snap} className="grid size-16 place-items-center rounded-full bg-white text-black ring-4 ring-white/40" aria-label={t("camTake")} data-demo="shutter">
              {busy ? "…" : <Camera className="size-7" />}
            </button>
          ) : recording ? (
            <button type="button" onClick={stopRec} className="grid size-16 place-items-center rounded-full bg-rose-600 ring-4 ring-white/40" aria-label="Stop" data-demo="rec-stop">
              <Square className="size-6 fill-white" />
            </button>
          ) : (
            <button type="button" disabled={busy || Boolean(error)} onClick={startRec} className="grid size-16 place-items-center rounded-full bg-white ring-4 ring-white/40" aria-label="Record" data-demo="rec-start">
              {busy ? <span className="text-black">…</span> : <Circle className="size-8 fill-rose-600 text-rose-600" />}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
