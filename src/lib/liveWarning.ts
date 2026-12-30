export const warningKey = "ritwich.liveWarning";

export function readLiveWarning(read: (key: string) => string | null): boolean {
  try {
    return read(warningKey) !== "false";
  } catch {
    return true;
  }
}

export function livePlan(warn: boolean, restore: boolean, thread?: string) {
  return { confirm: warn, capture: restore && !thread };
}
