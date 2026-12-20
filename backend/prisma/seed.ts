import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaClient, Role } from "@prisma/client";

const prisma = new PrismaClient();

const ADMIN_EMAIL = (
  process.env.SEED_ADMIN_EMAIL ?? "admin@meridian.academy"
).toLowerCase();
const ADMIN_PASSWORD = process.env.SEED_ADMIN_PASSWORD;

async function hash(pw: string) {
  return bcrypt.hash(pw, 12);
}

async function main() {
  if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
    throw new Error(
      "Set SEED_ADMIN_PASSWORD in backend/.env to a unique password of at least 12 characters before seeding.",
    );
  }

  console.log("Seeding Meridian Academy...");

  // ---------------------------------------------------------------- Settings
  await prisma.schoolSettings.upsert({
    where: { id: "singleton" },
    update: {},
    create: {
      id: "singleton",
      schoolName: "Meridian Academy",
      schoolMotto: "Every learner. Every possibility.",
      schoolAddress: "P.O. Box 4021, Nairobi",
      schoolPhone: "+254 700 000 000",
      schoolEmail: "info@meridian.academy",
      libraryLoanDays: 14,
      libraryMaxActiveLoans: 3,
      libraryMaxRenewals: 1,
      libraryFinePerDay: 10,
      libraryFineEnabled: true,
    },
  });

  // ---------------------------------------------------------------- Academic year
  const year = await prisma.academicYear.upsert({
    where: { name: "2026" },
    update: {},
    create: {
      name: "2026",
      startDate: new Date("2026-01-05"),
      endDate: new Date("2026-11-27"),
      isCurrent: true,
    },
  });

  const termDefs = [
    {
      name: "Term 1",
      startDate: new Date("2026-01-05"),
      endDate: new Date("2026-04-03"),
      isCurrent: false,
    },
    {
      name: "Term 2",
      startDate: new Date("2026-05-04"),
      endDate: new Date("2026-08-07"),
      isCurrent: false,
    },
    {
      name: "Term 3",
      startDate: new Date("2026-09-01"),
      endDate: new Date("2026-11-27"),
      isCurrent: true,
    },
  ];
  const terms = [];
  for (const t of termDefs) {
    terms.push(
      await prisma.term.upsert({
        where: {
          academicYearId_name: { academicYearId: year.id, name: t.name },
        },
        update: {},
        create: { ...t, academicYearId: year.id },
      }),
    );
  }
  const currentTerm = terms.find((t) => t.isCurrent)!;

  await prisma.schoolSettings.update({
    where: { id: "singleton" },
    data: { currentAcademicYearId: year.id, currentTermId: currentTerm.id },
  });

  // ---------------------------------------------------------------- Grading scale
  const gradingScale = await prisma.gradingScale.upsert({
    where: { name: "KCSE 8-4-4" },
    update: {},
    create: {
      name: "KCSE 8-4-4",
      isDefault: true,
      bands: {
        create: [
          {
            grade: "A",
            minScore: 80,
            maxScore: 100,
            points: 12,
            remark: "Excellent",
          },
          {
            grade: "A-",
            minScore: 75,
            maxScore: 79.99,
            points: 11,
            remark: "Very good",
          },
          {
            grade: "B+",
            minScore: 70,
            maxScore: 74.99,
            points: 10,
            remark: "Good",
          },
          {
            grade: "B",
            minScore: 65,
            maxScore: 69.99,
            points: 9,
            remark: "Good",
          },
          {
            grade: "B-",
            minScore: 60,
            maxScore: 64.99,
            points: 8,
            remark: "Fair",
          },
          {
            grade: "C+",
            minScore: 55,
            maxScore: 59.99,
            points: 7,
            remark: "Fair",
          },
          {
            grade: "C",
            minScore: 50,
            maxScore: 54.99,
            points: 6,
            remark: "Average",
          },
          {
            grade: "C-",
            minScore: 45,
            maxScore: 49.99,
            points: 5,
            remark: "Average",
          },
          {
            grade: "D+",
            minScore: 40,
            maxScore: 44.99,
            points: 4,
            remark: "Below average",
          },
          {
            grade: "D",
            minScore: 35,
            maxScore: 39.99,
            points: 3,
            remark: "Below average",
          },
          {
            grade: "D-",
            minScore: 30,
            maxScore: 34.99,
            points: 2,
            remark: "Poor",
          },
          {
            grade: "E",
            minScore: 0,
            maxScore: 29.99,
            points: 1,
            remark: "Very poor",
          },
        ],
      },
    },
  });

  // ---------------------------------------------------------------- Departments & subjects
  const deptDefs = [
    {
      name: "Mathematics",
      code: "MATH",
      description: "Numeracy and mathematical sciences",
    },
    {
      name: "Languages",
      code: "LANG",
      description: "English, Kiswahili and foreign languages",
    },
    {
      name: "Sciences",
      code: "SCI",
      description: "Biology, chemistry and physics",
    },
    {
      name: "Humanities",
      code: "HUM",
      description: "History, geography and religious education",
    },
    {
      name: "Business Studies",
      code: "BUS",
      description: "Business, accounting and economics",
    },
    {
      name: "Computer Studies and ICT",
      code: "ICT",
      description: "Computing and digital skills",
    },
    {
      name: "Technical and Applied Subjects",
      code: "TECH",
      description: "Agriculture and technical subjects",
    },
    {
      name: "Creative Arts and Sports",
      code: "ARTS",
      description: "Creative arts, music and physical education",
    },
  ];
  const departments: Record<string, { id: string }> = {};
  for (const d of deptDefs) {
    departments[d.name] = await prisma.department.upsert({
      where: { name: d.name },
      update: {},
      create: d,
    });
  }

  const subjectDefs = [
    { name: "Mathematics", code: "MAT", dept: "Mathematics" },
    { name: "English", code: "ENG", dept: "Languages" },
    { name: "Kiswahili", code: "KIS", dept: "Languages" },
    { name: "Biology", code: "BIO", dept: "Sciences" },
    { name: "Chemistry", code: "CHE", dept: "Sciences" },
    { name: "Physics", code: "PHY", dept: "Sciences" },
    { name: "History and Government", code: "HIS", dept: "Humanities" },
    { name: "Geography", code: "GEO", dept: "Humanities" },
    { name: "Business Studies", code: "BST", dept: "Business Studies" },
    { name: "Computer Studies", code: "CST", dept: "Computer Studies and ICT" },
    {
      name: "Agriculture",
      code: "AGR",
      dept: "Technical and Applied Subjects",
    },
    {
      name: "Physical Education",
      code: "PED",
      dept: "Creative Arts and Sports",
    },
  ];
  const subjects: Record<string, { id: string }> = {};
  for (const s of subjectDefs) {
    subjects[s.code] = await prisma.subject.upsert({
      where: { code: s.code },
      update: {},
      create: {
        name: s.name,
        code: s.code,
        departmentId: departments[s.dept].id,
      },
    });
  }

  // ---------------------------------------------------------------- Classes
  const classDefs = [
    { name: "Form 1A", yearLevel: 1, stream: "A" },
    { name: "Form 1B", yearLevel: 1, stream: "B" },
    { name: "Form 2A", yearLevel: 2, stream: "A" },
    { name: "Form 2B", yearLevel: 2, stream: "B" },
    { name: "Form 3A", yearLevel: 3, stream: "A" },
    { name: "Form 3B", yearLevel: 3, stream: "B" },
    { name: "Form 4A", yearLevel: 4, stream: "A" },
    { name: "Form 4B", yearLevel: 4, stream: "B" },
  ];
  const classes: Record<string, { id: string }> = {};
  for (const c of classDefs) {
    classes[c.name] = await prisma.classGroup.upsert({
      where: { name: c.name },
      update: {},
      create: { ...c, capacity: 45 },
    });
  }

  // ---------------------------------------------------------------- Classrooms
  for (const name of [
    "Room A1",
    "Room A2",
    "Room B1",
    "Room B2",
    "Lab 1",
    "Lab 2",
    "Library Hall",
    "Hall",
  ]) {
    await prisma.classroom.upsert({
      where: { name },
      update: {},
      create: { name, capacity: 45 },
    });
  }

  // ---------------------------------------------------------------- Users
  const adminHash = await hash(ADMIN_PASSWORD);
  // The seeded account is the system administrator: it is the one that can
  // create other accounts and change permissions.
  const admin = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { passwordHash: adminHash, isActive: true, role: Role.SUPER_ADMINISTRATOR },
    create: {
      name: "Meridian System Administrator",
      email: ADMIN_EMAIL,
      passwordHash: adminHash,
      role: Role.SUPER_ADMINISTRATOR,
    },
  });

  const demoPassword = await hash("Meridian2026!");

  // The institution administrator runs the school but cannot manage accounts or
  // permissions — that separation is what the audit trail protects.
  await prisma.user.upsert({
    where: { email: "schooladmin@meridian.academy" },
    update: { passwordHash: demoPassword, isActive: true },
    create: {
      name: "Anne Gathoni",
      email: "schooladmin@meridian.academy",
      passwordHash: demoPassword,
      role: Role.ADMINISTRATOR,
    },
  });

  async function makeStaff(opts: {
    email: string;
    name: string;
    role: Role;
    staffNumber: string;
    jobTitle: string;
    isTeaching?: boolean;
    dept?: string;
    isHod?: boolean;
    classTeacherOf?: string;
  }) {
    const [firstName, ...rest] = opts.name.split(" ");
    const lastName = rest.join(" ") || "Staff";
    const user = await prisma.user.upsert({
      where: { email: opts.email },
      update: {},
      create: {
        name: opts.name,
        email: opts.email,
        passwordHash: demoPassword,
        role: opts.role,
      },
    });
    const staff = await prisma.staff.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        staffNumber: opts.staffNumber,
        firstName,
        lastName,
        jobTitle: opts.jobTitle,
        isTeaching: opts.isTeaching ?? true,
        category: (opts.isTeaching ?? true) ? "TEACHING" : "NON_TEACHING",
      },
    });
    if (opts.dept) {
      await prisma.staffDepartment.upsert({
        where: {
          staffId_departmentId: {
            staffId: staff.id,
            departmentId: departments[opts.dept].id,
          },
        },
        update: { isHod: opts.isHod ?? false },
        create: {
          staffId: staff.id,
          departmentId: departments[opts.dept].id,
          isHod: opts.isHod ?? false,
        },
      });
    }
    if (opts.classTeacherOf) {
      await prisma.classGroup.update({
        where: { id: classes[opts.classTeacherOf].id },
        data: { classTeacherId: staff.id },
      });
    }
    return { user, staff };
  }

  const principal = await makeStaff({
    email: "principal@meridian.academy",
    name: "David Kamau",
    role: Role.PRINCIPAL,
    staffNumber: "ST-001",
    jobTitle: "Principal",
  });
  const deputy = await makeStaff({
    email: "deputy@meridian.academy",
    name: "Sarah Njoki",
    role: Role.DEPUTY_PRINCIPAL,
    staffNumber: "ST-002",
    jobTitle: "Deputy Principal",
  });
  const academicHod = await makeStaff({
    email: "academic@meridian.academy",
    name: "James Mwangi",
    role: Role.ACADEMIC_HOD,
    staffNumber: "ST-003",
    jobTitle: "Academic HOD",
  });
  const mathHod = await makeStaff({
    email: "math.hod@meridian.academy",
    name: "Grace Wanjiku",
    role: Role.DEPARTMENT_HOD,
    staffNumber: "ST-004",
    jobTitle: "HOD Mathematics",
    dept: "Mathematics",
    isHod: true,
  });
  const sciHod = await makeStaff({
    email: "sci.hod@meridian.academy",
    name: "Mary Achieng",
    role: Role.DEPARTMENT_HOD,
    staffNumber: "ST-005",
    jobTitle: "HOD Sciences",
    dept: "Sciences",
    isHod: true,
  });
  const seniorTeacher = await makeStaff({
    email: "senior@meridian.academy",
    name: "Peter Otieno",
    role: Role.SENIOR_TEACHER,
    staffNumber: "ST-006",
    jobTitle: "Senior Teacher",
    dept: "Sciences",
  });
  const classTeacher = await makeStaff({
    email: "classteacher@meridian.academy",
    name: "Faith Wambui",
    role: Role.CLASS_TEACHER,
    staffNumber: "ST-007",
    jobTitle: "Class Teacher",
    dept: "Languages",
    classTeacherOf: "Form 3A",
  });
  const teacher = await makeStaff({
    email: "teacher@meridian.academy",
    name: "Brian Kiptoo",
    role: Role.TEACHER,
    staffNumber: "ST-008",
    jobTitle: "Mathematics Teacher",
    dept: "Mathematics",
  });
  const gamesTeacher = await makeStaff({
    email: "games@meridian.academy",
    name: "Kevin Mutua",
    role: Role.GAMES_TEACHER,
    staffNumber: "ST-009",
    jobTitle: "Games Teacher",
    dept: "Creative Arts and Sports",
  });
  const librarian = await makeStaff({
    email: "librarian@meridian.academy",
    name: "Lydia Chebet",
    role: Role.LIBRARIAN,
    staffNumber: "ST-010",
    jobTitle: "School Librarian",
    isTeaching: false,
  });
  const nonTeaching = await makeStaff({
    email: "staff@meridian.academy",
    name: "Samuel Ochieng",
    role: Role.NON_TEACHING_STAFF,
    staffNumber: "ST-011",
    jobTitle: "Facilities Officer",
    isTeaching: false,
  });

  // Functional roles. Each one sees only the part of the school it runs.
  await makeStaff({
    email: "administrator@meridian.academy",
    name: "Grace Wanjiru",
    role: Role.SCHOOL_ADMINISTRATOR,
    staffNumber: "ST-017",
    jobTitle: "School Administrator",
    isTeaching: false,
  });
  await makeStaff({
    email: "admissions@meridian.academy",
    name: "Rose Atieno",
    role: Role.ADMISSION_OFFICER,
    staffNumber: "ST-012",
    jobTitle: "Admissions Officer",
    isTeaching: false,
  });
  await makeStaff({
    email: "bursar@meridian.academy",
    name: "Joseph Maina",
    role: Role.BURSAR,
    staffNumber: "ST-013",
    jobTitle: "School Bursar",
    isTeaching: false,
  });
  await makeStaff({
    email: "transport@meridian.academy",
    name: "Collins Barasa",
    role: Role.TRANSPORT_MANAGER,
    staffNumber: "ST-014",
    jobTitle: "Transport Manager",
    isTeaching: false,
  });
  await makeStaff({
    email: "hr@meridian.academy",
    name: "Naomi Kilonzo",
    role: Role.HR_MANAGER,
    staffNumber: "ST-015",
    jobTitle: "Human Resource Manager",
    isTeaching: false,
  });
  await makeStaff({
    email: "store@meridian.academy",
    name: "Dennis Owino",
    role: Role.STOREKEEPER,
    staffNumber: "ST-016",
    jobTitle: "Storekeeper",
    isTeaching: false,
  });

  // ---------------------------------------------------------------- Teacher assignments
  const assignmentDefs = [
    {
      staff: mathHod.staff.id,
      subject: "MAT",
      classes: ["Form 3A", "Form 4A"],
    },
    {
      staff: teacher.staff.id,
      subject: "MAT",
      classes: ["Form 1A", "Form 2A", "Form 3A"],
    },
    { staff: sciHod.staff.id, subject: "BIO", classes: ["Form 3A", "Form 4A"] },
    {
      staff: seniorTeacher.staff.id,
      subject: "CHE",
      classes: ["Form 3A", "Form 4A"],
    },
    { staff: classTeacher.staff.id, subject: "ENG", classes: ["Form 3A"] },
    {
      staff: gamesTeacher.staff.id,
      subject: "PED",
      classes: ["Form 1A", "Form 2A"],
    },
  ];
  for (const a of assignmentDefs) {
    for (const c of a.classes) {
      await prisma.teacherAssignment.upsert({
        where: {
          staffId_subjectId_classId: {
            staffId: a.staff,
            subjectId: subjects[a.subject].id,
            classId: classes[c].id,
          },
        },
        update: {},
        create: {
          staffId: a.staff,
          subjectId: subjects[a.subject].id,
          classId: classes[c].id,
          academicYearId: year.id,
          lessonsPerWeek: 5,
        },
      });
    }
  }

  // ---------------------------------------------------------------- Students
  const studentDefs = [
    { first: "Amina", last: "Njeri", cls: "Form 3A", gender: "Female" },
    { first: "Brian", last: "Otieno", cls: "Form 3A", gender: "Male" },
    { first: "Faith", last: "Wambui", cls: "Form 3A", gender: "Female" },
    { first: "Kevin", last: "Kiptoo", cls: "Form 3A", gender: "Male" },
    { first: "Lydia", last: "Chebet", cls: "Form 3A", gender: "Female" },
    { first: "Daniel", last: "Mwangi", cls: "Form 3A", gender: "Male" },
    { first: "Grace", last: "Akinyi", cls: "Form 3A", gender: "Female" },
    { first: "Samuel", last: "Kariuki", cls: "Form 3A", gender: "Male" },
    { first: "Mercy", last: "Wanjala", cls: "Form 4A", gender: "Female" },
    { first: "John", last: "Kamau", cls: "Form 4A", gender: "Male" },
    { first: "Esther", last: "Nyambura", cls: "Form 2A", gender: "Female" },
    { first: "Victor", last: "Omondi", cls: "Form 2A", gender: "Male" },
    { first: "Cynthia", last: "Achieng", cls: "Form 1A", gender: "Female" },
    { first: "Dennis", last: "Mutua", cls: "Form 1A", gender: "Male" },
  ];

  const students = [];
  let seq = 1;
  for (const s of studentDefs) {
    const admissionNumber = `MA-2026-${String(seq).padStart(4, "0")}`;
    const email = `${s.first.toLowerCase()}.${s.last.toLowerCase()}@student.meridian.academy`;
    const user = await prisma.user.upsert({
      where: { email },
      update: {},
      create: {
        name: `${s.first} ${s.last}`,
        email,
        passwordHash: demoPassword,
        role: Role.STUDENT,
      },
    });
    const student = await prisma.student.upsert({
      where: { userId: user.id },
      update: {},
      create: {
        userId: user.id,
        admissionNumber,
        firstName: s.first,
        lastName: s.last,
        gender: s.gender,
        classId: classes[s.cls].id,
        guardians: {
          create: [
            {
              name: `${s.last} Guardian`,
              relationship: "Parent",
              phone: "+254700000000",
              isPrimary: true,
              isEmergency: true,
            },
          ],
        },
      },
    });
    await prisma.studentEnrollment.upsert({
      where: {
        studentId_academicYearId: {
          studentId: student.id,
          academicYearId: year.id,
        },
      },
      update: {},
      create: {
        studentId: student.id,
        classId: classes[s.cls].id,
        academicYearId: year.id,
      },
    });
    await prisma.studentFeeAccount.upsert({
      where: { studentId: student.id },
      update: {},
      create: {
        studentId: student.id,
        academicYearId: year.id,
        totalBilled: 45000,
        totalPaid: 30000,
        balance: 15000,
      },
    });
    students.push(student);
    seq++;
  }

  // ---------------------------------------------------------------- Attendance (last 10 school days)
  const today = new Date();
  for (let d = 0; d < 10; d++) {
    const date = new Date(
      Date.UTC(
        today.getUTCFullYear(),
        today.getUTCMonth(),
        today.getUTCDate() - d,
      ),
    );
    if (date.getUTCDay() === 0 || date.getUTCDay() === 6) continue;
    for (const s of students) {
      const roll = Math.random();
      const status = roll > 0.92 ? "ABSENT" : roll > 0.88 ? "LATE" : "PRESENT";
      await prisma.attendance.upsert({
        where: {
          studentId_date_session: {
            studentId: s.id,
            date,
            session: "FULL_DAY",
          },
        },
        update: {},
        create: {
          studentId: s.id,
          classId: s.classId,
          date,
          session: "FULL_DAY",
          status: status as never,
          recordedById: classTeacher.user.id,
        },
      });
    }
  }

  // ---------------------------------------------------------------- Examination with marks
  const exam = await prisma.examination.upsert({
    where: { id: "seed-exam-midterm-2026" },
    update: {},
    create: {
      id: "seed-exam-midterm-2026",
      title: "Term 3 Mid-Term Assessment",
      type: "MIDTERM",
      academicYearId: year.id,
      termId: currentTerm.id,
      status: "MARKING",
      startsAt: new Date("2026-10-12"),
      endsAt: new Date("2026-10-16"),
      gradingScaleId: gradingScale.id,
      createdById: academicHod.user.id,
      approvals: {
        create: [
          { stage: "DEPARTMENT_HOD" },
          { stage: "ACADEMIC_HOD" },
          { stage: "PRINCIPAL" },
        ],
      },
    },
  });

  const examSubjects = [
    { subject: "MAT", class: "Form 3A" },
    { subject: "ENG", class: "Form 3A" },
    { subject: "BIO", class: "Form 3A" },
    { subject: "CHE", class: "Form 3A" },
  ];
  const form3a = students.filter((s) => s.classId === classes["Form 3A"].id);
  for (const es of examSubjects) {
    const created = await prisma.examinationSubject.upsert({
      where: {
        examinationId_subjectId_classId: {
          examinationId: exam.id,
          subjectId: subjects[es.subject].id,
          classId: classes[es.class].id,
        },
      },
      update: {},
      create: {
        examinationId: exam.id,
        subjectId: subjects[es.subject].id,
        classId: classes[es.class].id,
        maxScore: 100,
        examDate: new Date("2026-10-13"),
        paperSubmitted: true,
        moderationStatus: "MODERATED",
        marksStatus: "SUBMITTED",
      },
    });
    for (const s of form3a) {
      const score = Math.round(45 + Math.random() * 50);
      const band =
        score >= 80
          ? "A"
          : score >= 70
            ? "B+"
            : score >= 60
              ? "B-"
              : score >= 50
                ? "C"
                : "D";
      await prisma.studentMark.upsert({
        where: {
          examinationSubjectId_studentId: {
            examinationSubjectId: created.id,
            studentId: s.id,
          },
        },
        update: {},
        create: {
          examinationSubjectId: created.id,
          studentId: s.id,
          score,
          grade: band,
          status: "SUBMITTED",
          enteredById: teacher.user.id,
        },
      });
    }
  }

  // ---------------------------------------------------------------- Syllabus
  const syllabus = await prisma.syllabus.upsert({
    where: { id: "seed-syllabus-mat" },
    update: {},
    create: {
      id: "seed-syllabus-mat",
      subjectId: subjects.MAT.id,
      title: "Form 3 Mathematics Syllabus",
      topics: {
        create: [
          { title: "Quadratic Expressions", orderIndex: 1, plannedWeek: 1 },
          { title: "Approximations and Errors", orderIndex: 2, plannedWeek: 3 },
          { title: "Trigonometry", orderIndex: 3, plannedWeek: 5 },
          { title: "Surds", orderIndex: 4, plannedWeek: 7 },
          {
            title: "Circles: Chords and Tangents",
            orderIndex: 5,
            plannedWeek: 9,
          },
        ],
      },
    },
    include: { topics: true },
  });
  for (const [i, topic] of syllabus.topics.entries()) {
    await prisma.syllabusCoverage.upsert({
      where: {
        topicId_classId_termId: {
          topicId: topic.id,
          classId: classes["Form 3A"].id,
          termId: currentTerm.id,
        },
      },
      update: {},
      create: {
        topicId: topic.id,
        classId: classes["Form 3A"].id,
        termId: currentTerm.id,
        status: i < 3 ? "COMPLETED" : i === 3 ? "IN_PROGRESS" : "NOT_STARTED",
        completedAt: i < 3 ? new Date() : null,
        updatedById: mathHod.user.id,
      },
    });
  }

  // ---------------------------------------------------------------- Timetable
  const existingTimetable = await prisma.timetable.findFirst({
    where: { name: "Form 3A Weekly Timetable" },
  });
  if (!existingTimetable) {
    const periods: {
      dayOfWeek: number;
      startTime: string;
      endTime: string;
      subjectId: string;
      classId: string;
      teacherId: string;
    }[] = [];
    const slots = [
      ["08:00", "08:40"],
      ["08:40", "09:20"],
      ["09:20", "10:00"],
      ["10:40", "11:20"],
      ["11:20", "12:00"],
      ["12:00", "12:40"],
      ["14:00", "14:40"],
      ["14:40", "15:20"],
    ];
    const rotation = [
      { subject: "MAT", teacher: mathHod.staff.id },
      { subject: "ENG", teacher: classTeacher.staff.id },
      { subject: "BIO", teacher: sciHod.staff.id },
      { subject: "CHE", teacher: seniorTeacher.staff.id },
    ];
    for (let day = 1; day <= 5; day++) {
      slots.forEach(([start, end], idx) => {
        const r = rotation[(day + idx) % rotation.length];
        periods.push({
          dayOfWeek: day,
          startTime: start,
          endTime: end,
          subjectId: subjects[r.subject].id,
          classId: classes["Form 3A"].id,
          teacherId: r.teacher,
        });
      });
    }
    await prisma.timetable.create({
      data: {
        name: "Form 3A Weekly Timetable",
        type: "LESSON",
        academicYearId: year.id,
        termId: currentTerm.id,
        classId: classes["Form 3A"].id,
        status: "PUBLISHED",
        createdById: academicHod.user.id,
        approvedById: academicHod.user.id,
        approvedAt: new Date(),
        publishedAt: new Date(),
        periods: { create: periods },
      },
    });
  }

  // ---------------------------------------------------------------- Library
  const categories = [
    "Sciences",
    "Mathematics",
    "Languages",
    "Humanities",
    "ICT",
    "Reference",
  ];
  const categoryMap: Record<string, { id: string }> = {};
  for (const c of categories) {
    categoryMap[c] = await prisma.bookCategory.upsert({
      where: { name: c },
      update: {},
      create: { name: c },
    });
  }

  const bookDefs = [
    {
      title: "Introduction to Biology",
      authors: "M. K. Otieno",
      category: "Sciences",
      subject: "BIO",
      copies: 5,
      shelf: "A-01",
    },
    {
      title: "Essential Mathematics 3",
      authors: "A. W. Kariuki",
      category: "Mathematics",
      subject: "MAT",
      copies: 6,
      shelf: "B-02",
    },
    {
      title: "Modern English Reader",
      authors: "J. N. Wambui",
      category: "Languages",
      subject: "ENG",
      copies: 4,
      shelf: "C-01",
    },
    {
      title: "East African History",
      authors: "P. M. Maina",
      category: "Humanities",
      subject: "HIS",
      copies: 3,
      shelf: "D-03",
    },
    {
      title: "Computer Science Basics",
      authors: "R. K. Mwangi",
      category: "ICT",
      subject: "CST",
      copies: 4,
      shelf: "E-01",
    },
    {
      title: "Chemistry Practicals Handbook",
      authors: "L. A. Odhiambo",
      category: "Sciences",
      subject: "CHE",
      copies: 3,
      shelf: "A-04",
    },
    {
      title: "Kiswahili Fasihi",
      authors: "S. M. Njoroge",
      category: "Languages",
      subject: "KIS",
      copies: 2,
      shelf: "C-05",
    },
    {
      title: "Geography Fieldwork Guide",
      authors: "T. W. Karanja",
      category: "Humanities",
      subject: "GEO",
      copies: 2,
      shelf: "D-01",
    },
  ];

  const books = [];
  for (const [i, b] of bookDefs.entries()) {
    const catalogCode = `LIB-${String(i + 1).padStart(4, "0")}`;
    let book = await prisma.libraryBook.findUnique({ where: { catalogCode } });
    if (!book) {
      book = await prisma.libraryBook.create({
        data: {
          catalogCode,
          title: b.title,
          authors: b.authors,
          categoryId: categoryMap[b.category].id,
          subjectId: subjects[b.subject]?.id,
          resourceType: "PHYSICAL",
          description: `${b.title} — a core resource for the ${b.category} department.`,
          copies: {
            create: Array.from({ length: b.copies }, (_, n) => ({
              copyCode: `${catalogCode}-C${String(n + 1).padStart(2, "0")}`,
              shelfLocation: b.shelf,
            })),
          },
        },
      });
    }
    books.push(book);
  }

  // A sample active loan
  const firstCopy = await prisma.bookCopy.findFirst({
    where: { bookId: books[0].id, status: "AVAILABLE" },
  });
  if (firstCopy && students[0]) {
    const existingLoan = await prisma.libraryLoan.findFirst({
      where: { copyId: firstCopy.id, status: { in: ["ON_LOAN", "OVERDUE"] } },
    });
    if (!existingLoan) {
      await prisma.libraryLoan.create({
        data: {
          copyId: firstCopy.id,
          bookId: books[0].id,
          borrowerId: students[0].id,
          issuedById: librarian.user.id,
          dueAt: new Date(Date.now() + 7 * 86400000),
        },
      });
      await prisma.bookCopy.update({
        where: { id: firstCopy.id },
        data: { status: "ON_LOAN" },
      });
    }
  }

  // ---------------------------------------------------------------- Sports
  const football = await prisma.sport.upsert({
    where: { name: "Football" },
    update: {},
    create: { name: "Football", season: "2026" },
  });
  await prisma.sport.upsert({
    where: { name: "Basketball" },
    update: {},
    create: { name: "Basketball", season: "2026" },
  });
  await prisma.sport.upsert({
    where: { name: "Athletics" },
    update: {},
    create: { name: "Athletics", season: "2026" },
  });
  const team = await prisma.sportsTeam.upsert({
    where: { name_sportId: { name: "Meridian FC", sportId: football.id } },
    update: {},
    create: {
      name: "Meridian FC",
      sportId: football.id,
      coachId: gamesTeacher.user.id,
      category: "Senior",
    },
  });
  for (const s of students.slice(0, 6)) {
    await prisma.teamMembership.upsert({
      where: { teamId_studentId: { teamId: team.id, studentId: s.id } },
      update: {},
      create: { teamId: team.id, studentId: s.id, position: "Player" },
    });
  }
  await prisma.equipment.upsert({
    where: { id: "seed-equipment-balls" },
    update: {},
    create: {
      id: "seed-equipment-balls",
      name: "Football",
      category: "Balls",
      quantity: 12,
    },
  });

  // ---------------------------------------------------------------- Vacancies
  const vacancyDefs = [
    {
      title: "ICT Technician",
      department: "ICT",
      category: "ICT Support",
      description: "Maintain school devices and support staff with technology.",
      requirements: "Diploma in IT or related field. Two years experience.",
    },
    {
      title: "School Secretary",
      department: "Administration",
      category: "Administration",
      description: "Provide administrative support to the school office.",
      requirements:
        "Diploma in secretarial studies. Excellent communication skills.",
    },
    {
      title: "Laboratory Technician",
      department: "Sciences",
      category: "Laboratory Support",
      description: "Prepare and maintain laboratory equipment and materials.",
      requirements: "Certificate in laboratory technology.",
    },
  ];
  for (const [i, v] of vacancyDefs.entries()) {
    const reference = `VAC-2026-${String(i + 1).padStart(3, "0")}`;
    await prisma.jobVacancy.upsert({
      where: { reference },
      update: {},
      create: {
        reference,
        title: v.title,
        department: v.department,
        jobCategory: v.category,
        description: v.description,
        requirements: v.requirements,
        positions: 1,
        location: "Main Campus",
        closingDate: new Date(Date.now() + 30 * 86400000),
        status: "PUBLISHED",
        createdById: admin.id,
      },
    });
  }

  // ---------------------------------------------------------------- Announcements & events
  const announcementCount = await prisma.announcement.count();
  if (announcementCount === 0) {
    await prisma.announcement.createMany({
      data: [
        {
          title: "Mid-term assessment schedule published",
          body: "Review the published examination timetable and confirm any clashes with your class.",
          category: "ACADEMIC",
          audience: "ALL",
          isPublished: true,
          publishedAt: new Date(),
          authorId: academicHod.user.id,
        },
        {
          title: "Library return reminders",
          body: "Please return borrowed titles by their listed due dates to avoid fines.",
          category: "LIBRARY",
          audience: "STUDENTS",
          isPublished: true,
          publishedAt: new Date(),
          authorId: librarian.user.id,
        },
        {
          title: "Inter-house sports registration",
          body: "Team coordinators should submit final participant lists this week.",
          category: "SPORTS",
          audience: "ALL",
          isPublished: true,
          publishedAt: new Date(),
          authorId: gamesTeacher.user.id,
        },
      ],
    });
  }

  const eventCount = await prisma.schoolEvent.count();
  if (eventCount === 0) {
    await prisma.schoolEvent.createMany({
      data: [
        {
          title: "Mid-term assessment window",
          type: "EXAMINATION",
          startsAt: new Date(Date.now() + 5 * 86400000),
          location: "Main Hall",
          createdById: academicHod.user.id,
        },
        {
          title: "Inter-house sports day",
          type: "SPORTS",
          startsAt: new Date(Date.now() + 12 * 86400000),
          location: "School Grounds",
          createdById: gamesTeacher.user.id,
        },
        {
          title: "Parents meeting",
          type: "MEETING",
          startsAt: new Date(Date.now() + 20 * 86400000),
          location: "Assembly Hall",
          createdById: principal.user.id,
        },
      ],
    });
  }

  // ---------------------------------------------------------------- Staff tasks
  const taskCount = await prisma.staffTask.count();
  if (taskCount === 0) {
    await prisma.staffTask.createMany({
      data: [
        {
          title: "Inspect laboratory equipment",
          description: "Check all lab equipment and report damaged items.",
          status: "ASSIGNED",
          priority: "HIGH",
          dueAt: new Date(Date.now() + 2 * 86400000),
          assignedById: deputy.user.id,
          assignedToId: nonTeaching.user.id,
        },
        {
          title: "Prepare assembly hall",
          description: "Set up chairs for the parents meeting.",
          status: "IN_PROGRESS",
          priority: "NORMAL",
          dueAt: new Date(Date.now() + 5 * 86400000),
          assignedById: deputy.user.id,
          assignedToId: nonTeaching.user.id,
        },
      ],
    });
  }

  // ---------------------------------------------------------------- Assignments
  const assignmentCount = await prisma.assignment.count();
  if (assignmentCount === 0) {
    const now = Date.now();
    const form3aStudents = students.filter((s) => s.classId === classes["Form 3A"].id);
    const seeded = [
      {
        title: "Quadratic equations worksheet",
        description:
          "Complete exercises 12.1 to 12.4. Show every step, including the discriminant calculation.",
        instructions: "Write on foolscap paper and submit before the lesson on Monday.",
        type: "HOMEWORK",
        subjectCode: "MAT",
        totalMarks: 20,
        dueInDays: 3,
        allowLateSubmission: true,
        teacherId: teacher.staff.id,
        content: (name: string) =>
          `Worked all exercises in 12.1-12.4. Answers attached in the exercise book. — ${name}`,
        marks: [18, 15, 12],
      },
      {
        title: "Essay: The role of technology in education",
        description:
          "Write a 500-word argumentative essay. Use at least three supporting points and a clear conclusion.",
        instructions: "Typed or neatly handwritten. Cite any sources.",
        type: "ASSIGNMENT",
        subjectCode: "ENG",
        totalMarks: 30,
        dueInDays: -2,
        allowLateSubmission: false,
        teacherId: classTeacher.staff.id,
        content: () => "Essay submitted in the class folder.",
        marks: [26, 22],
      },
      {
        title: "Photosynthesis practical report",
        description:
          "Write up the leaf-starch experiment: aim, apparatus, method, observations and conclusion.",
        instructions: "Diagrams must be drawn in pencil.",
        type: "PRACTICAL",
        subjectCode: "BIO",
        totalMarks: 25,
        dueInDays: 6,
        allowLateSubmission: false,
        teacherId: sciHod.staff.id,
        content: null,
        marks: [],
      },
    ];

    for (const def of seeded) {
      const created = await prisma.assignment.create({
        data: {
          title: def.title,
          description: def.description,
          instructions: def.instructions,
          type: def.type,
          classId: classes["Form 3A"].id,
          subjectId: subjects[def.subjectCode].id,
          teacherId: def.teacherId,
          createdById: academicHod.user.id,
          totalMarks: def.totalMarks,
          assignedAt: new Date(now - 5 * 86400000),
          dueAt: new Date(now + def.dueInDays * 86400000),
          allowLateSubmission: def.allowLateSubmission,
        },
      });

      if (!def.content) continue;
      for (const [index, student] of form3aStudents.slice(0, 4).entries()) {
        const name = `${student.firstName} ${student.lastName}`;
        const mark = def.marks[index];
        await prisma.assignmentSubmission.create({
          data: {
            assignmentId: created.id,
            studentId: student.id,
            content: def.content(name),
            submittedAt: new Date(now + (def.dueInDays - 1) * 86400000),
            state: def.dueInDays < 0 ? "LATE" : "ON_TIME",
            score: mark,
            grade:
              mark === undefined
                ? null
                : mark / def.totalMarks >= 0.8
                  ? "A"
                  : mark / def.totalMarks >= 0.6
                    ? "B"
                    : "C",
            feedback: mark === undefined ? null : "Good structure. Tighten the conclusion.",
            markedAt: mark === undefined ? null : new Date(now - 86400000),
            markedById: academicHod.user.id,
          },
        });
      }
    }
  }

  console.log("\nSeed complete.");
  console.log("--------------------------------------------------");
  console.log("Demo accounts (password: Meridian2026!)");
  console.log(
    `  Administrator : ${ADMIN_EMAIL} (password from SEED_ADMIN_PASSWORD)`,
  );
  console.log("  Principal     : principal@meridian.academy");
  console.log("  Deputy        : deputy@meridian.academy");
  console.log("  Academic HOD  : academic@meridian.academy");
  console.log("  Dept HOD      : math.hod@meridian.academy");
  console.log("  Senior Teacher: senior@meridian.academy");
  console.log("  Class Teacher : classteacher@meridian.academy");
  console.log("  Teacher       : teacher@meridian.academy");
  console.log("  Games Teacher : games@meridian.academy");
  console.log("  Librarian     : librarian@meridian.academy");
  console.log("  Non-teaching  : staff@meridian.academy");
  console.log("  Student       : amina.njeri@student.meridian.academy");
  console.log("--------------------------------------------------");
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
