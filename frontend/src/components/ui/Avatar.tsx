import { cn, initials } from "../../lib/utils";

type Size = "xs" | "sm" | "md" | "lg" | "xl";

const sizes: Record<Size, string> = {
  xs: "h-6 w-6 text-[9px]",
  sm: "h-8 w-8 text-2xs",
  md: "h-10 w-10 text-xs",
  lg: "h-14 w-14 text-base",
  xl: "h-20 w-20 text-xl",
};

/**
 * Deterministic palette. Each entry is a background/foreground pair chosen to
 * hold contrast in both themes, so an avatar never becomes unreadable.
 */
const PALETTE = [
  "bg-[#DCEBE3] text-[#174C3C] dark:bg-[#1E3A30] dark:text-[#8FD3B4]",
  "bg-[#F6E9C8] text-[#7A5A12] dark:bg-[#3A3018] dark:text-[#E8C97A]",
  "bg-[#DCE7F5] text-[#1F4E85] dark:bg-[#1B2C42] dark:text-[#8FB8E8]",
  "bg-[#EADFF2] text-[#5B3A78] dark:bg-[#2E2338] dark:text-[#C4A6DC]",
  "bg-[#F7E0DC] text-[#8A3A2E] dark:bg-[#3A2320] dark:text-[#E8A79B]",
  "bg-[#DDF0EC] text-[#1B5E52] dark:bg-[#1A3330] dark:text-[#8FD0C4]",
];

/** Stable hash so the same name always gets the same colour. */
function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

export function Avatar({
  name,
  src,
  size = "sm",
  className,
  ring,
}: {
  name: string;
  src?: string | null;
  size?: Size;
  className?: string;
  /** Adds a subtle ring, useful when overlapping avatars. */
  ring?: boolean;
}) {
  const tone = PALETTE[hashName(name) % PALETTE.length];

  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className={cn(
          "shrink-0 rounded-full object-cover",
          sizes[size],
          ring && "ring-2 ring-surface",
          className,
        )}
      />
    );
  }

  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full font-bold uppercase",
        sizes[size],
        tone,
        ring && "ring-2 ring-surface",
        className,
      )}
      aria-label={name}
      title={name}
    >
      {initials(name)}
    </span>
  );
}

/** Overlapping avatar row, used for team and class summaries. */
export function AvatarGroup({
  names,
  max = 4,
  size = "sm",
}: {
  names: string[];
  max?: number;
  size?: Size;
}) {
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;

  return (
    <div className="flex items-center">
      {shown.map((n, i) => (
        <Avatar
          key={`${n}-${i}`}
          name={n}
          size={size}
          ring
          className={i > 0 ? "-ml-2" : ""}
        />
      ))}
      {extra > 0 && (
        <span
          className={cn(
            "-ml-2 grid shrink-0 place-items-center rounded-full bg-canvas font-bold text-ink-muted ring-2 ring-surface",
            sizes[size],
          )}
        >
          +{extra}
        </span>
      )}
    </div>
  );
}
