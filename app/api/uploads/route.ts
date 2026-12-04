import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { uploadsDir } from "@/lib/db";
import { currentAccount } from "@/lib/auth";
import { fail, ok } from "@/lib/http";
import { FlowError } from "@/lib/orders";
import { rateLimit } from "@/lib/ratelimit";
import { saveUpload } from "@/lib/snapshot";

const TYPES: Record<string, string> = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp" };
// Repair videos (recorded by the karigar on the phone camera).
const VIDEO_TYPES: Record<string, string> = { "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov" };
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_VIDEO_BYTES = 40 * 1024 * 1024;
/** Videos up to this size are also saved to Upstash so they survive a restart; larger ones stay on disk. */
const SNAPSHOT_VIDEO_BYTES = 3 * 1024 * 1024;

export async function POST(req: Request) {
  try {
    rateLimit(req, "upload", 60);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new FlowError("No file uploaded");
    const baseType = file.type.split(";")[0];
    const isVideo = Boolean(VIDEO_TYPES[baseType]);
    const ext = TYPES[baseType] ?? VIDEO_TYPES[baseType];
    if (!ext) throw new FlowError("Only JPEG, PNG or WebP images, or MP4 / WebM / MOV videos are accepted");
    if (isVideo && !currentAccount(req)) throw new FlowError("Sign in to upload a repair video", 401);
    if (file.size > (isVideo ? MAX_VIDEO_BYTES : MAX_BYTES)) throw new FlowError(isVideo ? "Video is larger than 40 MB. Record a shorter clip." : "Image is larger than 4 MB");
    // Opaque, unguessable id (128 bits) so a photo URL cannot be enumerated.
    const name = `${Date.now()}-${crypto.randomBytes(16).toString("hex")}${ext}`;
    const bytes = Buffer.from(await file.arrayBuffer());
    // Check the real file signature, not just the browser-supplied MIME type.
    const magic: Record<string, (b: Buffer) => boolean> = {
      ".jpg": (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
      ".png": (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      ".webp": (b) => b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP",
      ".mp4": (b) => b.subarray(4, 8).toString("latin1") === "ftyp",
      ".mov": (b) => b.subarray(4, 8).toString("latin1") === "ftyp" || ["moov", "wide", "mdat"].includes(b.subarray(4, 8).toString("latin1")),
      ".webm": (b) => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])),
    };
    if (bytes.length < 12 || !magic[ext](bytes)) throw new FlowError(isVideo ? "That file is not a valid video" : "That file is not a valid image");
    fs.writeFileSync(path.join(uploadsDir(), name), bytes);
    if (!isVideo || bytes.length <= SNAPSHOT_VIDEO_BYTES) await saveUpload(name, bytes);
    const res = ok({ file: name, url: `/api/uploads/${name}` });
    // A visitor without an account (Snap & Quote before sign-in) may view only the photos they uploaded.
    if (!currentAccount(req)) {
      const prev = (req.headers.get("cookie") ?? "").match(/(?:^|;\s*)sudhaar_up=([^;]*)/)?.[1] ?? "";
      const list = [...decodeURIComponent(prev).split(",").filter(Boolean), name].slice(-12).join(",");
      res.headers.append("Set-Cookie", `sudhaar_up=${encodeURIComponent(list)}; Path=/api/uploads; HttpOnly; SameSite=Lax; Max-Age=86400`);
    }
    return res;
  } catch (e) {
    return fail(e);
  }
}
