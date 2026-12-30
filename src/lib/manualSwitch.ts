export async function traySwitch(
  desktop: () => Promise<boolean>,
  switchWhenClosed: () => Promise<void>,
  requestConfirmation: () => Promise<void>,
  isRunningError: (error: unknown) => boolean,
): Promise<void> {
  // If detection fails, let the main window check again before any write.
  if (await desktop().catch(() => true)) return requestConfirmation();
  try {
    await switchWhenClosed();
  } catch (error) {
    if (!isRunningError(error)) throw error;
    await requestConfirmation();
  }
}

export function manualMode(live: boolean, source: string | undefined, target: string, running: boolean) {
  if (running && live && source && source !== target) return "live";
  return running ? "classic" : "direct";
}
