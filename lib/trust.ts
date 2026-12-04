import { certIdFor, type CertRole } from "./cert";
import { readDB } from "./db";
import type { DB, KarigarApplication, Order } from "./types";

// Trust features: the eKYC certificate every partner carries, its red flags, and the Sudhaar Protect fund.

export interface RedFlag {
  at: string;
  claimId: string;
  orderId: string;
  issue: string;
  remarks?: string;
}

export interface Certificate {
  certId: string;
  role: CertRole;
  partnerId: string;
  name: string;
  shop?: string;
  craft?: string;
  area?: string;
  avatarColor?: string;
  yearsExperience?: number;
  rating: number;
  jobsDone: number;
  issuedAt: string;
  /** What was checked before the certificate was issued. */
  checks: { label: string; done: boolean }[];
  /** The ID type shown at eKYC. Sudhaar never stores the ID number. */
  idType: string;
  standing: "good" | "red_flag";
  flags: RedFlag[];
  /** Claims raised on this partner's jobs, and how many were proven against them. */
  claims: { total: number; proven: number };
  /** eKYC in this prototype is done by the Sudhaar team; a licensed eKYC provider (DigiLocker / Aadhaar KUA) does it in the pilot. */
  method: string;
}

const ID_LABEL: Record<KarigarApplication["idType"], string> = { aadhaar: "Aadhaar", voter: "Voter ID", driving: "Driving licence", pan: "PAN", none: "In-person check" };

function partnerOrders(db: DB, role: CertRole, id: string): Order[] {
  return db.orders.filter((o) => (role === "saathi" ? o.saathiId === id : o.karigarId === id || o.jobs?.some((j) => j.karigarId === id)));
}

/** Red flags: Resolve Hub claims the Sudhaar team decided were this partner's fault. */
export function redFlags(db: DB, role: CertRole, id: string): RedFlag[] {
  return partnerOrders(db, role, id)
    .flatMap((o) =>
      o.complaints
        .filter((c) => c.resolution?.provenAgainst === role)
        .map((c) => ({ at: c.resolution!.at, claimId: c.id, orderId: o.id, issue: c.issue.replaceAll("_", " "), remarks: c.resolution?.remarks })),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
}

export function certificateFor(role: CertRole, partnerId: string, db: DB = readDB()): Certificate | null {
  const app = db.applications.find((a) => (role === "karigar" ? a.karigarId === partnerId : a.saathiId === partnerId));
  const orders = partnerOrders(db, role, partnerId);
  const flags = redFlags(db, role, partnerId);
  const claims = { total: orders.reduce((s, o) => s + o.complaints.length, 0), proven: flags.length };
  const checksFrom = (labels: [string, keyof KarigarApplication["checks"]][]) => labels.map(([label, key]) => ({ label, done: app ? Boolean(app.checks[key]) : true }));
  const base = {
    certId: certIdFor(role, partnerId),
    role,
    partnerId,
    idType: app ? ID_LABEL[app.idType] : "Aadhaar",
    standing: flags.length ? ("red_flag" as const) : ("good" as const),
    flags,
    claims,
    method: "eKYC by the Sudhaar team (prototype). In the pilot: a licensed eKYC provider (DigiLocker / Aadhaar).",
    issuedAt: app?.decidedAt ?? "2026-11-01T10:00:00.000Z",
  };
  if (role === "karigar") {
    const k = db.karigars.find((x) => x.id === partnerId);
    if (!k) return null;
    const delivered = orders.filter((o) => o.status === "paid_out" || o.status === "delivered").length;
    return {
      ...base,
      name: k.name,
      shop: k.shop,
      craft: k.craft,
      area: k.area,
      avatarColor: k.avatarColor,
      yearsExperience: k.yearsExperience,
      rating: k.rating,
      jobsDone: (k.jobsDone ?? 0) + delivered,
      checks: checksFrom([
        ["Government ID verified (eKYC)", "idVerified"],
        ["Shop visited", "shopVisited"],
        ["Trial repair passed", "trialRepair"],
      ]),
    };
  }
  const s = db.saathis.find((x) => x.id === partnerId);
  if (!s) return null;
  return {
    ...base,
    name: s.name,
    area: s.area,
    rating: s.rating,
    jobsDone: orders.filter((o) => o.status === "paid_out" || o.status === "delivered").length,
    checks: checksFrom([
      ["Government ID verified (eKYC)", "idVerified"],
      ["OTP and photo handover training", "trained"],
      ["Trial trip done", "trialTrip"],
    ]),
  };
}

/** Find a certificate by its id (karigars and Saathis). */
export function lookupCertificate(certId: string): Certificate | null {
  const db = readDB();
  const id = certId.trim().toUpperCase();
  for (const k of db.karigars) if (certIdFor("karigar", k.id) === id) return certificateFor("karigar", k.id, db);
  for (const s of db.saathis) if (certIdFor("saathi", s.id) === id) return certificateFor("saathi", s.id, db);
  return null;
}

/** Sudhaar's starting reserve for the Protect fund (USD, ~₹8,500), so early claims are paid before premiums build up. */
export const PROTECT_RESERVE_USD = 100;

/** Sudhaar Protect: starting reserve + premiums collected on paid orders, minus item-value payouts. */
export function protectFund(db: DB = readDB()) {
  let collected = 0;
  let paid = 0;
  let claims = 0;
  let covered = 0;
  for (const o of db.orders) {
    if (o.paypal.captureId && o.split.protect) collected += o.split.protect;
    if (o.protect && ["authorized", "picked_up", "at_karigar", "repairing", "repaired", "out_for_delivery"].includes(o.status)) covered += o.protect.cover;
    for (const c of o.complaints)
      if (c.resolution?.action === "protect") {
        paid += c.resolution.amount ?? 0;
        claims++;
      }
  }
  const r = (n: number) => Math.round(n * 100) / 100;
  return { reserve: PROTECT_RESERVE_USD, collected: r(collected), paid: r(paid), balance: r(PROTECT_RESERVE_USD + collected - paid), claims, coveredNow: r(covered) };
}
