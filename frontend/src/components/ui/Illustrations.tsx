/**
 * Purpose-drawn empty-state illustrations.
 *
 * Each is a two-tone inline SVG that reads from the theme tokens, so it adapts
 * to light and dark without a second asset. They are deliberately simple:
 * a recognisable silhouette plus one gold accent, sized for a 120×90 box.
 */

interface IllustrationProps {
  className?: string;
}

const base = "h-[90px] w-[120px]";

/** Shared soft backdrop so every illustration sits on the same ground. */
function Ground() {
  return (
    <>
      <ellipse cx="60" cy="80" rx="42" ry="5" className="fill-brand/10" />
      <circle cx="60" cy="42" r="34" className="fill-brand/[0.06]" />
    </>
  );
}

export function NoStudentsIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Graduation cap */}
      <path d="M60 26 L88 38 L60 50 L32 38 Z" className="fill-brand" />
      <path d="M60 26 L88 38 L60 50 L32 38 Z" className="fill-brand/20" />
      <path
        d="M44 44 v10 c0 4 7 7 16 7 s16-3 16-7 V44"
        className="fill-none stroke-brand"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M88 38 v12"
        className="stroke-gold"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="88" cy="52" r="3" className="fill-gold" />
    </svg>
  );
}

export function NoBooksIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Stack of books */}
      <rect x="30" y="58" width="60" height="9" rx="2" className="fill-brand" />
      <rect
        x="34"
        y="48"
        width="52"
        height="9"
        rx="2"
        className="fill-brand/70"
      />
      <rect x="38" y="38" width="44" height="9" rx="2" className="fill-gold" />
      <rect x="30" y="58" width="6" height="9" className="fill-brand/40" />
      <rect x="34" y="48" width="6" height="9" className="fill-brand/30" />
      <rect x="38" y="38" width="6" height="9" className="fill-gold/60" />
      {/* Upright book */}
      <rect
        x="76"
        y="30"
        width="10"
        height="37"
        rx="2"
        className="fill-brand/50"
      />
      <path
        d="M79 36 h4"
        className="stroke-white/70"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NoLoansIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Open book */}
      <path
        d="M60 34 c-8-5-18-6-26-4 v30 c8-2 18-1 26 4"
        className="fill-brand/15 stroke-brand"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M60 34 c8-5 18-6 26-4 v30 c-8-2-18-1-26 4"
        className="fill-brand/25 stroke-brand"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path d="M60 34 v30" className="stroke-brand" strokeWidth="2" />
      {/* Bookmark */}
      <path d="M78 30 v14 l-4-3 -4 3 V30" className="fill-gold" />
    </svg>
  );
}

export function NoResultsIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Magnifier */}
      <circle
        cx="54"
        cy="40"
        r="17"
        className="fill-none stroke-brand"
        strokeWidth="3"
      />
      <circle cx="54" cy="40" r="17" className="fill-brand/10" />
      <path
        d="M66 52 L80 66"
        className="stroke-brand"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M47 40 h14"
        className="stroke-gold"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NoNotificationsIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Bell */}
      <path
        d="M60 26 c-9 0-15 7-15 16 v10 l-4 5 h38 l-4-5 V42 c0-9-6-16-15-16 Z"
        className="fill-brand/20 stroke-brand"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <path
        d="M54 60 a6 6 0 0 0 12 0"
        className="fill-none stroke-brand"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="60" cy="24" r="3" className="fill-gold" />
      {/* Quiet marks */}
      <path
        d="M84 34 l4-4 M88 44 h5"
        className="stroke-gold/60"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NoDataIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Chart frame */}
      <rect
        x="30"
        y="28"
        width="60"
        height="42"
        rx="4"
        className="fill-brand/[0.07] stroke-brand/40"
        strokeWidth="2"
      />
      <path
        d="M38 62 h44"
        className="stroke-brand/30"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Flat bars */}
      <rect
        x="42"
        y="52"
        width="8"
        height="10"
        rx="1.5"
        className="fill-brand/30"
      />
      <rect
        x="56"
        y="52"
        width="8"
        height="10"
        rx="1.5"
        className="fill-brand/30"
      />
      <rect
        x="70"
        y="52"
        width="8"
        height="10"
        rx="1.5"
        className="fill-gold/70"
      />
      {/* Dashed trend */}
      <path
        d="M42 46 L56 46 L70 46"
        className="stroke-gold"
        strokeWidth="2"
        strokeDasharray="3 3"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NoTasksIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Clipboard */}
      <rect
        x="38"
        y="26"
        width="44"
        height="50"
        rx="4"
        className="fill-brand/10 stroke-brand"
        strokeWidth="2.5"
      />
      <rect
        x="52"
        y="21"
        width="16"
        height="9"
        rx="2.5"
        className="fill-brand"
      />
      {/* Checked lines */}
      <path
        d="M46 42 l3 3 5-6"
        className="fill-none stroke-gold"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M58 42 h16"
        className="stroke-brand/40"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M46 54 l3 3 5-6"
        className="fill-none stroke-gold"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M58 54 h16"
        className="stroke-brand/40"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M46 66 h10"
        className="stroke-brand/25"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NoAccessIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Shield */}
      <path
        d="M60 24 l20 7 v16 c0 12-9 20-20 24 -11-4-20-12-20-24 V31 Z"
        className="fill-brand/15 stroke-brand"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      {/* Lock */}
      <rect
        x="52"
        y="44"
        width="16"
        height="13"
        rx="2.5"
        className="fill-gold"
      />
      <path
        d="M55 44 v-4 a5 5 0 0 1 10 0 v4"
        className="fill-none stroke-gold"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NoEventsIllustration({ className }: IllustrationProps) {
  return (
    <svg
      viewBox="0 0 120 90"
      className={`${base} ${className ?? ""}`}
      aria-hidden
      focusable="false"
    >
      <Ground />
      {/* Calendar */}
      <rect
        x="32"
        y="30"
        width="56"
        height="44"
        rx="4"
        className="fill-brand/10 stroke-brand"
        strokeWidth="2.5"
      />
      <path d="M32 42 h56" className="stroke-brand" strokeWidth="2.5" />
      <path
        d="M44 24 v10 M76 24 v10"
        className="stroke-brand"
        strokeWidth="3"
        strokeLinecap="round"
      />
      {/* Highlighted day */}
      <rect x="60" y="50" width="12" height="11" rx="2" className="fill-gold" />
      <circle cx="45" cy="55" r="2" className="fill-brand/30" />
      <circle cx="45" cy="65" r="2" className="fill-brand/30" />
    </svg>
  );
}

/** Maps a semantic key to its illustration, for callers that pass a string. */
export const illustrations = {
  students: NoStudentsIllustration,
  books: NoBooksIllustration,
  loans: NoLoansIllustration,
  results: NoResultsIllustration,
  notifications: NoNotificationsIllustration,
  data: NoDataIllustration,
  tasks: NoTasksIllustration,
  access: NoAccessIllustration,
  events: NoEventsIllustration,
} as const;

export type IllustrationKey = keyof typeof illustrations;
