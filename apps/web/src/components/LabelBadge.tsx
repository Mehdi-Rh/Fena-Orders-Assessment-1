// Colours come from the server label (docs/design/status-labels.md).
const COLOURS: Record<string, string> = {
  amber: "bg-amber-bg text-amber-fg",
  blue: "bg-blue-bg text-blue-fg",
  green: "bg-[#ddf7ee] text-mint-dark",
  red: "bg-red-bg text-red-fg",
  grey: "bg-[#edefec] text-[#454d57]",
};

export function LabelBadge({ label }: { label: { text: string; colour: string } }) {
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full px-3 py-1 text-sm font-semibold ${COLOURS[label.colour] ?? COLOURS.grey}`}
    >
      {label.text}
    </span>
  );
}
