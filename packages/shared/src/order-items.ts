// T39h, design 06: the ITEMS column of My orders, e.g. "Oak desk ×2, +2 more" and "4 items".
// Lines arrive in the order the order page shows them (by product name).
export interface ItemLine {
  productName: string;
  quantity: number;
}

export interface ItemsSummary {
  itemCount: number; // sum of quantities
  itemsSummary: string; // first line "name ×qty", then ", +n more" for the other lines
}

export function summariseItems(lines: ItemLine[]): ItemsSummary {
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);
  const [first, ...rest] = lines;
  if (!first) return { itemCount, itemsSummary: "" };
  const more = rest.length > 0 ? `, +${rest.length} more` : "";
  return { itemCount, itemsSummary: `${first.productName} ×${first.quantity}${more}` };
}
