import QRCode from "qrcode";
import { fail, ok } from "@/lib/http";
import { FlowError } from "@/lib/orders";
import { rateLimit } from "@/lib/ratelimit";
import { lookupCertificate } from "@/lib/trust";

export const dynamic = "force-dynamic";

// Public check of a partner's eKYC certificate: anyone (a customer at the door, another company hiring
// them) can scan the QR or type the id to see who they are, what was verified and any red flags.
// Only what is needed to trust the person is shown: no phone, no ID number, no payout details.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    rateLimit(req, "cert", 120);
    const cert = lookupCertificate((await params).id);
    if (!cert) throw new FlowError("No certificate with this id", 404);
    const origin = new URL(req.url).origin;
    const fwdHost = req.headers.get("x-forwarded-host");
    const base = fwdHost ? `${req.headers.get("x-forwarded-proto") ?? "https"}://${fwdHost}` : origin;
    const url = `${base}/id/${cert.certId}`;
    const qr = await QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: "#1f1a17", light: "#ffffff" } });
    return ok({ certificate: cert, url, qr });
  } catch (e) {
    return fail(e);
  }
}
