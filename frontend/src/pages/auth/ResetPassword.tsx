import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, GraduationCap, Lock } from "lucide-react";
import { apiPost, RequestError } from "../../services/api";
import { Button, Field, Input } from "../../components/ui";

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(params.get("token") ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8)
      return setError("Password must be at least 8 characters");
    if (password !== confirm) return setError("Passwords do not match");

    setLoading(true);
    try {
      await apiPost(
        "/auth/reset-password",
        { token, password },
        { anonymous: true },
      );
      setDone(true);
      setTimeout(() => navigate("/login"), 2500);
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : "Could not reset the password",
      );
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

        {done ? (
          <div className="card p-6 text-center">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full bg-success/10 text-success">
              <CheckCircle2 size={24} />
            </div>
            <h1 className="text-lg font-semibold">Password updated</h1>
            <p className="mt-1.5 text-xs text-ink-muted">
              Redirecting you to sign in…
            </p>
          </div>
        ) : (
          <>
            <h1 className="text-2xl font-bold tracking-tight">
              Choose a new password
            </h1>
            <p className="mt-1.5 text-[13px] text-ink-muted">
              Your new password must be at least 8 characters long.
            </p>
            <form onSubmit={submit} className="mt-6 space-y-4">
              <Field label="Reset token" required>
                <Input
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste your reset token"
                  required
                />
              </Field>
              <Field label="New password" required>
                <div className="relative">
                  <Lock
                    size={15}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint"
                  />
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="pl-9"
                    required
                  />
                </div>
              </Field>
              <Field label="Confirm password" required>
                <Input
                  type="password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                />
              </Field>
              {error && (
                <p className="text-xs font-medium text-danger">{error}</p>
              )}
              <Button type="submit" loading={loading} className="w-full">
                Update password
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
