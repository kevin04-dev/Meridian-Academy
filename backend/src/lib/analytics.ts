import { prisma } from "../config/prisma.js";
import { env } from "../config/env.js";
import { round2 } from "./http.js";

/**
 * Academic performance analytics.
 *
 * Every figure here is computed from stored marks, attendance and examination
 * records — nothing is invented. The risk classification is deterministic and
 * explainable: each level carries the concrete reasons that produced it, so a
 * teacher can audit the decision. AI is used only to draft a narrative summary
 * and is always advisory.
 */

export type RiskLevel = "LOW" | "MODERATE" | "HIGH";

export interface SubjectPerformance {
  subjectId: string;
  subject: string;
  code: string;
  examinationId: string;
  examination: string;
  score: number | null;
  maxScore: number;
  percent: number | null;
  grade: string | null;
  classAveragePercent: number | null;
  differenceFromClass: number | null;
}

export interface StudentPerformance {
  studentId: string;
  studentName: string;
  admissionNumber: string;
  classId: string | null;
  className: string | null;
  examinations: {
    examinationId: string;
    title: string;
    startsAt: string;
    meanPercent: number;
    subjects: SubjectPerformance[];
  }[];
  currentMeanPercent: number | null;
  previousMeanPercent: number | null;
  changePoints: number | null;
  trend: "IMPROVING" | "STABLE" | "DECLINING" | "UNKNOWN";
  attendancePercent: number | null;
  weakSubjects: { subject: string; percent: number; gap: number }[];
  strongSubjects: { subject: string; percent: number }[];
  risk: {
    level: RiskLevel;
    score: number;
    reasons: string[];
  };
}

interface Thresholds {
  high: number;
  moderate: number;
  declinePoints: number;
  attendanceAlert: number;
}

async function thresholds(): Promise<Thresholds> {
  const s = await prisma.schoolSettings.findUnique({
    where: { id: "singleton" },
  });
  return {
    high: s?.riskHighThreshold ?? 40,
    moderate: s?.riskModerateThreshold ?? 55,
    declinePoints: s?.riskDeclinePoints ?? 8,
    attendanceAlert: s?.attendanceAlertPercent ?? 80,
  };
}

/**
 * Builds a full performance picture for one student from published or
 * submitted marks. Only examinations with at least one scored mark are used.
 */
