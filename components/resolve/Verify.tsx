"use client";

import { rupeesUsd } from "@/components/Inr";
import Link from "next/link";
import { useState } from "react";
import { CheckCircle2, Circle, Fingerprint, History, KeyRound, ScanSearch, ShieldCheck, Video } from "lucide-react";
import { api } from "@/components/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RepairVideo } from "@/components/VideoPicker";
import type { ClaimChecks, Complaint, Order } from "@/lib/types";
import { cn } from "@/lib/utils";

const when = (iso?: string) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : "");

/**
 * The order's own evidence, collected automatically during the repair: handover photos taken by the
 * Saathi in front of the customer, the karigar's before/after photos and repair video, and the OTP
 * handovers. Nobody has to upload these after the fact, so neither side can fake them later.
 */
export function OrderEvidence({ order: o }: { order: Order }) {
  const pics: [string, string | undefined, string | undefined][] = [
    ["Pickup handover", o.handover?.pickup?.file, o.handover?.pickup && `${when(o.handover.pickup.at)} · ${o.handover.pickup.by}`],
    ["Before (karigar)", o.beforePhoto, undefined],
    ["After (karigar)", o.afterPhoto, o.completionCheck ? `AI check: ${o.completionCheck.passed ? "passed" : "not passed"}` : undefined],
    ["Delivery handover", o.handover?.delivery?.file, o.handover?.delivery && `${when(o.handover.delivery.at)} · ${o.handover.delivery.by}`],
  ];
  const otpEvents = o.events.filter((e) => /OTP verified/i.test(e.message));
  return (
    <section className="paper space-y-3 rounded-2xl p-4" data-demo="order-evidence">
      <h2 className="flex items-center gap-2 font-bold">
        <ScanSearch className="size-4 text-primary" /> Evidence from the order
      </h2>
      <p className="text-xs text-muted-foreground">Recorded automatically while the item was with Sudhaar, so it can be compared side by side.</p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {pics.map(([label, file, sub]) => (
          <figure key={label} className="space-y-1">
            {file ? (
              <a href={`/api/uploads/${file}`} target="_blank" rel="noreferrer">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/api/uploads/${file}`} alt={label} className="aspect-square w-full rounded-xl object-cover ring-1 ring-border" />
              </a>
            ) : (
              <div className="grid aspect-square w-full place-items-center rounded-xl bg-muted/50 text-[11px] text-muted-foreground ring-1 ring-border">No photo</div>
            )}
            <figcaption className="text-[11px] leading-tight">
              <b>{label}</b>
              {sub && <span className="block text-muted-foreground">{sub}</span>}
            </figcaption>
          </figure>
        ))}
      </div>
      {o.repairVideo ? (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 text-sm font-semibold">
            <Video className="size-4 text-violet-600" /> Repair video
          </p>
          <RepairVideo video={o.repairVideo} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">No repair video on this order.</p>
      )}
      {otpEvents.length > 0 && (
        <ul className="space-y-1 text-xs">
          {otpEvents.map((e) => (
            <li key={e.at + e.message} className="flex items-start gap-1.5">
              <KeyRound className="mt-0.5 size-3.5 shrink-0 text-teal" /> <span className="text-muted-foreground">{when(e.at)}</span> {e.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export type ClaimHistory = {
  customer: { orders: number; claims: number; rejected: number };
  karigar: { orders: number; claims: number; flags: number; certId: string };
  saathi: { orders: number; flags: number; certId: string };
};

const CHECKS: [keyof ClaimChecks, string][] = [
  ["handoverPhotos", "Handover photos compared (pickup vs delivery)"],
  ["repairVideo", "Repair video watched"],
  ["customerEvidence", "Customer's photos / video checked"],
  ["videoCall", "Video call with the customer"],
  ["inspection", "Second-karigar inspection"],
  ["history", "Customer and partner history checked"],
];

/** The team's verification: is the claim genuine, and whose fault is it? Then the Protect / red-flag decision. */
export function VerifyPanel({
  claim: c,
  order: o,
  history,
  inspectors = [],
  remarks,
  onDone,
}: {
  claim: Complaint;
  order: Order;
  history?: ClaimHistory;
  inspectors?: { id: string; shop: string }[];
  remarks: string;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [finding, setFinding] = useState("");
  const [inspector, setInspector] = useState(inspectors[0]?.id ?? "");
  const [fault, setFault] = useState<"" | "karigar" | "saathi">("");
  const open = !c.resolution;
  const done = CHECKS.filter(([k]) => c.checks?.[k]).length;
  async function act(body: object) {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/claims/${c.id}`, body);
      onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 rounded-xl bg-muted/50 p-3" data-demo="verify-panel">
      <p className="flex items-center justify-between text-xs font-semibold">
        <span className="flex items-center gap-1.5">
          <ShieldCheck className="size-4 text-teal" /> Verify the claim
        </span>
        <span className={cn("rounded-full px-2 py-0.5", done >= 2 ? "bg-teal/15 text-teal" : "bg-marigold/20 text-gold")}>{done}/6 checks</span>
      </p>
      <ul className="space-y-1">
        {CHECKS.map(([k, label]) => {
          const on = Boolean(c.checks?.[k]);
          return (
            <li key={k}>
              <button type="button" disabled={busy || !open} onClick={() => act({ action: "check", key: k, value: !on })} className="flex w-full items-center gap-2 rounded-lg px-1 py-0.5 text-left text-xs hover:bg-card" data-demo={`check-${k}`}>
                {on ? <CheckCircle2 className="size-4 text-teal" /> : <Circle className="size-4 text-muted-foreground" />} {label}
              </button>
            </li>
          );
        })}
      </ul>
      {open && (
        <div className="flex flex-wrap gap-2">
          {c.videoCall ? (
            <a href={c.videoCall.room} target="_blank" rel="noreferrer" className="text-xs font-semibold text-primary underline">
              Join video call
            </a>
          ) : (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "video_call" })} data-demo="video-call">
              <Video /> Video call customer
            </Button>
          )}
        </div>
      )}
      <div className="space-y-1.5 text-xs">
        <p className="font-semibold">Second-karigar inspection</p>
        {c.inspection ? (
          <>
            <p className="text-muted-foreground">
              {c.inspection.shop} · requested {when(c.inspection.at)}
            </p>
            {c.inspection.finding ? (
              <p className="rounded-lg bg-card p-2">{c.inspection.finding}</p>
            ) : (
              open && (
                <div className="flex gap-2">
                  <Input className="h-8 text-xs" value={finding} onChange={(e) => setFinding(e.target.value)} placeholder="What the inspecting karigar found" />
                  <Button size="sm" disabled={busy || finding.trim().length < 5} onClick={() => act({ action: "inspection", finding })}>
                    Save
                  </Button>
                </div>
              )
            )}
          </>
        ) : open && inspectors.length ? (
          <div className="flex gap-2">
            <select className="h-8 w-full rounded-lg border border-border bg-card px-2 text-xs" value={inspector} onChange={(e) => setInspector(e.target.value)}>
              {inspectors.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.shop}
                </option>
              ))}
            </select>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "inspection", karigarId: inspector })}>
              Ask
            </Button>
          </div>
        ) : (
          <p className="text-muted-foreground">{open ? "No other karigar with this skill nearby." : "Not used."}</p>
        )}
      </div>
      {history && (
        <div className="space-y-1 text-xs" data-demo="claim-history">
          <p className="flex items-center gap-1.5 font-semibold">
            <History className="size-3.5" /> History
          </p>
          <p>
            Customer: {history.customer.orders} orders, {history.customer.claims} other claims{history.customer.rejected ? `, ${history.customer.rejected} rejected` : ""}
          </p>
          <p>
            Karigar: {history.karigar.orders} orders, {history.karigar.claims} claims,{" "}
            <span className={history.karigar.flags ? "font-semibold text-destructive" : ""}>{history.karigar.flags} red flags</span> ·{" "}
            <Link href={`/id/${history.karigar.certId}`} className="inline-flex items-center gap-0.5 text-primary underline">
              <Fingerprint className="size-3" /> {history.karigar.certId}
            </Link>
          </p>
          {o.mode === "pickup" && (
            <p>
              Saathi: {history.saathi.orders} trips,{" "}
              <span className={history.saathi.flags ? "font-semibold text-destructive" : ""}>{history.saathi.flags} red flags</span> ·{" "}
              <Link href={`/id/${history.saathi.certId}`} className="inline-flex items-center gap-0.5 text-primary underline">
                <Fingerprint className="size-3" /> {history.saathi.certId}
              </Link>
            </p>
          )}
        </div>
      )}
      {open && (
        <div className="space-y-2 border-t border-border pt-2">
          <label className="block space-y-1 text-xs font-semibold">
            Fault proven against (adds a red flag to their eKYC certificate)
            <select className="h-8 w-full rounded-lg border border-border bg-card px-2 text-xs" value={fault} onChange={(e) => setFault(e.target.value as typeof fault)} data-demo="fault-select">
              <option value="">Nobody / not proven</option>
              <option value="karigar">The karigar</option>
              {o.mode === "pickup" && <option value="saathi">The Repair Saathi</option>}
            </select>
          </label>
          {o.protect && (
            <Button size="sm" className="w-full bg-teal text-white hover:bg-teal/90" disabled={busy} onClick={() => act({ action: "decide", decision: "protect", amount: o.protect!.cover, remarks, provenAgainst: fault || undefined })} data-demo="protect-payout">
              <ShieldCheck /> Sudhaar Protect: pay item value {rupeesUsd(o.protect.cover)}
            </Button>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ action: "decide", decision: "re_repair", remarks, provenAgainst: fault || undefined })}>
              Free re-repair
            </Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => act({ action: "decide", decision: "rejected", remarks })}>
              Not genuine: close
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">A red flag needs at least two checks and written remarks. The partner sees it, and so does anyone who checks their certificate.</p>
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
