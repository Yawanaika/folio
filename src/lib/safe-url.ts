const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

/**
 * Validates an absolute http(s):// URL and rejects control characters.
 */
export function isSafeHttpUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value || CONTROL_CHAR_RE.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Validates either a safe root-relative path (rejecting protocol-relative `//`
 * and backslash open-redirect `/\`) or an absolute http(s):// URL.
 */
export function isSafeInternalOrHttpUrl(raw: string): boolean {
  const value = raw.trim();
  if (!value || CONTROL_CHAR_RE.test(value)) return false;
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.startsWith("/\\");
  }
  return isSafeHttpUrl(value);
}