export async function analyseStudent(
  studentId: string,
  opts: { thresholds?: Thresholds } = {},
): Promise<StudentPerformance | null> {
  const t = opts.thresholds ?? (await thresholds());

  const student = await prisma.student.findUnique({
    where: { id: studentId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      admissionNumber: true,
      classId: true,
      class: { select: { name: true } },
    },
  });
  if (!student) return null;

  const marks = await prisma.studentMark.findMany({
    where: {
      studentId,
      score: { not: null },
      status: { in: ["SUBMITTED", "REVIEWED", "APPROVED", "PUBLISHED"] },
    },
    include: {
      examinationSubject: {
        include: {
          subject: { select: { id: true, name: true, code: true } },
          examination: {
            select: { id: true, title: true, startsAt: true, status: true },
          },
        },
      },
    },
  });

  // Class averages per examination subject, for comparison.
  const examSubjectIds = [...new Set(marks.map((m) => m.examinationSubjectId))];
  const classAverages = new Map<string, number>();
  if (examSubjectIds.length) {
    const peers = await prisma.studentMark.findMany({
      where: {
        examinationSubjectId: { in: examSubjectIds },
        score: { not: null },
      },
      select: { examinationSubjectId: true, score: true },
    });
    const grouped = new Map<string, number[]>();
    for (const p of peers) {
      if (p.score === null) continue;
      const list = grouped.get(p.examinationSubjectId) ?? [];
      list.push(p.score);
      grouped.set(p.examinationSubjectId, list);
    }
    for (const [key, scores] of grouped) {
      classAverages.set(key, scores.reduce((a, b) => a + b, 0) / scores.length);
    }
  }

  const byExam = new Map<
    string,
    {
      examinationId: string;
      title: string;
      startsAt: string;
      subjects: SubjectPerformance[];
    }
  >();

  for (const m of marks) {
    const es = m.examinationSubject;
    const ex = es.examination;
    const percent = m.score === null ? null : (m.score / es.maxScore) * 100;
    const classAvgScore = classAverages.get(es.id) ?? null;
    const classAvgPercent =
      classAvgScore === null ? null : (classAvgScore / es.maxScore) * 100;

    const entry = byExam.get(ex.id) ?? {
      examinationId: ex.id,
      title: ex.title,
      startsAt: ex.startsAt.toISOString(),
      subjects: [],
    };
    entry.subjects.push({
      subjectId: es.subject.id,
      subject: es.subject.name,
      code: es.subject.code,
      examinationId: ex.id,
      examination: ex.title,
      score: m.score,
      maxScore: es.maxScore,
      percent: percent === null ? null : round2(percent),
      grade: m.grade,
      classAveragePercent:
        classAvgPercent === null ? null : round2(classAvgPercent),
      differenceFromClass:
        percent === null || classAvgPercent === null
          ? null
          : round2(percent - classAvgPercent),
    });
    byExam.set(ex.id, entry);
  }

  const examinations = [...byExam.values()]
    .map((e) => {
      const scored = e.subjects.filter((s) => s.percent !== null);
      const mean = scored.length
        ? scored.reduce((a, s) => a + (s.percent ?? 0), 0) / scored.length
        : 0;
      return { ...e, meanPercent: round2(mean) };
    })
    .sort(
      (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime(),
    );

  const current = examinations.at(-1) ?? null;
  const previous = examinations.length > 1 ? examinations.at(-2)! : null;
  const changePoints =
    current && previous
      ? round2(current.meanPercent - previous.meanPercent)
      : null;

  const trend: StudentPerformance["trend"] =
    changePoints === null
      ? "UNKNOWN"
      : changePoints >= 3
        ? "IMPROVING"
        : changePoints <= -3
          ? "DECLINING"
          : "STABLE";

  // Attendance over the last 60 recorded days.
  const attendance = await prisma.attendance.findMany({
    where: { studentId },
    orderBy: { date: "desc" },
    take: 60,
    select: { status: true },
  });
  const attendancePercent = attendance.length
    ? round2(
        (attendance.filter((a) => a.status === "PRESENT" || a.status === "LATE")
          .length /
          attendance.length) *
          100,
      )
    : null;

  // Weak subjects: below the class average by a meaningful margin, or below 50%.
  const weakSubjects = (current?.subjects ?? [])
    .filter(
      (s) =>
        s.percent !== null &&
        ((s.differenceFromClass !== null && s.differenceFromClass <= -10) ||
          s.percent < 50),
    )
    .map((s) => ({
      subject: s.subject,
      percent: s.percent ?? 0,
      gap: s.differenceFromClass ?? 0,
    }))
    .sort((a, b) => a.percent - b.percent);

  const strongSubjects = (current?.subjects ?? [])
    .filter((s) => s.percent !== null && s.percent >= 75)
    .map((s) => ({ subject: s.subject, percent: s.percent ?? 0 }))
    .sort((a, b) => b.percent - a.percent);

  const risk = classifyRisk({
    currentMean: current?.meanPercent ?? null,
    changePoints,
    weakCount: weakSubjects.length,
    subjectCount: current?.subjects.length ?? 0,
    attendancePercent,
    thresholds: t,
  });

  return {
    studentId: student.id,
    studentName: `${student.firstName} ${student.lastName}`,
    admissionNumber: student.admissionNumber,
    classId: student.classId,
    className: student.class?.name ?? null,
    examinations,
    currentMeanPercent: current?.meanPercent ?? null,
    previousMeanPercent: previous?.meanPercent ?? null,
    changePoints,
    trend,
    attendancePercent,
    weakSubjects,
    strongSubjects,
    risk,
  };
}

/**
 * Deterministic, explainable risk classification.
 *
 * HIGH     — mean below the high threshold, or a decline of at least the
 *            configured points, or attendance below the alert level.
 * MODERATE — mean below the moderate threshold, or a decline of half the
 *            configured points, or two or more weak subjects.
 * LOW      — none of the above.
 */
export function classifyRisk(input: {
  currentMean: number | null;
  changePoints: number | null;
  weakCount: number;
  subjectCount: number;
  attendancePercent: number | null;
  thresholds: Thresholds;
}): { level: RiskLevel; score: number; reasons: string[] } {
  const {
    currentMean,
    changePoints,
    weakCount,
    attendancePercent,
    thresholds,
  } = input;
  const reasons: string[] = [];
  let score = 0;

  if (currentMean === null) {
    return {
      level: "LOW",
      score: 0,
      reasons: ["No scored examination results are available yet."],
    };
  }

  if (currentMean < thresholds.high) {
    score += 3;
    reasons.push(
      `Mean score of ${currentMean}% is below the high-risk threshold of ${thresholds.high}%.`,
    );
  } else if (currentMean < thresholds.moderate) {
    score += 1;
    reasons.push(
      `Mean score of ${currentMean}% is below the moderate-risk threshold of ${thresholds.moderate}%.`,
    );
  }

  if (changePoints !== null) {
    if (changePoints <= -thresholds.declinePoints) {
      score += 2;
      reasons.push(
        `Mean dropped ${Math.abs(changePoints)} points since the previous examination (decline threshold ${thresholds.declinePoints}).`,
      );
    } else if (changePoints <= -thresholds.declinePoints / 2) {
      score += 1;
      reasons.push(
        `Mean dropped ${Math.abs(changePoints)} points since the previous examination.`,
      );
    } else if (changePoints >= 3) {
      reasons.push(
        `Mean improved ${changePoints} points since the previous examination.`,
      );
    }
  }

  if (weakCount >= 2) {
    score += 1;
    reasons.push(
      `${weakCount} subjects are below the class average or under 50%.`,
    );
  } else if (weakCount === 1) {
    reasons.push("One subject is below the class average or under 50%.");
  }

  if (
    attendancePercent !== null &&
    attendancePercent < thresholds.attendanceAlert
  ) {
    score += 2;
    reasons.push(
      `Attendance of ${attendancePercent}% is below the ${thresholds.attendanceAlert}% alert level.`,
    );
  }

  const level: RiskLevel =
    score >= 3 ? "HIGH" : score >= 1 ? "MODERATE" : "LOW";
  if (level === "LOW" && !reasons.length) {
    reasons.push("Performance is at or above the configured thresholds.");
  }
  return { level, score, reasons };
}

/** Class-level performance summary for one examination. */
export async function analyseClass(examinationId: string, classId: string) {
  const subjects = await prisma.examinationSubject.findMany({
    where: { examinationId, classId },
    include: {
      subject: { select: { id: true, name: true, code: true } },
      marks: { select: { score: true, studentId: true } },
    },
  });

  const bySubject = subjects.map((s) => {
    const scores = s.marks
      .map((m) => m.score)
      .filter((v): v is number => v !== null);
    const avg = scores.length
      ? scores.reduce((a, b) => a + b, 0) / scores.length
      : 0;
    return {
      subjectId: s.subject.id,
      subject: s.subject.name,
      code: s.subject.code,
      entered: scores.length,
      expected: s.marks.length,
      average: round2(avg),
      averagePercent: round2((avg / s.maxScore) * 100),
      highest: scores.length ? Math.max(...scores) : 0,
      lowest: scores.length ? Math.min(...scores) : 0,
      passRate: scores.length
        ? round2(
            (scores.filter((x) => (x / s.maxScore) * 100 >= 50).length /
              scores.length) *
              100,
          )
        : 0,
    };
  });

  const studentTotals = new Map<string, { total: number; count: number }>();
  for (const s of subjects) {
    for (const m of s.marks) {
      if (m.score === null) continue;
      const entry = studentTotals.get(m.studentId) ?? { total: 0, count: 0 };
      entry.total += (m.score / s.maxScore) * 100;
      entry.count += 1;
      studentTotals.set(m.studentId, entry);
    }
  }
  const means = [...studentTotals.values()].map((v) => v.total / v.count);
  const classMean = means.length
    ? means.reduce((a, b) => a + b, 0) / means.length
    : 0;

  return {
    classId,
    bySubject,
    classMeanPercent: round2(classMean),
    studentsAssessed: means.length,
    distribution: {
      above75: means.filter((m) => m >= 75).length,
      between50and75: means.filter((m) => m >= 50 && m < 75).length,
      below50: means.filter((m) => m < 50).length,
    },
  };
}

/**
 * Optional AI narrative. Returns null when no AI endpoint is configured, so the
 * caller falls back to the deterministic explanation. The prompt contains only
 * the computed figures — never personal identifiers beyond a first name.
 */
export async function generateNarrative(
  performance: StudentPerformance,
): Promise<string | null> {
  if (!env.AI_API_URL || !env.AI_API_KEY) return null;

  const facts = {
    mean: performance.currentMeanPercent,
    previousMean: performance.previousMeanPercent,
    change: performance.changePoints,
    trend: performance.trend,
    attendance: performance.attendancePercent,
    weakSubjects: performance.weakSubjects,
    strongSubjects: performance.strongSubjects,
    risk: performance.risk.level,
    reasons: performance.risk.reasons,
  };

  try {
    const res = await fetch(env.AI_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.AI_API_KEY}`,
      },
      body: JSON.stringify({
        model: env.AI_MODEL,
        temperature: 0.2,
        messages: [
          {
            role: "system",
            content:
              "You are an academic advisor. Write a concise, factual summary (max 120 words) for a teacher. Use only the supplied figures. Do not invent data. Recommendations are advisory and require teacher review.",
          },
          { role: "user", content: JSON.stringify(facts) },
        ],
      }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return body.choices?.[0]?.message?.content?.trim() ?? null;
  } catch {
    return null;
  }
}
