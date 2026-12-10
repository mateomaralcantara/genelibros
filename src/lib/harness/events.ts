export type HarnessEvent = { seq: number; ts: string; type: string; jobId?: string; data: Record<string, unknown> };

/** Registro de eventos append-only (auditoría). Serializable a JSONL. */
export class EventLog {
  private readonly items: HarnessEvent[] = [];
  private readonly now: () => Date;
  constructor(now: () => Date = () => new Date()) {
    this.now = now;
  }
  append(type: string, data: Record<string, unknown> = {}, jobId?: string): HarnessEvent {
    const ev = Object.freeze({ seq: this.items.length + 1, ts: this.now().toISOString(), type, jobId, data: Object.freeze({ ...data }) }) as HarnessEvent;
    this.items.push(ev);
    return ev;
  }
  all(): readonly HarnessEvent[] { return this.items; }
  forJob(jobId: string) { return this.items.filter((e) => e.jobId === jobId); }
  ofType(type: string) { return this.items.filter((e) => e.type === type); }
  toJsonl() { return this.items.map((e) => JSON.stringify(e)).join("\n"); }
  static fromJsonl(text: string): EventLog {
    const log = new EventLog();
    for (const line of text.split("\n").filter(Boolean)) log.items.push(JSON.parse(line));
    return log;
  }
}
