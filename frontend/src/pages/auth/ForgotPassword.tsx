import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, CheckCircle2, GraduationCap, Mail } from "lucide-react";
import { apiPost } from "../../services/api";
import { Button, Field, Input } from "../../components/ui";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [devToken, setDevToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const data = await apiPost<{ message: string; devResetToken?: string }>(
        "/auth/forgot-password",
        { email },
        { anonymous: true },
      );
      setSent(true);
      setDevToken(data.devResetToken ?? null);
    } catch {
      setError("Could not process the request. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex items-center gap-2.5">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-brand text-gold">
            <GraduationCap size={21} />
          </div>
          <div>
            <p className="font-display text-xs font-extrabold tracking-[0.18em] text-brand">
              MERIDIAN
            </p>
            <p className="text-2xs tracking-[0.3em] text-ink-faint">ACADEMY</p>
          </div>
        </div>

        {sent ? (
          <div className="card p-6 text-center">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-success/10 text-success">
              <CheckCircle2 size={24} />
            </div>
            <h1 className="text-lg font-semibold">Check your inbox</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
              If an account exists for{" "}
              <strong className="text-ink">{email}</strong>, a password reset
              link has been generated.
            </p>
            {devToken && (
              <div className="mt-4 rounded-lg border border-gold/30 bg-gold-soft p-3 text-left">
                <p className="text-2xs font-bold uppercase tracking-wide text-gold-deep">
                  Development mode
                </p>
                <p className="mt-1 text-2xs text-gold-deep">
                  Email delivery is not configured. Use this token to reset:
                </p>
                <code className="mt-1.5 block break-all rounded bg-white/60 p-2 text-2xs text-ink">
                  {devToken}
                </code>
                <Link
                  to={`/reset-password?token=${devToken}`}
                  className="mt-2 inline-block text-2xs font-semibold text-brand hover:underline"
                >
                  Continue to reset password →
                </Link>
              </div>
            )}
            <Link
              to="/login"
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline"
            >
              <ArrowLeft size={13} /> Back to sign in
            </Link>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-bold tracking-tight">
              Reset your password
            </h1>
            <p className="mt-1.5 text-[13px] text-ink-muted">
              Enter the email address linked to your school account and we'll
              send you a reset link.
            </p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="Email address" required>
                <div className="relative">
                  <Mail
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
                  />
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@meridian.academy"
                    className="pl-9"
                    required
                  />
                </div>
              </Field>
              {error && (
                <p className="text-xs font-medium text-danger">{error}</p>
              )}
              <Button type="submit" loading={loading} className="w-full">
                Send reset link
              </Button>
            </form>
            <Link
              to="/login"
              className="mt-5 inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline"
            >
              <ArrowLeft size={13} /> Back to sign in
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
