// T39c: the coloured tile with a line icon on product and order rows (design 02, 03, 04).
// Colour by category: mint = furniture, blue = electronics, grey = other or not buyable.
// Icon by product id; an unknown id falls back to its category icon. Plain inline SVG, no library.

const PATHS: Record<string, string[]> = {
  "desk-oak": ["M3 8h18", "M5 8v12M19 8v12", "M14 8v6h5"],
  "chair-ergo": ["M7 4h10v8H7z", "M6 12h12", "M12 12v5", "M8 20l4-3 4 3"],
  "shelf-pine": ["M5 3h14v18H5z", "M5 9h14M5 15h14"],
  "lamp-led": ["M9 21h6", "M12 21v-8", "M7 4l10 3-3 6H8z"],
  "monitor-27": ["M3 4h18v12H3z", "M9 20h6", "M12 16v4"],
  "keyboard-mech": ["M2 7h20v10H2z", "M6 11h1M10 11h1M14 11h1M18 11h1", "M7 14h10"],
  "headset-pro": ["M4 15v-3a8 8 0 0 1 16 0v3", "M4 14h3v6H4zM17 14h3v6h-3z"],
  "notebook-a5": ["M6 3h12v18H6z", "M9 3v18", "M12 8h3"],
  "mug-ceramic": ["M5 6h11v12a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z", "M16 9h2a2 2 0 0 1 0 4h-2"],
};

const CATEGORY_PATHS: Record<string, string[]> = {
  furniture: ["M5 11V7a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v4", "M3 11h18v6H3z", "M5 17v3M19 17v3"],
  electronics: ["M6 3h12v18H6z", "M10 18h4"],
  other: ["M4 7l8-4 8 4v10l-8 4-8-4z", "M4 7l8 4 8-4M12 11v10"],
};

const TONES = {
  furniture: "bg-green-bg text-mint-dark",
  electronics: "bg-blue-bg text-blue-fg",
  other: "bg-grey-bg text-grey-fg",
};

export function ProductIcon({
  productId,
  category,
  buyable = true,
  size = "large",
}: {
  productId: string;
  category: string | null;
  buyable?: boolean;
  size?: "large" | "small";
}) {
  const group = category === "furniture" || category === "electronics" ? category : "other";
  const paths = PATHS[productId] ?? CATEGORY_PATHS[group] ?? [];
  const tone = buyable ? TONES[group] : TONES.other;
  const box = size === "large" ? "size-16 rounded-2xl md:size-22" : "size-11 rounded-xl";
  const icon = size === "large" ? "size-8 md:size-10" : "size-6";
  return (
    <div aria-hidden="true" className={`flex flex-none items-center justify-center ${box} ${tone}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={icon}>
        {paths.map((d) => (
          <path key={d} d={d} />
        ))}
      </svg>
    </div>
  );
}
