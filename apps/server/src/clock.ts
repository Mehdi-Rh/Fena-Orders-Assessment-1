// All business code asks the clock for the time (CLAUDE.md rule 4), so tests can control it.
export interface Clock {
  now(): Date;
}

export const realClock: Clock = {
  now: () => new Date(),
};

export class FakeClock implements Clock {
  private current: Date;

  constructor(start: Date = new Date("2026-01-01T12:00:00Z")) {
    this.current = start;
  }

  now(): Date {
    return new Date(this.current.getTime());
  }

  advanceSeconds(seconds: number): void {
    this.current = new Date(this.current.getTime() + seconds * 1000);
  }

  set(time: Date): void {
    this.current = time;
  }
}
