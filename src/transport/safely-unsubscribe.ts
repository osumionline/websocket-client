export default function safelyUnsubscribe(unsubscribe: (() => void) | undefined): void {
  try {
    unsubscribe?.();
  } catch {
    // Cleanup failures must not prevent logical connection invalidation.
  }
}
