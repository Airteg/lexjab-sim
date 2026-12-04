/** Parses user input that may use a decimal comma. Empty or invalid -> NaN. */
export function parseNumber(text: string): number {
  const t = text.trim().replace(',', '.');
  return t === '' ? Number.NaN : Number(t);
}
