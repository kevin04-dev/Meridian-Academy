import { useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  ClipboardList,
  GraduationCap,
  Phone,
  UserRound,
  Users,
} from "lucide-react";
import { apiGet, apiPost, RequestError } from "../../services/api";
import {
  Button,
  Card,
  Field,
  Input,
  PageHeader,
  Select,
  Textarea,
  useToast,
} from "../../components/ui";
import type { AcademicYear, ClassGroup, Student } from "../../types";

/**
 * Admission intake form. Mirrors the order of the printed admission form:
 * academic year → student details → placement → student contact → guardians.
 *
 * Submitting creates the user account, student record, guardian links and fee
 * account in one transaction on the API, then sends the admin to the new
 * student's profile so they can complete anything left blank.
 */

const GENDERS = ["Female", "Male"];
const BLOOD_GROUPS = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"];
const CATEGORIES = ["General", "Boarding", "Day Scholar"];
const MEDIUMS = ["English", "Kiswahili"];
const RELATIONSHIPS = [
  "Father",
  "Mother",
  "Guardian",
  "Grandparent",
  "Aunt",
  "Uncle",
  "Other",
];

interface FormState {
  academicYearName: string;
  firstName: string;
  lastName: string;
  gender: string;
  dateOfBirth: string;
  admissionFormNo: string;
  admissionDate: string;
  bloodGroup: string;
  classId: string;
  religion: string;
  category: string;
  medium: string;
  nationality: string;
  previousSchool: string;
  previousClass: string;
  transferCertNo: string;
  studentPhone: string;
  studentEmail: string;
  address: string;
  pinCode: string;
  district: string;
  guardianName: string;
  guardianRelationship: string;
  guardianPhone: string;
  guardianEmail: string;
  guardianOccupation: string;
  guardianAddress: string;
  siblingName: string;
  siblingAdmissionNumber: string;
  previousRecordMark: string;
  remarks: string;
}

const EMPTY: FormState = {
  academicYearName: "",
  firstName: "",
  lastName: "",
  gender: "",
  dateOfBirth: "",
  admissionFormNo: "",
  admissionDate: new Date().toISOString().slice(0, 10),
  bloodGroup: "",
  classId: "",
  religion: "",
  category: "",
  medium: "",
  nationality: "Kenyan",
  previousSchool: "",
  previousClass: "",
  transferCertNo: "",
  studentPhone: "",
  studentEmail: "",
  address: "",
  pinCode: "",
  district: "",
  guardianName: "",
  guardianRelationship: "Father",
  guardianPhone: "",
  guardianEmail: "",
  guardianOccupation: "",
  guardianAddress: "",
  siblingName: "",
  siblingAdmissionNumber: "",
  previousRecordMark: "",
  remarks: "",
};

/** Groups fields under a titled section, matching the form's printed blocks. */
function Section({
  title,
  description,
  icon: Icon,
  children,
}: {
  title: string;
  description?: string;
  icon: typeof UserRound;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-0">
      <div className="border-b border-line px-4 py-2.5">
        <h3 className="flex items-center gap-1.5 text-2xs font-bold uppercase tracking-wider text-ink-faint">
          <Icon size={12} />
          {title}
        </h3>
        {description && (
          <p className="mt-1 text-xs text-ink-muted">{description}</p>
        )}
      </div>
      <div className="grid grid-cols-1 items-start gap-x-4 gap-y-3.5 p-4 sm:grid-cols-2 lg:grid-cols-3">
        {children}
      </div>
    </Card>
  );
}

/**
 * Full-width field. Used for textareas and anything that benefits from the
 * whole row, so the grid never leaves a ragged single field on its own line.
 */
function Wide({ children }: { children: React.ReactNode }) {
  return <div className="sm:col-span-2 lg:col-span-3">{children}</div>;
}

