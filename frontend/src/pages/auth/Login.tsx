import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Clock3,
  Crown,
  Eye,
  EyeOff,
  Globe,
  GraduationCap,
  Headset,
  Lock,
  Mail,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  User,
  UserRound,
  Users,
  UsersRound,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Field, Input } from "../../components/ui";
import { RequestError } from "../../services/api";
import campusPhoto from "../../assets/campus-entrance.png";

const schema = z.object({
  identifier: z
    .string()
    .min(1, "Enter your email, username or admission number"),
  password: z.string().min(1, "Enter your password"),
});

type FormValues = z.infer<typeof schema>;

const DEMO_ACCOUNTS: {
  label: string;
  email: string;
  password: string;
  icon: typeof User;
}[] = [
  {
    label: "Administrator",
    email: "admin@meridian.academy",
    password: "MeridianAdmin2026!",
    icon: Crown,
  },
  {
    label: "Principal",
    email: "principal@meridian.academy",
    password: "Meridian2026!",
    icon: UserRound,
  },
  {
    label: "Academic HOD",
    email: "academic@meridian.academy",
    password: "Meridian2026!",
    icon: GraduationCap,
  },
  {
    label: "Librarian",
    email: "librarian@meridian.academy",
    password: "Meridian2026!",
    icon: BookOpen,
  },
  {
    label: "Student",
    email: "amina.njeri@student.meridian.academy",
    password: "Meridian2026!",
    icon: Users,
  },
];

const STATS = [
  { value: "11", label: "Role dashboards", icon: UsersRound },
  { value: "1", label: "Unified record", icon: BookOpen },
  { value: "24/7", label: "Digital library", icon: Clock3 },
];

const LANGUAGES = [
  { code: "en", label: "English" },
  { code: "sw", label: "Kiswahili" },
];

const LANG_STORAGE_KEY = "meridian_language";

const THEME_OPTIONS = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
] as const;

const PORTALS = [
  {
    lead: "Looking for a job?",
    label: "Visit our careers portal",
    to: "/careers",
  },
  {
    lead: "A parent or guardian?",
    label: "Sign in to the parent portal",
    to: "/parent/login",
  },
  { lead: "Seeking admission?", label: "Apply online", to: "/admissions" },
];

