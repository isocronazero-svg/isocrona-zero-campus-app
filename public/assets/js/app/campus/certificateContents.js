export function parseCertificateContents(text, { stripListPrefixes = true } = {}) {
  return String(text || "")
    .split(/\r?\n/)
    .map(line => line.trim())
    .map(line => stripListPrefixes ? line.replace(/^(?:[-–—•*]|\d+[.)º°])\s+/u, "") : line)
    .filter(Boolean);
}
