// eKYC certificate ids, shared by the server and the pages (no Node-only imports).
// Every karigar and Saathi gets one certificate id after eKYC. It is the same id wherever they work,
// so a red flag proven here follows them to the next platform that checks the certificate.

export type CertRole = "karigar" | "saathi";

/** FNV-1a: a short, stable fingerprint of the partner id (not a secret, just a lookup code). */
function fnv(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Certificate id, e.g. SKC-K-7Q4M2X. K = karigar, S = Repair Saathi. */
export function certIdFor(role: CertRole, partnerId: string) {
  const n = fnv(`sudhaar-ekyc:${role}:${partnerId}`);
  const code = n.toString(36).toUpperCase().padStart(7, "0").slice(-6);
  return `SKC-${role === "karigar" ? "K" : "S"}-${code}`;
}

export const certHref = (role: CertRole, partnerId: string) => `/id/${certIdFor(role, partnerId)}`;
