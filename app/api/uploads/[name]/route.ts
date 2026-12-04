import fs from "node:fs";
import path from "node:path";
import { currentAccount } from "@/lib/auth";
import { uploadsDir } from "@/lib/db";
import { loadUpload } from "@/lib/snapshot";

const MIME: Record<string, string> = { ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime" };

export async function GET(req: Request, { params }: { params: Promise<{ name: string }> }) {
  const name = path.basename((await params).name);
  // Repair photos are private: signed-in accounts, or the anonymous visitor who uploaded this file.
  const mine = decodeURIComponent((req.headers.get("cookie") ?? "").match(/(?:^|;\s*)sudhaar_up=([^;]*)/)?.[1] ?? "").split(",");
  const seeded = !/^\d{10,}-[0-9a-f]+\./.test(name); // bundled demo images (synthetic) stay public
  if (!seeded && !currentAccount(req) && !mine.includes(name)) return new Response("Sign in to view this photo", { status: 401 });
  const full = path.join(uploadsDir(), name);
  if (!fs.existsSync(full)) {
    // After a restart the disk is empty: fetch the photo back from the saved copy (lib/snapshot.ts).
    const saved = /^[\w-]+\.(jpg|png|webp|mp4|webm|mov)$/.test(name) ? await loadUpload(name) : null;
    if (!saved) return new Response("Not found", { status: 404 });
    fs.writeFileSync(full, saved);
  }
  const headers = { "Content-Type": MIME[path.extname(name)] ?? "application/octet-stream", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff", "Accept-Ranges": "bytes" };
  const bytes = fs.readFileSync(full);
  // Videos are played with seeking, so answer byte-range requests (Safari needs them to play at all).
  const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    const size = bytes.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    return new Response(bytes.subarray(start, end + 1), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) } });
  }
  return new Response(bytes, { headers: { ...headers, "Content-Length": String(bytes.length) } });
}