/* ── Rotating portal message — a seamless marquee that scrolls forever ─── */
function PortalTicker({
  items,
}: {
  items: { lead: string; label: string; to: string }[];
}) {
  const message = items
    .map(({ lead, label }) => `${lead} ${label}`)
    .join("     •     ");
  // Two copies of the track side by side make the loop perfectly seamless:
  // when copy A has fully scrolled off, copy B is exactly where copy A started.
  const track = `     ${message}     `;

  return (
    <div
      className="relative mt-4 overflow-hidden border-y border-white/50 py-1.5 dark:border-white/10"
      aria-label="Portal shortcuts"
    >
      <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-gradient-to-r from-[#F1F5F1] to-transparent dark:from-[#0C231E]" />
      <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-gradient-to-l from-[#F1F5F1] to-transparent dark:from-[#0C231E]" />
      <div className="flex w-max animate-[portal-ticker_28s_linear_infinite] whitespace-nowrap">
        {[0, 1].map((copy) => (
          <span
            key={copy}
            aria-hidden={copy === 1}
            className="text-[13.5px] font-medium tracking-wide text-[#102B35]/70 sm:text-[15px] dark:text-white/70"
          >
            {track.split("     •     ").map((chunk, i) =>
              chunk.trim() ? (
                <span key={i}>
                  <Link
                    to={items[i]?.to ?? "/login"}
                    className="font-semibold text-[#174C3C] transition hover:text-[#003D2B] hover:underline dark:text-[#8FD8BE] dark:hover:text-[#B5EBD6]"
                  >
                    {chunk.trim()}
                  </Link>
                  <span className="mx-3 text-[#102B35]/30 dark:text-white/30">•</span>
                </span>
              ) : null,
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Faint academy watermark that sits behind the hero copy ─────────────── */
function Watermark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 400 400"
      className="pointer-events-none absolute -left-[160px] top-[240px] hidden h-[380px] w-[380px] text-[#174C3C]/10 xl:block"
    >
      <circle
        cx="200"
        cy="200"
        r="155"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.8"
      />
      <circle
        cx="200"
        cy="200"
        r="130"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.6"
        strokeDasharray="2 6"
      />
      <path
        d="M200 108l58 26-58 26-58-26 58-26z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.1"
      />
      <path
        d="M150 142v34c0 14 22 24 50 24s50-10 50-24v-34"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.1"
      />
    </svg>
  );
}

/* ── Footer copyright + slogan — words only, floating over the photo ───── */
function FooterTicker() {
  return (
    <div className="relative overflow-hidden" aria-label="Copyright and school motto">
      <div className="flex w-max animate-[portal-ticker_40s_linear_infinite] whitespace-nowrap">
        {[0, 1].map((copy) => (
          <span
            key={copy}
            aria-hidden={copy === 1}
            className="flex items-center text-[12.5px] font-semibold tracking-wide text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.85)] sm:text-[14px]"
          >
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck size={14} strokeWidth={2.1} aria-hidden="true" />
              © 2026 Meridian Academy. All rights reserved.
            </span>
            <span className="mx-4 text-white/50">•</span>
            <span className="font-serif italic">Empowering Minds. Building a Better Tomorrow.</span>
            <span className="mx-4 text-white/50">•</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/* ── Brand lock-up: emerald cap tile + MERIDIAN / ACADEMY wordmark ──────── */
function Brand() {
  return (
    <Link
      to="/login"
      className="flex w-fit items-center gap-3"
      aria-label="Meridian Academy home"
    >
      <span className="inline-flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-[9px] bg-[#1B5A45] shadow-[0_8px_18px_-10px_rgba(9,44,34,0.7)] dark:bg-[#2E9E7B] dark:shadow-[0_8px_18px_-10px_rgba(0,0,0,0.85)]">
        <GraduationCap
          size={24}
          strokeWidth={1.9}
          className="-translate-y-[1px] text-white"
          aria-hidden="true"
        />
      </span>
      <span className="leading-none">
        <span className="block font-display text-[21px] font-extrabold uppercase leading-none tracking-[0.13em] text-[#102B35] drop-shadow-[0_1px_2px_rgba(255,255,255,0.9)] dark:text-white dark:drop-shadow-[0_2px_10px_rgba(0,0,0,0.6)]">
          Meridian
        </span>
        <span className="mt-[6px] block text-[10.5px] font-semibold uppercase leading-none tracking-[0.29em] text-[#102B35]/70 dark:text-white/60">
          Academy
        </span>
      </span>
    </Link>
  );
}

export default function Login() {
  const { login } = useAuth();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const [showPassword, setShowPassword] = useState(false);
  const [remember, setRemember] = useState(false);
  const [error, setError] = useState("");
  const [language, setLanguage] = useState(
    () => localStorage.getItem(LANG_STORAGE_KEY) ?? "en",
  );

  const {
    register,
    handleSubmit,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { identifier: "", password: "" },
    mode: "onSubmit",
    reValidateMode: "onSubmit",
  });

  useEffect(() => {
    localStorage.setItem(LANG_STORAGE_KEY, language);
    document.documentElement.lang = language;
  }, [language]);

  const onSubmit = async (values: FormValues) => {
    setError("");
    try {
      await login(values.identifier, values.password);
      navigate("/app", { replace: true });
    } catch (err) {
      // A network failure or CORS rejection surfaces as a TypeError, which is
      // otherwise indistinguishable from a wrong password. Say what to check.
      if (err instanceof RequestError) {
        setError(err.message);
      } else if (err instanceof TypeError) {
        setError(
          `Cannot reach the school server. Check that the API is running at ${import.meta.env.VITE_API_URL ?? "http://localhost:5000/api"} and that you opened the app on http://localhost:5173 (not 127.0.0.1).`,
        );
      } else {
        setError("Unable to sign in. Please try again.");
      }
    }
  };

  const fillDemo = (email: string, password: string) => {
    setValue("identifier", email);
    setValue("password", password);
    clearErrors(["identifier", "password"]);
    setError("");
  };

  // Demo buttons fill the form, then submit exactly like a real sign-in so the
  // existing authentication flow (and any server-side demo seeding) is used.
  const signInAsDemo = (email: string, password: string) => {
    fillDemo(email, password);
    void handleSubmit(onSubmit)();
  };

  return (
    <div className="relative isolate min-h-screen w-full overflow-x-hidden bg-[#EEF3F0] transition-colors duration-300 dark:bg-[#071713]">
      {/* ══ The existing campus photograph, full-bleed behind the page ══ */}
      <img
        src={campusPhoto}
        alt="Meridian Academy campus entrance"
        className="fixed inset-0 -z-20 h-full w-full select-none object-cover object-[54%_center]"
        draggable={false}
      />
      {/* Light wash on the left so the headline reads; the building stays
          visible behind the translucent login panel on the right. */}
      <div className="pointer-events-none fixed inset-0 -z-10 bg-[linear-gradient(96deg,rgba(238,244,240,0.80)_0%,rgba(240,246,242,0.58)_32%,rgba(243,249,245,0.20)_54%,rgba(245,250,247,0.04)_72%)] dark:bg-[linear-gradient(96deg,rgba(6,20,17,0.92)_0%,rgba(8,26,22,0.82)_34%,rgba(9,30,25,0.58)_58%,rgba(10,32,27,0.32)_78%,rgba(10,32,27,0.16)_100%)]" />

      {/* ══ Top bar: branding left, theme + language right ══ */}
      <header className="relative z-20 flex flex-col gap-4 px-5 pt-5 sm:flex-row sm:items-start sm:justify-between sm:px-8 sm:pt-7 lg:px-10 lg:pt-8 [&_p]:dark:text-white [&_span]:dark:text-inherit">
        <Brand />

        {/* Floating translucent control bar */}
        <div className="flex w-fit items-center gap-2 rounded-full border border-white/70 bg-white/55 p-1 shadow-[0_8px_24px_-12px_rgba(9,44,34,0.4)] backdrop-blur-xl sm:gap-2.5 sm:p-1.5 dark:border-white/12 dark:bg-[#0F2A24]/70 dark:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.7)]">
          <div className="flex items-center gap-0.5 sm:gap-1">
            {THEME_OPTIONS.map(({ value, label, icon: Icon }) => {
              const active = theme === value;
              return (
                <button
                  key={value}
                  type="button"
                  onClick={() => setTheme(value)}
                  aria-pressed={active}
                  aria-label={`${label} theme`}
                  title={`${label} theme`}
                  className={`inline-flex h-[30px] items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold transition sm:h-[32px] sm:px-3 ${
                    active
                      ? "bg-[#174C3C] text-white shadow-[0_4px_10px_rgba(12,54,41,0.35)] dark:bg-[#2E9E7B] dark:text-[#06201A]"
                      : "text-[#102B35]/70 hover:bg-white/70 hover:text-[#174C3C] dark:text-white/70 dark:hover:bg-white/10 dark:hover:text-white"
                  }`}
                >
                  <Icon size={13} strokeWidth={2.1} />
                  <span className="hidden sm:inline">{label}</span>
                </button>
              );
            })}
          </div>

          <span
            className="h-5 w-px bg-[#174C3C]/15 dark:bg-white/15"
            aria-hidden="true"
          />

          <div className="relative">
            <Globe
              size={13}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#174C3C] dark:text-[#8FD8BE]"
            />
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              aria-label="Language"
              className="h-[30px] cursor-pointer appearance-none rounded-full border border-[#174C3C]/12 bg-white/60 pl-7 pr-6 text-[11px] font-semibold text-[#174C3C] outline-none backdrop-blur-sm sm:h-[32px] dark:border-white/12 dark:bg-white/10 dark:text-[#D9F2E7] dark:[&>option]:bg-[#0F2A24] dark:[&>option]:text-white"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </select>
            <ChevronDown
              size={12}
              className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[#174C3C]/70 dark:text-white/60"
            />
          </div>
        </div>
      </header>

      {/* ══ Stage: hero copy left, login panel right ══ */}
      <main className="relative z-10 mx-auto flex w-full max-w-[1660px] flex-col gap-6 px-5 pb-28 pt-6 sm:gap-8 sm:px-8 sm:pb-32 sm:pt-7 md:flex-row md:items-start md:gap-6 lg:gap-8 lg:px-10 lg:pb-10 lg:pt-4 xl:gap-12 xl:px-11">
        {/* ── Left column ── */}
        <section className="relative flex w-full flex-col animate-[hero-in_0.7s_ease-out_both] md:w-[54%] md:pt-[92px] lg:w-[56%] lg:pt-[150px] xl:pt-[170px]">
          <Watermark />

          <span className="relative mb-4 inline-flex w-fit items-center rounded-full border border-[#102B35]/12 bg-white/70 px-3 py-1 text-[9.5px] font-bold uppercase tracking-[0.16em] text-[#102B35]/75 backdrop-blur-md dark:border-white/15 dark:bg-white/10 dark:text-white/75">
            School Management System
          </span>

          <h1 className="relative font-display text-[36px] font-extrabold leading-[1.06] tracking-[-0.03em] sm:text-[48px] sm:leading-[1.06] md:text-[42px] lg:text-[58px] xl:text-[64px]">
            <span className="block text-[#102B35] drop-shadow-[0_1px_2px_rgba(255,255,255,0.7)] dark:text-white dark:drop-shadow-[0_2px_10px_rgba(0,0,0,0.55)]">
              Every learner.
            </span>
            <span className="relative inline-block pb-[10px] text-[#14503C] drop-shadow-[0_1px_2px_rgba(255,255,255,0.6)] dark:text-[#7ED9B6] dark:drop-shadow-[0_2px_10px_rgba(0,0,0,0.5)]">
              Every possibility.
              {/* Golden curved underline */}
              <svg
                aria-hidden="true"
                viewBox="0 0 420 26"
                preserveAspectRatio="none"
                className="absolute -bottom-[2px] left-0 h-[14px] w-[86%] text-[#C79A2E] dark:text-[#E9C169]"
              >
                <defs>
                  <linearGradient id="gold-underline" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.25" />
                    <stop offset="35%" stopColor="currentColor" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0.55" />
                  </linearGradient>
                </defs>
                <path
                  d="M4 19C84 7 196 3 416 6"
                  fill="none"
                  stroke="url(#gold-underline)"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
              </svg>
            </span>
          </h1>

          <p className="relative mt-4 max-w-[300px] text-[13.5px] font-medium leading-[1.55] text-[#102B35]/85 drop-shadow-[0_1px_3px_rgba(255,255,255,1)] [text-shadow:0_0_14px_rgba(255,255,255,0.85)] sm:mt-5 sm:max-w-[420px] sm:text-[14.5px] md:max-w-[340px] dark:text-white/80 dark:drop-shadow-[0_1px_3px_rgba(0,0,0,0.8)]">
            One connected platform for academics, attendance, examinations, the
            library, and school operations.
          </p>

          {/* Statistics — sit under the headline on tablet and up, and above the
              footer's copyright line on phones. */}
          {/* Glassmorphism stat cards — icon + dark-green figure + label */}
          <div className="mt-8 grid w-full max-w-[300px] grid-cols-3 gap-2 sm:mt-10 sm:max-w-[400px] sm:gap-3 md:mt-8 md:max-w-[380px] lg:max-w-[420px] lg:gap-4">
            {STATS.map(({ value, label, icon: Icon }) => (
              <div
                key={label}
                className="flex flex-col items-center rounded-xl border border-white/60 bg-white/45 px-2 py-3 text-center shadow-[0_10px_30px_-18px_rgba(9,44,34,0.55)] backdrop-blur-md transition duration-300 hover:-translate-y-0.5 hover:bg-white/60 hover:shadow-[0_16px_36px_-18px_rgba(9,44,34,0.6)] sm:px-3 sm:py-3.5 dark:border-white/12 dark:bg-[#0F2A24]/55 dark:shadow-[0_12px_30px_-16px_rgba(0,0,0,0.8)] dark:hover:bg-[#0F2A24]/70"
              >
                <Icon
                  size={16}
                  strokeWidth={2}
                  className="text-[#174C3C] dark:text-[#8FD8BE]"
                  aria-hidden="true"
                />
                <p className="mt-1.5 font-display text-[20px] font-extrabold leading-none tracking-[-0.02em] text-[#174C3C] sm:text-[23px] dark:text-[#7ED9B6]">
                  {value}
                </p>
                <p className="mt-1 text-[9.5px] font-semibold leading-tight text-[#102B35]/75 sm:text-[10.5px] dark:text-white/65">
                  {label}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Right column: login panel ── */}
        <section className="flex w-full items-start justify-center md:w-[46%] md:justify-end lg:w-[44%]">
          <div className="w-full max-w-[396px] animate-[hero-in_0.7s_ease-out_0.15s_both] rounded-[15px] border border-white/55 bg-[#F1F5F1]/80 p-5 shadow-[0_34px_90px_-46px_rgba(7,38,29,0.75)] backdrop-blur-[16px] sm:p-7 md:mt-0 md:p-5 lg:mt-2 lg:p-7 dark:border-white/12 dark:bg-[#0C231E]/85 dark:shadow-[0_34px_90px_-40px_rgba(0,0,0,0.85)]">
            <h2 className="font-display text-[27px] font-extrabold leading-none tracking-[-0.02em] text-[#132F3A] dark:text-[#EAF5F0]">
              Welcome back
            </h2>
            <p className="mt-2 text-[13px] leading-relaxed text-[#102B35]/55 dark:text-white/55">
              Sign in to continue to your school workspace.
            </p>

            <form
              onSubmit={handleSubmit(onSubmit)}
              className="mt-6 space-y-4"
              noValidate
            >
              <Field
                label="Email, username or admission number *"
                error={errors.identifier?.message}
              >
                <div className="relative">
                  <Mail
                    size={15}
                    strokeWidth={1.9}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#102B35]/40 dark:text-white/45"
                  />
                  <Input
                    {...register("identifier")}
                    autoComplete="username"
                    placeholder="Enter your email, username or admission number..."
                    className="!h-[42px] !rounded-[7px] !border-[#DDE5E1] !bg-[#FBFDFC] pl-9 text-[12.5px] text-[#17323a] placeholder:text-[#102B35]/38 focus:!border-[#174C3C]/50 focus:!ring-0 dark:!border-white/12 dark:!bg-white/[0.06] dark:text-white dark:placeholder:text-white/35 dark:focus:!border-[#4FC196]/60"
                    aria-invalid={!!errors.identifier}
                  />
                </div>
              </Field>

              <Field label="Password *" error={errors.password?.message}>
                <div className="relative">
                  <Lock
                    size={15}
                    strokeWidth={1.9}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#102B35]/40 dark:text-white/45"
                  />
                  <Input
                    {...register("password")}
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder="Enter your password..."
                    className="!h-[42px] !rounded-[7px] !border-[#DDE5E1] !bg-[#FBFDFC] pl-9 pr-10 text-[12.5px] text-[#17323a] placeholder:text-[#102B35]/38 focus:!border-[#174C3C]/50 focus:!ring-0 dark:!border-white/12 dark:!bg-white/[0.06] dark:text-white dark:placeholder:text-white/35 dark:focus:!border-[#4FC196]/60"
                    aria-invalid={!!errors.password}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={
                      showPassword ? "Hide password" : "Show password"
                    }
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-[#102B35]/40 transition hover:text-[#174C3C] dark:text-white/45 dark:hover:text-[#8FD8BE]"
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </Field>

              <div className="flex items-center justify-between gap-3 pt-0.5">
                <label className="flex cursor-pointer select-none items-center gap-2 text-[12.5px] font-medium text-[#102B35]/75 dark:text-white/70">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="h-[15px] w-[15px] rounded-[3px] border-[#8FA69C] accent-[#174C3C] dark:border-white/30 dark:accent-[#2E9E7B]"
                  />
                  Remember me
                </label>
                <Link
                  to="/forgot-password"
                  className="text-[12.5px] font-semibold text-[#102B35]/80 transition hover:text-[#174C3C] hover:underline dark:text-white/70 dark:hover:text-[#8FD8BE]"
                >
                  Forgot password?
                </Link>
              </div>

              {error && (
                <p
                  role="alert"
                  className="rounded-[7px] border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] leading-snug text-red-700 dark:border-red-400/30 dark:bg-red-500/10 dark:text-red-300"
                >
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="group flex h-[46px] w-full items-center justify-center gap-2 rounded-[7px] bg-[#123F31] text-[14px] font-bold text-white shadow-[0_12px_26px_-14px_rgba(13,60,45,0.9)] transition hover:bg-[#174C3C] disabled:cursor-not-allowed disabled:opacity-70 dark:bg-[#267653] dark:text-white dark:shadow-[0_12px_26px_-14px_rgba(0,0,0,0.8)] dark:hover:bg-[#2E9E7B]"
              >
                {!isSubmitting && (
                  <ArrowRight
                    size={16}
                    strokeWidth={2.4}
                    className="transition-transform group-hover:translate-x-0.5"
                  />
                )}
                {isSubmitting ? "Signing in…" : "Sign in"}
              </button>
            </form>

            {/* Demo accounts */}
            <div className="mt-5 rounded-[6px] border border-white/80 bg-white/55 p-3 dark:border-white/10 dark:bg-white/[0.04]">
              <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-[#102B35]/45 dark:text-white/45">
                <ShieldCheck size={12} strokeWidth={2.1} />
                Demo accounts
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {DEMO_ACCOUNTS.map(({ label, email, password }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => signInAsDemo(email, password)}
                    title={`Sign in as ${email}`}
                    className="rounded-[4px] border border-[#E2E8E4] bg-white px-2.5 py-[5px] text-[11px] font-semibold text-[#102B35]/80 shadow-[0_1px_2px_rgba(9,44,34,0.05)] transition hover:border-[#174C3C]/40 hover:text-[#174C3C] dark:border-white/15 dark:bg-white/[0.07] dark:text-white/75 dark:hover:border-[#4FC196]/60 dark:hover:text-[#8FD8BE]"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Portal navigation — rotating marquee-style message */}
            <PortalTicker items={PORTALS} />
          </div>
        </section>

      </main>

      {/* ══ Bottom band: copyright + tagline ══ */}
      {/* ══ Bottom band: copyright + tagline ticker, floating over the photo ══ */}
      <footer className="relative z-10 mt-auto py-2.5">
        <FooterTicker />
      </footer>

      {/* ══ Floating support button ══ */}
      <a
        href="mailto:support@meridian.academy"
        className="fixed bottom-[calc(env(safe-area-inset-bottom,0px)+64px)] right-4 z-30 inline-flex items-center gap-2 rounded-full bg-[#0F3A2D] px-4 py-2.5 text-[12px] font-semibold text-white shadow-[0_14px_30px_rgba(6,32,25,0.45)] ring-1 ring-white/15 transition hover:bg-[#174C3C] sm:bottom-[calc(env(safe-area-inset-bottom,0px)+70px)] lg:bottom-7 lg:right-7"
      >
        <Headset size={14} strokeWidth={2.1} />
       Need help? Contact support.
      </a>
    </div>
  );
}
