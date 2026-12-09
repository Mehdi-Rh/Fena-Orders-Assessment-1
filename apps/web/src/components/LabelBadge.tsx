// Status pill with a dot (Main.png "Status badges"). Text and colour come from the server label
// (docs/for-ai/design/status-labels.md); the text is always there, so colour is never the only signal.
const COLOURS: Record<string, string> = {
  amber: "bg-amber-bg text-amber-fg",
  blue: "bg-blue-bg text-blue-fg",
  green: "bg-green-bg text-mint-dark",
  red: "bg-red-bg text-red-fg",
  grey: "bg-grey-bg text-grey-fg",
};

export function LabelBadge({ label }: { label: { text: string; colour: string } }) {
  return (
    <span
      className={`inline-flex h-7 w-fit items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold whitespace-nowrap ${COLOURS[label.colour] ?? COLOURS.grey}`}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      {label.text}
    </span>
  );
}