export default function NewAdmission() {
  const navigate = useNavigate();
  const { push } = useToast();
  const [form, setForm] = useState<FormState>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set =
    (key: keyof FormState) =>
    (
      e: React.ChangeEvent<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >,
    ) =>
      setForm((f) => ({ ...f, [key]: e.target.value }));

  const { data: classes } = useQuery({
    queryKey: ["classes"],
    queryFn: () => apiGet<ClassGroup[]>("/classes"),
  });

  const { data: years } = useQuery({
    queryKey: ["academic-years"],
    queryFn: () => apiGet<AcademicYear[]>("/academic-years"),
  });

  const currentYear = useMemo(
    () => years?.find((y) => y.isCurrent) ?? years?.[0],
    [years],
  );

  /** Class options grouped by year level so long lists stay scannable. */
  const classGroups = useMemo(() => {
    const groups = new Map<string, ClassGroup[]>();
    for (const c of classes ?? []) {
      const key = c.yearLevel ? `Year ${c.yearLevel}` : "Other";
      groups.set(key, [...(groups.get(key) ?? []), c]);
    }
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [classes]);

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!form.firstName.trim()) next.firstName = "First name is required";
    if (!form.lastName.trim()) next.lastName = "Last name is required";
    if (!form.classId) next.classId = "Select a class";
    if (!form.guardianName.trim()) next.guardianName = "Guardian name is required";
    if (!form.guardianPhone.trim()) next.guardianPhone = "Guardian phone is required";
    if (!form.guardianEmail.trim() && !form.studentEmail.trim()) {
      next.guardianEmail = "Provide a guardian or student email for sign-in";
    } else if (
      form.guardianEmail &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.guardianEmail)
    ) {
      next.guardianEmail = "Enter a valid email";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  const save = useMutation({
    mutationFn: () => {
      // The student signs in with their own email; fall back to a generated
      // address derived from the name when the family has none yet.
      const email =
        form.studentEmail.trim() ||
        `${form.firstName}.${form.lastName}.${Date.now().toString().slice(-4)}@student.meridian.academy`
          .toLowerCase()
          .replace(/\s+/g, "");

      return apiPost<Student>("/students", {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email,
        gender: form.gender || undefined,
        dateOfBirth: form.dateOfBirth
          ? new Date(form.dateOfBirth).toISOString()
          : undefined,
        classId: form.classId || undefined,
        address: form.address || undefined,
        bloodGroup: form.bloodGroup || undefined,
        admissionFormNo: form.admissionFormNo || undefined,
        religion: form.religion || undefined,
        nationality: form.nationality || undefined,
        category: form.category || undefined,
        medium: form.medium || undefined,
        previousSchool: form.previousSchool || undefined,
        previousClass: form.previousClass || undefined,
        transferCertNo: form.transferCertNo || undefined,
        district: form.district || undefined,
        pinCode: form.pinCode || undefined,
        siblingName: form.siblingName || undefined,
        siblingAdmissionNumber: form.siblingAdmissionNumber || undefined,
        guardians: [
          {
            name: form.guardianName.trim(),
            relationship: form.guardianRelationship,
            phone: form.guardianPhone.trim(),
            email: form.guardianEmail.trim() || undefined,
            occupation: form.guardianOccupation || undefined,
            address: form.guardianAddress || undefined,
            isPrimary: true,
            isEmergency: true,
          },
        ],
      });
    },
    onSuccess: (student) => {
      push(
        `${student.firstName} ${student.lastName} admitted as ${student.admissionNumber}`,
      );
      navigate(`/app/students/${student.id}`);
    },
    onError: (err) =>
      push(
        err instanceof RequestError ? err.message : "Could not save admission",
        "error",
      ),
  });

  return (
    <div>
      <PageHeader
        breadcrumb="School"
        title="New Admission"
        description="Capture a new student's details, placement and guardian contacts."
        actions={
          <Button
            variant="secondary"
            icon={<ArrowLeft size={15} />}
            onClick={() => navigate("/app/admissions")}
          >
            Back to admissions
          </Button>
        }
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (validate()) save.mutate();
        }}
        className="space-y-4"
      >
        {/* 1 — Academic year */}
        <Card className="p-0">
          <div className="flex flex-wrap items-end gap-4 p-4">
            <Field
              label="Academic year"
              className="w-full sm:w-56"
              hint="New students join the current year"
            >
              <Select
                value={form.academicYearName || currentYear?.id || ""}
                onChange={set("academicYearName")}
                disabled={!years?.length}
              >
                {years?.length ? (
                  years.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.name}
                      {y.isCurrent ? " (current)" : ""}
                    </option>
                  ))
                ) : (
                  <option value="">No academic year configured</option>
                )}
              </Select>
            </Field>
            <Field
              label="Admission date"
              className="w-full sm:w-56"
              hint="Defaults to today"
            >
              <Input
                type="date"
                value={form.admissionDate}
                onChange={set("admissionDate")}
              />
            </Field>
          </div>
        </Card>

        {/* 2 — Student details */}
        <Section
          title="Student details"
          description="Name and basic identity as they appear on the birth certificate."
          icon={UserRound}
        >
          <Field label="First name" required error={errors.firstName}>
            <Input
              value={form.firstName}
              onChange={set("firstName")}
              placeholder="e.g. Amina"
              aria-invalid={!!errors.firstName}
            />
          </Field>
          <Field label="Last name" required error={errors.lastName}>
            <Input
              value={form.lastName}
              onChange={set("lastName")}
              placeholder="e.g. Njeri"
              aria-invalid={!!errors.lastName}
            />
          </Field>
          <Field label="Admission form no.">
            <Input
              value={form.admissionFormNo}
              onChange={set("admissionFormNo")}
              placeholder="e.g. AF-2026-0142"
            />
          </Field>
          <Field label="Gender">
            <Select value={form.gender} onChange={set("gender")}>
              <option value="">Select…</option>
              {GENDERS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Date of birth">
            <Input
              type="date"
              value={form.dateOfBirth}
              onChange={set("dateOfBirth")}
            />
          </Field>
          <Field label="Blood group">
            <Select value={form.bloodGroup} onChange={set("bloodGroup")}>
              <option value="">Select…</option>
              {BLOOD_GROUPS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </Select>
          </Field>
        </Section>

        {/* 3 — Placement */}
        <Section
          title="Class & placement"
          description="Where the student sits in the school structure."
          icon={GraduationCap}
        >
          <Field label="Class" required error={errors.classId}>
            <Select
              value={form.classId}
              onChange={set("classId")}
              aria-invalid={!!errors.classId}
            >
              <option value="">Select a class…</option>
              {classGroups.map(([group, list]) => (
                <optgroup key={group} label={group}>
                  {list.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </Select>
          </Field>
          <Field label="Category">
            <Select value={form.category} onChange={set("category")}>
              <option value="">Select…</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Religion">
            <Input
              value={form.religion}
              onChange={set("religion")}
              placeholder="e.g. Christian"
            />
          </Field>
          <Field label="Nationality">
            <Input value={form.nationality} onChange={set("nationality")} />
          </Field>
          <Field label="Medium of instruction">
            <Select value={form.medium} onChange={set("medium")}>
              <option value="">Select…</option>
              {MEDIUMS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
        </Section>

        {/* 4 — Previous school */}
        <Section
          title="Previous school"
          description="Transfer details, if the student is joining from another school."
          icon={ClipboardList}
        >
          <Field label="Previous school">
            <Input
              value={form.previousSchool}
              onChange={set("previousSchool")}
              placeholder="e.g. Nairobi Primary School"
            />
          </Field>
          <Field label="Previous class">
            <Input
              value={form.previousClass}
              onChange={set("previousClass")}
              placeholder="e.g. Standard 7"
            />
          </Field>
          <Field label="Transfer certificate no.">
            <Input
              value={form.transferCertNo}
              onChange={set("transferCertNo")}
            />
          </Field>
        </Section>

        {/* 5 — Student contact */}
        <Section
          title="Student contact"
          description="Address and contact details used for communication."
          icon={Phone}
        >
          <Field label="Student phone">
            <Input
              value={form.studentPhone}
              onChange={set("studentPhone")}
              placeholder="+254 7…"
            />
          </Field>
          <Field label="Pin code">
            <Input value={form.pinCode} onChange={set("pinCode")} />
          </Field>
          <Field label="District">
            <Input value={form.district} onChange={set("district")} />
          </Field>
          <Field label="Student email" hint="Used for sign-in">
            <Input
              type="email"
              value={form.studentEmail}
              onChange={set("studentEmail")}
              placeholder="name@student.meridian.academy"
            />
          </Field>
          <Wide>
            <Field label="Address">
              <Textarea
                value={form.address}
                onChange={set("address")}
                rows={2}
                placeholder="Street, estate, town"
              />
            </Field>
          </Wide>
        </Section>

        {/* 6 — Guardians */}
        <Section
          title="Parent / guardian"
          description="Primary contact for fees, discipline and emergencies."
          icon={Users}
        >
          <Field label="Guardian name" required error={errors.guardianName}>
            <Input
              value={form.guardianName}
              onChange={set("guardianName")}
              aria-invalid={!!errors.guardianName}
            />
          </Field>
          <Field label="Relationship">
            <Select
              value={form.guardianRelationship}
              onChange={set("guardianRelationship")}
            >
              {RELATIONSHIPS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Guardian phone" required error={errors.guardianPhone}>
            <Input
              value={form.guardianPhone}
              onChange={set("guardianPhone")}
              placeholder="+254 7…"
              aria-invalid={!!errors.guardianPhone}
            />
          </Field>
          <Field label="Guardian email" error={errors.guardianEmail}>
            <Input
              type="email"
              value={form.guardianEmail}
              onChange={set("guardianEmail")}
              aria-invalid={!!errors.guardianEmail}
            />
          </Field>
          <Field label="Occupation">
            <Input
              value={form.guardianOccupation}
              onChange={set("guardianOccupation")}
            />
          </Field>
          <Wide>
            <Field label="Guardian address">
              <Textarea
                value={form.guardianAddress}
                onChange={set("guardianAddress")}
                rows={2}
              />
            </Field>
          </Wide>
        </Section>

        {/* 7 — Sibling & previous record */}
        <Section
          title="Sibling & previous record"
          description="Links the student to a brother or sister already at the school."
          icon={Users}
        >
          <Field label="Sibling name">
            <Input value={form.siblingName} onChange={set("siblingName")} />
          </Field>
          <Field label="Sibling admission no.">
            <Input
              value={form.siblingAdmissionNumber}
              onChange={set("siblingAdmissionNumber")}
              placeholder="e.g. MA-2026-0007"
            />
          </Field>
          <Field label="Previous record mark">
            <Input
              value={form.previousRecordMark}
              onChange={set("previousRecordMark")}
            />
          </Field>
        </Section>

        {/* 8 — Remarks */}
        <Section
          title="Remarks"
          description="Anything the class teacher or office should know at intake."
          icon={ClipboardList}
        >
          <Wide>
            <Field label="Internal remarks" hint="Visible to staff only">
              <Textarea
                value={form.remarks}
                onChange={set("remarks")}
                rows={3}
                placeholder="e.g. Allergic to peanuts; prefers day attendance."
              />
            </Field>
          </Wide>
        </Section>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
          <p className="mr-auto text-2xs text-ink-muted">
            The student signs in with a temporary password and must change it on
            first access.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() => setForm(EMPTY)}
            disabled={save.isPending}
          >
            Reset
          </Button>
          <Button
            type="submit"
            icon={<CheckCircle2 size={16} />}
            loading={save.isPending}
          >
            Save admission
          </Button>
        </div>
      </form>
    </div>
  );
}
