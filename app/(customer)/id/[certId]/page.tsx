"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { AlertTriangle, BadgeCheck, CheckCircle2, CircleDashed, Fingerprint, ShieldAlert, ShieldCheck, Star } from "lucide-react";
import { api } from "@/components/api";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import { useLang } from "@/components/LanguageProvider";
import type { Certificate } from "@/lib/trust";
import { cn } from "@/lib/utils";

/**
 * The eKYC certificate: one id a karigar or Repair Saathi carries to every job and every platform.
 * Scan the QR (or open the link) to see who they are, what was verified, and any red flags.
 */
export default function CertificatePage({ params }: { params: Promise<{ certId: string }> }) {
  const { certId } = use(params);
  const { t } = useLang();
  const [data, setData] = useState<{ certificate: Certificate; url: string; qr: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ certificate: Certificate; url: string; qr: string }>(`/api/certificates/${encodeURIComponent(certId)}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [certId]);

  if (error) return <Card className="mx-auto max-w-xl p-6 text-destructive">{error}</Card>;
  if (!data) return <Card className="mx-auto h-96 max-w-xl animate-pulse" />;
  const c = data.certificate;
  const good = c.standing === "good";
  const issued = new Date(c.issuedAt).toLocaleDateString("en-IN", { dateStyle: "medium" });

  return (
    <div className="mx-auto max-w-2xl space-y-4" data-demo="ekyc-cert">
      <Card className="relative overflow-hidden">
        <div className={cn("flex items-center justify-between gap-3 px-5 py-3 text-sm font-semibold text-white", good ? "bg-teal" : "bg-destructive")}>
          <span className="flex items-center gap-2">
            <Fingerprint className="size-4" /> {t("certTitle")}
          </span>
          <span className="font-mono tracking-wider">{c.certId}</span>
        </div>
        <CardContent className="grid gap-5 pt-5 sm:grid-cols-[1fr_auto]">
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Avatar name={c.name} color={c.avatarColor} className="size-14 text-lg" />
              <div className="min-w-0">
                <p className="text-xl font-bold">{c.name}</p>
                <p className="text-sm text-muted-foreground">
                  {c.role === "karigar" ? t("certKarigar") : t("certSaathi")}
                  {c.shop ? ` · ${c.shop}` : ""}
                  {c.area ? ` · ${c.area}` : ""}
                </p>
              </div>
            </div>
            <div className={cn("flex items-center gap-2 rounded-2xl p-3 text-sm font-semibold", good ? "bg-teal/10 text-teal" : "bg-destructive/10 text-destructive")} data-demo="cert-standing">
              {good ? <ShieldCheck className="size-5" /> : <ShieldAlert className="size-5" />}
              {good ? t("certGood") : t("certRedFlag", { n: c.flags.length })}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <Stat v={`★ ${c.rating}`} l={t("certRating")} />
              <Stat v={String(c.jobsDone)} l={t("certJobs")} />
              <Stat v={`${c.claims.proven}/${c.claims.total}`} l={t("certClaims")} />
            </div>
          </div>
          <div className="flex flex-col items-center gap-1">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={data.qr} alt="QR code of this certificate" className="size-36 rounded-xl ring-1 ring-border" />
            <p className="text-[11px] text-muted-foreground">{t("certScan")}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2">
          <h2 className="flex items-center gap-2 font-bold">
            <BadgeCheck className="size-4 text-teal" /> {t("certVerified")}
          </h2>
          <ul className="space-y-1.5 text-sm">
            {c.checks.map((x) => (
              <li key={x.label} className="flex items-center gap-2">
                {x.done ? <CheckCircle2 className="size-4 text-teal" /> : <CircleDashed className="size-4 text-muted-foreground" />} {x.label}
                {x.label.includes("eKYC") && <span className="text-xs text-muted-foreground">({c.idType}, {t("certNoNumber")})</span>}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            {t("certIssued", { date: issued })} · {c.method}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-2">
          <h2 className="flex items-center gap-2 font-bold">
            <AlertTriangle className={cn("size-4", good ? "text-muted-foreground" : "text-destructive")} /> {t("certFlags")}
          </h2>
          {c.flags.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("certNoFlags")}</p>
          ) : (
            <ul className="space-y-2">
              {c.flags.map((f) => (
                <li key={f.claimId} className="rounded-xl bg-destructive/10 p-3 text-sm">
                  <p className="font-semibold text-destructive">
                    {f.issue} · {new Date(f.at).toLocaleDateString("en-IN", { dateStyle: "medium" })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("certFlagFrom", { claim: f.claimId })}
                    {f.remarks ? ` ${f.remarks}` : ""}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">{t("certWhy")}</p>
        </CardContent>
      </Card>
      {c.role === "karigar" && (
        <Link href={`/karigars/${c.partnerId}`} className="block text-center text-sm font-semibold text-primary underline">
          {t("certProfile")}
        </Link>
      )}
    </div>
  );
}

function Stat({ v, l }: { v: string; l: string }) {
  return (
    <div className="rounded-xl bg-muted/50 p-2 ring-1 ring-border">
      <p className="text-base font-bold">{v.startsWith("★") ? <span className="inline-flex items-center gap-1"><Star className="size-3.5 fill-gold text-gold" />{v.slice(2)}</span> : v}</p>
      <p className="text-muted-foreground">{l}</p>
    </div>
  );
}
