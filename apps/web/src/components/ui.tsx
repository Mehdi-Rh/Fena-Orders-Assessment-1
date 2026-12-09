// Shared building blocks from docs/for-ai/design/png/Main.png (design system) and docs/for-ai/ui-spec.md section 2.
// Plain class strings and tiny components: every page uses these, so a change here changes all pages.
import type { ReactNode } from "react";

// Buttons. One mint button per screen (the main step). Navy = strong second action.
// Ghost (white + line) = back or cancel. Danger = red text on white, never a big red fill.
// 48px high; "small" is 44px, still a full touch target (rule 11).
export type ButtonVariant = "primary" | "dark" | "ghost" | "danger";

const BUTTON_COLOURS: Record<ButtonVariant, string> = {
  primary: "border-0 bg-mint text-navy",
  dark: "border-0 bg-navy text-white",
  ghost: "border-[1.5px] border-line-strong bg-white text-navy",
  danger: "border-[1.5px] border-danger-line bg-white text-red-fg",
};

export function buttonClass(variant: ButtonVariant, size: "normal" | "small" = "normal"): string {
  const height = size === "small" ? "min-h-11 px-5 text-sm" : "min-h-12 px-6 text-[15px]";
  return `inline-flex cursor-pointer items-center justify-center gap-2 rounded-full font-semibold no-underline ${height} ${BUTTON_COLOURS[variant]}`;
}

export const inputClass = (state: "normal" | "ok" | "error" = "normal") => {
  const border = { normal: "border-line-strong", ok: "border-mint", error: "border-red-fg" }[state];
  return `h-12 w-full rounded-input border-[1.5px] bg-white px-4 text-[15px] font-medium text-navy ${border}`;
};

export const labelClass = "mb-2 block text-[13px] font-semibold";

// Small UPPERCASE line with a mint dot above a page title ("SHOP", "STEP 1 OF 3 · REVIEW").
export function Eyebrow({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[2px]">
      <span aria-hidden="true" className="size-2 rounded-full bg-mint" />
      {children}
    </p>
  );
}

export function PageTitle({ children }: { children: ReactNode }) {
  return <h1 className="m-0 text-[32px] leading-tight font-bold md:text-[40px]">{children}</h1>;
}

// White card: 1px line, radius 20, no shadow.
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-card border border-line bg-white p-6 ${className}`}>{children}</div>
  );
}

// Soft coloured box for tips, errors, timers and notes.
export type InfoTone = "red" | "blue" | "amber" | "grey" | "green";

const INFO_COLOURS: Record<InfoTone, string> = {
  red: "bg-red-bg text-red-fg",
  blue: "bg-blue-bg text-blue-fg",
  amber: "bg-amber-bg text-amber-fg",
  grey: "bg-surface text-navy",
  green: "bg-green-bg text-mint-dark",
};

export function InfoBox({
  tone,
  children,
  role,
}: {
  tone: InfoTone;
  children: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <div
      role={role}
      className={`rounded-input px-4 py-3 text-sm leading-relaxed ${INFO_COLOURS[tone]}`}
    >
      {children}
    </div>
  );
}

// Round spinner for loading buttons ("Checking…", "Creating your order…").
export function Spinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-t-transparent"
    />
  );
}

// Small clock for timer notes ("Then you have 10 minutes to pay", "Pay before 14:52").
export function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      className="mt-0.5 size-[18px] flex-none"
    >
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
