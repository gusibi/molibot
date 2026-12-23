export interface TelegramMediaGroupEntry<TCtx = unknown> {
  ctx: TCtx;
  messageId: number;
}

export class TelegramMediaGroupBuffer<TCtx = unknown> {
  private readonly groups = new Map<string, {
    entries: TelegramMediaGroupEntry<TCtx>[];
    timer: ReturnType<typeof setTimeout>;
  }>();

  constructor(
    private readonly delayMs = 450,
    private readonly onFlush: (entries: TelegramMediaGroupEntry<TCtx>[]) => Promise<void> | void
  ) {}

  add(groupKey: string, entry: TelegramMediaGroupEntry<TCtx>): void {
    const existing = this.groups.get(groupKey);
    if (existing) {
      existing.entries.push(entry);
      clearTimeout(existing.timer);
      existing.timer = this.scheduleFlush(groupKey);
      return;
    }

    this.groups.set(groupKey, {
      entries: [entry],
      timer: this.scheduleFlush(groupKey)
    });
  }

  private scheduleFlush(groupKey: string): ReturnType<typeof setTimeout> {
    return setTimeout(() => {
      const record = this.groups.get(groupKey);
      if (!record) return;
      this.groups.delete(groupKey);
      const sorted = [...record.entries].sort((a, b) => a.messageId - b.messageId);
      void Promise.resolve(this.onFlush(sorted));
    }, this.delayMs);
  }

  dispose(): void {
    for (const record of this.groups.values()) {
      clearTimeout(record.timer);
    }
    this.groups.clear();
  }
}
