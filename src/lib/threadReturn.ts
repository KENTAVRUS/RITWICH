/** Only accept local thread links. Never forward a pasted URI or its options to the shell. */
export function localThreadId(text: string): string | undefined {
  return /^codex:\/\/threads\/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})\/?(?:\?hostId=local)?$/i
    .exec(text.trim())?.[1]?.toLowerCase();
}

export async function restoreThread(
  stable: boolean,
  id: string | undefined,
  open: (id: string) => Promise<void>,
): Promise<"none" | "requested" | "failed"> {
  if (!stable || !id) return "none";
  try {
    await open(id);
    return "requested";
  } catch {
    // A shell error must never turn a completed switch into a failed switch.
    return "failed";
  }
}

export async function detectThread(capture: () => Promise<string | null>, report?: (message: string) => void): Promise<string | undefined> {
  try {
    const link = await capture();
    const id = link ? localThreadId(link) : undefined;
    if (!id) report?.(invalidLinkMessage(link || ""));
    return id;
  } catch (reason) {
    report?.(captureMessage(reason));
    return undefined;
  }
}

export function invalidLinkMessage(link: string) {
  return captureMessage(/^(?:https:\/\/chatgpt\.com\/|chatgpt:\/\/)/i.test(link.trim()) ? "cloud" : "link");
}

function captureMessage(reason: unknown): string {
  switch (reason) {
    case "server": return "Сервер Codex ещё не готов.";
    case "window": return "Окно Codex не найдено.";
    case "multiple": return "Открыто несколько окон Codex. Выведи нужное на передний план или вставь ссылку.";
    case "owner": return "Открой на переднем плане Codex или RITWICH.";
    case "cloud": return "Ссылка ChatGPT не подтверждает локальный чат. Нужна ссылка codex://threads/…";
    case "focus": return "Не удалось активировать Codex. Разверни окно и повтори.";
    case "keys": return "Отпусти клавиши и повтори.";
    case "shortcut": return "Windows не передала сочетание клавиш в Codex.";
    case "busy": return "Буфер обмена занят.";
    case "format": return "В буфере обмена сложные данные. Скопируй обычный текст или вставь ссылку.";
    case "changed": return "Буфер обмена изменился во время проверки.";
    case "link": return "Codex не вернул ссылку на локальный чат.";
    case "timeout": return "Codex не ответил на Ctrl+Alt+L. Проверь сочетание клавиш.";
    default: return "Не удалось запросить ссылку у Codex.";
  }
}
