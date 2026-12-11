/** The message to show for a failure, or `fallback` when the failure carries none. */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}
