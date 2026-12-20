import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowLeft,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
} from "lucide-react";
import { Button, Field, Input } from "../../components/ui";
import { RequestError } from "../../services/api";
import { useParent } from "../../context/ParentContext";

const schema = z.object({
  identifier: z.string().min(1, "Enter your email address"),
  password: z.string().min(1, "Enter your password"),
});

type Values = z.infer<typeof schema>;

export default function ParentLogin() {
  const { login } = useParent();
  const navigate = useNavigate();
  const [show, setShow] = useState(false);
  const [error, setError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: Values) => {
    setError("");
    try {
      const result = await login(values.identifier, values.password);
      if (result.user.role !== "PARENT") {
        setError(
          "This account belongs to staff or a student. Please use the main sign-in page.",
        );
        return;
      }
      navigate("/parent", { replace: true });
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : err instanceof TypeError
            ? "Cannot reach the school server. Check that the API is running."
            : "Unable to sign in. Please try again.",
      );
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden overflow-hidden bg-brand p-10 text-white lg:flex lg:flex-col">
        <div className="relative z-10 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-white/10 text-gold ring-1 ring-white/15">
            <GraduationCap size={24} />
          </div>
          <div>
            <p className="font-display text-sm font-extrabold tracking-[0.18em]">
              MERIDIAN
            </p>
            <p className="text-2xs tracking-[0.3em] text-white/60">ACADEMY</p>
          </div>
        </div>
        <div className="relative z-10 my-auto max-w-md py-12">
          <p className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-2xs font-semibold tracking-wide text-gold ring-1 ring-white/10">
            PARENT PORTAL
          </p>
          <h1 className="font-display text-4xl font-extrabold leading-[1.1] tracking-tight">
            Stay close to
            <br />
            <span className="text-gold">their learning.</span>
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-white/70">
            Results, attendance, fees and teacher conversations — for every
            child in one secure account.
          </p>
        </div>
        <div className="pointer-events-none absolute -right-32 -top-24 h-[420px] w-[420px] rounded-full border border-white/[0.06]" />
      </div>

      <div className="flex items-center justify-center bg-canvas px-5 py-10">
        <div className="w-full max-w-sm">
          <Link
            to="/login"
            className="mb-6 inline-flex items-center gap-1.5 text-2xs font-semibold text-ink-muted transition hover:text-brand"
          >
            <ArrowLeft size={13} /> Staff & student sign-in
          </Link>
          <h2 className="font-display text-2xl font-bold tracking-tight">
            Parent sign in
          </h2>
          <p className="mt-1 text-[13px] text-ink-muted">
            Use the email address you registered with the school.
          </p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
            <Field
              label="Email address"
              error={errors.identifier?.message}
              required
            >
              <div className="relative">
                <Mail
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
                />
                <Input
                  {...register("identifier")}
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  className="pl-9"
                />
              </div>
            </Field>

            <Field label="Password" error={errors.password?.message} required>
              <div className="relative">
                <Lock
                  size={15}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
                />
                <Input
                  {...register("password")}
                  type={show ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  className="pl-9 pr-9"
                />
                <button
                  type="button"
                  onClick={() => setShow((v) => !v)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-faint hover:text-ink"
                  aria-label={show ? "Hide password" : "Show password"}
                >
                  {show ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </Field>

            {error && (
              <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
                {error}
              </p>
            )}

            <Button type="submit" loading={isSubmitting} className="w-full">
              Sign in
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-ink-muted">
            Don't have an account?{" "}
            <Link
              to="/parent/register"
              className="font-semibold text-brand hover:underline"
            >
              Register with your child's admission number
            </Link>
          </p>
          <p className="mt-2 text-center text-xs text-ink-muted">
            <Link to="/forgot-password" className="hover:text-brand">
              Forgot your password?
            </Link>
          </p>
          <p className="mt-4 border-t border-line pt-4 text-center text-xs text-ink-muted">
            New to Meridian?{" "}
            <Link to="/admissions" className="font-semibold text-brand hover:underline">
              Apply for admission
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
