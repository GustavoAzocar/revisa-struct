import { validReferenceRegion } from "./finding-references.js";

export async function identifyComparedPdf(bytes) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function validComparisonEvidence(evidence) {
  return typeof evidence?.name === "string" && Boolean(evidence.name.trim()) &&
    typeof evidence.sha256 === "string" && /^[0-9a-f]{64}$/.test(evidence.sha256) &&
    Number.isSafeInteger(evidence.page) && evidence.page >= 1 &&
    (evidence.region === null || validReferenceRegion(evidence.region));
}
