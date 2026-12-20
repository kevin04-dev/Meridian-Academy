import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowLeft, CheckCircle2, GraduationCap } from "lucide-react";
import { Button, Field, Input } from "../../components/ui";
import { RequestError } from "../../services/api";
import { useParent } from "../../context/ParentContext";

const schema = z
  .object({
    firstName: z.string().min(1, "Enter your first name"),
    lastName: z.string().min(1, "Enter your last name"),
    email: z.string().email("Enter a valid email address"),
    phone: z
      .string()
      .min(9, "Enter a valid phone number")
      .regex(/^(\+?254|0)?[17]\d{8}$/, "Use a Kenyan number, e.g. 0712345678"),
    childAdmissionNumber: z
      .string()
      .min(3, "Enter your child's admission number"),
    password: z.string().min(8, "Use at least 8 characters"),
    confirmPassword: z.string(),
    occupation: z.string().optional(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type Values = z.infer<typeof schema>;

export default function ParentRegister() {
  const { register: registerParent } = useParent();
  const navigate = useNavigate();
  const [error, setError] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema) });

  const onSubmit = async (values: Values) => {
    setError("");
    try {
      const { confirmPassword: _c, ...payload } = values;
      await registerParent(payload);
      navigate("/parent", { replace: true });
    } catch (err) {
      setError(
        err instanceof RequestError
          ? err.message
          : err instanceof TypeError
            ? "Cannot reach the school server. Check that the API is running."
            : "Registration failed. Please try again.",
      );
    }
  };

  return (
    <div className="min-h-screen bg-canvas">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-5">
          <Link to="/parent/login" className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-brand text-gold">
              <GraduationCap size={19} />
            </div>
            <div>
              <p className="font-display text-xs font-extrabold tracking-[0.18em] text-brand">
                MERIDIAN
              </p>
              <p className="text-2xs tracking-[0.3em] text-ink-faint">
                ACADEMY
              </p>
            </div>
          </Link>
          <Link
            to="/parent/login"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-brand"
          >
            <ArrowLeft size={14} /> Back to sign in
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-5 py-10">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          Create your parent account
        </h1>
        <p className="mt-1 text-[13px] text-ink-muted">
          Link your account to your child using the admission number on their
          school ID. Additional children can be linked by the school office.
        </p>

        <form
          onSubmit={handleSubmit(onSubmit)}
          className="card mt-6 space-y-4 p-5"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="First name"
              error={errors.firstName?.message}
              required
            >
              <Input {...register("firstName")} autoComplete="given-name" />
            </Field>
            <Field label="Last name" error={errors.lastName?.message} required>
              <Input {...register("lastName")} autoComplete="family-name" />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Email address" error={errors.email?.message} required>
              <Input {...register("email")} type="email" autoComplete="email" />
            </Field>
            <Field
              label="Phone number"
              error={errors.phone?.message}
              required
              hint="M-Pesa payments use this number."
            >
              <Input
                {...register("phone")}
                type="tel"
                placeholder="0712 345 678"
                autoComplete="tel"
              />
            </Field>
          </div>

          <Field
            label="Child's admission number"
            error={errors.childAdmissionNumber?.message}
            required
            hint="E.g. MA-2026-0001 — found on the student ID card or report card."
          >
            <Input
              {...register("childAdmissionNumber")}
              placeholder="MA-2026-0001"
              className="font-mono uppercase"
            />
          </Field>

          <Field
            label="Occupation (optional)"
            error={errors.occupation?.message}
          >
            <Input {...register("occupation")} />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Password"
              error={errors.password?.message}
              required
              hint="At least 8 characters."
            >
              <Input
                {...register("password")}
                type="password"
                autoComplete="new-password"
              />
            </Field>
            <Field
              label="Confirm password"
              error={errors.confirmPassword?.message}
              required
            >
              <Input
                {...register("confirmPassword")}
                type="password"
                autoComplete="new-password"
              />
            </Field>
          </div>

          {error && (
            <p className="rounded-lg bg-danger/5 px-3 py-2 text-xs text-danger">
              {error}
            </p>
          )}

          <Button type="submit" loading={isSubmitting} className="w-full">
            <CheckCircle2 size={15} /> Create account
          </Button>

          <p className="text-2xs leading-relaxed text-ink-faint">
            By registering you agree to the school's data protection policy. You
            will only ever see records for children linked to your account.
          </p>
        </form>
      </main>
    </div>
  );
}
