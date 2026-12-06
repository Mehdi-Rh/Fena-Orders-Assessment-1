// F25: the one state table. Every status change calls assertMove() first.
// Status only moves forward; anything not listed here is refused.

export type Entity = "order" | "attempt" | "refund";

const MOVES: Record<Entity, Record<string, readonly string[]>> = {
  order: {
    pending: ["processing", "expired", "cancelled"],
    // A08: the customer may cancel while the bank is slow; a late payment is then refunded.
    processing: ["paid", "failed", "expired", "cancelled"],
    paid: [],
    failed: [],
    expired: [],
    cancelled: [],
  },
  attempt: {
    initiated: ["pending", "completed", "failed"],
    pending: ["completed", "failed"],
    completed: [],
    failed: [],
  },
  refund: {
    requested: ["processing"],
    processing: ["refunded", "failed"],
    refunded: [],
    failed: [],
  },
};

export function canMove(entity: Entity, from: string, to: string): boolean {
  return MOVES[entity][from]?.includes(to) ?? false;
}

export function assertMove(entity: Entity, from: string, to: string): void {
  if (!canMove(entity, from, to)) {
    throw new Error(`Invalid ${entity} status move: ${from} -> ${to}`);
  }
}

export function isFinalStatus(entity: Entity, status: string): boolean {
  return MOVES[entity][status]?.length === 0;
}
