/** Returns whether a value is an IANA time zone identifier this runtime understands. */
export function isValidTimeZone(value: string): boolean {
  if (value.length === 0 || value !== value.trim()) {
    return false;
  }

  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}
