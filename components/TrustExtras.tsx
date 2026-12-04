"use client";

import Link from "next/link";
import { Camera, Fingerprint, ShieldCheck, Video } from "lucide-react";
import { rupees } from "@/components/Inr";
import { useLang } from "@/components/LanguageProvider";
import { Card, CardContent } from "@/components/ui/card";
import { RepairVideo } from "@/components/VideoPicker";
import { certIdFor } from "@/lib/cert";
import type { HandoverPhoto, Order } from "@/lib/types";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

/** Sudhaar Protect: the item is insured for its full value while Sudhaar has it. */
export function ProtectCard({ order }: { order: Order }) {
  const { t } = useLang();
  if (!order.protect) return null;
  const withUs = ["authorized", "picked_up", "at_karigar", "repairing", "repaired", "out_for_delivery"].includes(order.status);
  const claimed = order.complaints.find((c) => c.resolution?.action === "protect");
  return (
    <Card className="bg-gradient-to-br from-teal/10 via-card to-card" data-demo="protect-card">
      <CardContent className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-bold">
            <ShieldCheck className="size-4 text-teal" /> Sudhaar Protect
          </h2>
          <span className="rounded-full bg-teal/15 px-2.5 py-0.5 text-xs font-semibold text-teal">{claimed ? t("prPaid") : withUs ? t("prActive") : t("prDone")}</span>
        </div>
        <p className="text-2xl font-bold">{rupees(order.protect.cover)}</p>
        <p className="text-sm text-muted-foreground">{t("prBody")}</p>
        <p className="text-xs text-muted-foreground">{t("prHow", { premium: rupees(order.protect.premium) })}</p>
        {claimed?.resolution?.amount ? <p className="rounded-xl bg-teal/10 p-2 text-xs font-semibold text-teal">{t("prPaidOut", { amount: rupees(claimed.resolution.amount) })}</p> : null}
      </CardContent>
    </Card>
  );
}

/** Handover photos (Saathi, in front of the customer) and the karigar's repair video. */
export function ProofCard({ order }: { order: Order }) {
  const { t } = useLang();
  const h = order.handover;
  if (!h?.pickup && !h?.delivery && !order.repairVideo) return null;
  return (
    <Card data-demo="proof-card">
      <CardContent className="space-y-3">
        <h2 className="flex items-center gap-2 font-bold">
          <Camera className="size-4 text-primary" /> {t("pfTitle")}
        </h2>
        <p className="text-xs text-muted-foreground">{t("pfBody")}</p>
        <div className="grid grid-cols-2 gap-3">
          <Handover label={t("pfPickup")} photo={h?.pickup} />
          <Handover label={t("pfDelivery")} photo={h?.delivery} />
        </div>
        {order.repairVideo && (
          <div className="space-y-1" data-demo="repair-video-view">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Video className="size-4 text-violet-600" /> {t("rvTitle")}
            </p>
            <RepairVideo video={order.repairVideo} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Handover({ label, photo }: { label: string; photo?: HandoverPhoto }) {
  const { t } = useLang();
  return (
    <figure>
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/uploads/${photo.file}`} alt={label} className="aspect-[4/3] w-full rounded-2xl object-cover ring-1 ring-border" />
      ) : (
        <div className="grid aspect-[4/3] w-full place-items-center rounded-2xl bg-muted/50 text-xs text-muted-foreground ring-1 ring-border">{t("pfLater")}</div>
      )}
      <figcaption className="mt-1 text-xs text-muted-foreground">
        <b className="text-foreground">{label}</b>
        {photo ? ` · ${when(photo.at)} · ${photo.by}` : ""}
      </figcaption>
    </figure>
  );
}

/** The eKYC certificates of the people handling this order. */
export function CertChips({ karigar, saathi, showSaathi = true }: { karigar?: { id: string; name: string }; saathi?: { id: string; name: string }; showSaathi?: boolean }) {
  const { t } = useLang();
  const items = [karigar && { role: "karigar" as const, ...karigar }, showSaathi && saathi && { role: "saathi" as const, ...saathi }].filter(Boolean) as { role: "karigar" | "saathi"; id: string; name: string }[];
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-2" data-demo="cert-chips">
      {items.map((p) => (
        <Link
          key={p.role}
          href={`/id/${certIdFor(p.role, p.id)}`}
          className="inline-flex items-center gap-1.5 rounded-full bg-teal/10 px-3 py-1 text-xs font-semibold text-teal ring-1 ring-teal/30 hover:bg-teal/20"
        >
          <Fingerprint className="size-3.5" /> {p.name.split(" ")[0]} · {p.role === "karigar" ? t("certKarigar") : t("certSaathi")} · eKYC
        </Link>
      ))}
    </div>
  );
}
