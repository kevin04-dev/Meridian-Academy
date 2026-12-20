export type Role =
  | "SUPER_ADMINISTRATOR"
  | "ADMINISTRATOR"
  | "PRINCIPAL"
  | "DEPUTY_PRINCIPAL"
  | "ACADEMIC_HOD"
  | "DEPARTMENT_HOD"
  | "SENIOR_TEACHER"
  | "CLASS_TEACHER"
  | "TEACHER"
  | "GAMES_TEACHER"
  | "LIBRARIAN"
  | "ADMISSION_OFFICER"
  | "BURSAR"
  | "TRANSPORT_MANAGER"
  | "HR_MANAGER"
  | "STOREKEEPER"
  | "NON_TEACHING_STAFF"
  | "STUDENT"
  | "PARENT";

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  roles: Role[];
  departmentIds: string[];
  classIds: string[];
  studentId?: string;
  staffId?: string;
  parentId?: string;
  previewRole?: Role;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken: string;
  expiresAt: string;
  user: AuthUser;
  mustChangePassword: boolean;
}

export interface PageMeta {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
  unread?: number;
  /** Extra aggregates some list endpoints return alongside the page. */
  totals?: { billed: number; paid: number; outstanding: number };
  totalAmount?: number;
  totalArrears?: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

// ---------------------------------------------------------------- Domain
export interface Student {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  gender?: string | null;
  dateOfBirth?: string | null;
  classId?: string | null;
  status: string;
  isActive: boolean;
  address?: string | null;
  admissionDate: string;
  user: { id: string; name: string; email: string; isActive: boolean };
  class?: { id: string; name: string } | null;
}

export interface StaffMember {
  id: string;
  staffNumber: string;
  firstName: string;
  lastName: string;
  jobTitle?: string | null;
  isTeaching: boolean;
  employmentStatus: string;
  user: {
    id: string;
    name: string;
    email: string;
    role: Role;
    isActive: boolean;
  };
  departments: { department: { id: string; name: string }; isHod: boolean }[];
  _count?: { assignments: number };
}

export interface ParentChild {
  relationship: string;
  isPrimary: boolean;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    admissionNumber: string;
    status: string;
    class?: { name: string } | null;
    feeAccount?: { balance: number; totalBilled: number; totalPaid: number } | null;
  };
}

export interface Parent {
  id: string;
  firstName: string;
  lastName: string;
  phone: string;
  alternatePhone?: string | null;
  occupation?: string | null;
  address?: string | null;
  isVerified: boolean;
  user?: {
    id: string;
    email: string;
    isActive: boolean;
    lastLoginAt?: string | null;
  };
  children: ParentChild[];
  _count?: { children: number };
}

export interface ClassGroup {
  id: string;
  name: string;
  yearLevel?: number | null;
  stream?: string | null;
  capacity?: number | null;
  isActive: boolean;
  classTeacher?: {
    id: string;
    firstName: string;
    lastName: string;
    user: { name: string };
  } | null;
  _count?: { students: number; assignments: number };
}

export interface Department {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  isActive: boolean;
  _count?: { subjects: number; staff: number };
  staff?: {
    staff: {
      id: string;
      firstName: string;
      lastName: string;
      user: { name: string };
    };
  }[];
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  departmentId: string;
  isActive: boolean;
  department?: { id: string; name: string };
  _count?: { assignments: number };
}

export interface AcademicYear {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  terms: Term[];
}

export interface Term {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  academicYearId: string;
}

export interface Examination {
  id: string;
  title: string;
  type: string;
  status: string;
  startsAt: string;
  endsAt?: string | null;
  academicYear?: { name: string };
  term?: { name: string } | null;
  _count?: { subjects: number };
  approvals?: { stage: string; decision: string }[];
}

export interface LibraryBook {
  id: string;
  catalogCode: string;
  title: string;
  authors: string;
  isbn?: string | null;
  publisher?: string | null;
  publicationYear?: number | null;
  language: string;
  description?: string | null;
  coverImageUrl?: string | null;
  resourceType: string;
  isReferenceOnly: boolean;
  category?: { id: string; name: string } | null;
  availableCopies: number;
  totalCopies: number;
  hasDigital: boolean;
  availabilityLabel: string;
  _count?: { copies: number; digitalResources: number };
}

export interface LibraryLoan {
  id: string;
  issuedAt: string;
  dueAt: string;
  returnedAt?: string | null;
  status: string;
  renewalsCount: number;
  book: { id: string; title: string; authors?: string };
  copy: { id: string; copyCode: string; shelfLocation?: string | null };
  borrower?: {
    id: string;
    firstName: string;
    lastName: string;
    admissionNumber: string;
    class?: { name: string } | null;
  };
  issuedBy?: { name: string };
  fine?: { amount: number; isPaid: boolean } | null;
}

export interface DigitalResource {
  id: string;
  title: string;
  description?: string | null;
  format: string;
  accessPolicy: string;
  status: string;
  coverImageUrl?: string | null;
  downloadAllowed: boolean;
  fileSizeBytes?: number | null;
  publishedAt?: string | null;
  allowedRoles: Role[];
  allowedClassIds: string[];
  accessExpiresAt?: string | null;
  book?: { id: string; title: string; authors: string } | null;
  subject?: { id: string; name: string } | null;
  _count?: { readingProgress: number };
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  category: string;
  audience: string;
  isPublished: boolean;
  publishedAt?: string | null;
  author?: { name: string; role: Role };
  class?: { name: string } | null;
  department?: { name: string } | null;
}

export interface Notification {
  id: string;
  title: string;
  body?: string | null;
  type: string;
  link?: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface SchoolEvent {
  id: string;
  title: string;
  description?: string | null;
  type: string;
  startsAt: string;
  endsAt?: string | null;
  location?: string | null;
}

export interface JobVacancy {
  id: string;
  reference: string;
  title: string;
  department: string;
  jobCategory?: string | null;
  description: string;
  requirements: string;
  qualifications?: string | null;
  experienceYears?: number | null;
  positions: number;
  employmentType: string;
  location?: string | null;
  salaryRange?: string | null;
  opensAt: string;
  closingDate?: string | null;
  status: string;
  requiredDocuments: string[];
  _count?: { applications: number };
}

export interface JobApplication {
  id: string;
  reference: string;
  applicantName: string;
  applicantEmail: string;
  phone: string;
  status: string;
  createdAt: string;
  vacancy?: { id: string; title: string; department: string };
  _count?: { documents: number; reviews: number };
}

export interface StaffTask {
  id: string;
  title: string;
  description?: string | null;
  instructions?: string | null;
  status: string;
  priority: string;
  dueAt?: string | null;
  completionNotes?: string | null;
  assignedBy?: { name: string };
  assignedTo?: { id: string; name: string; role: Role };
  _count?: { comments: number };
}

export interface StaffRequest {
  id: string;
  type: string;
  title: string;
  description?: string | null;
  status: string;
  priority: string;
  response?: string | null;
  createdAt: string;
  raisedBy?: { name: string; role: Role };
  handledBy?: { name: string } | null;
}

export interface DisciplineCase {
  id: string;
  category: string;
  severity: string;
  description: string;
  status: string;
  occurredAt: string;
  resolution?: string | null;
  student: {
    id: string;
    firstName: string;
    lastName: string;
    admissionNumber: string;
    class?: { name: string } | null;
  };
  reportedBy?: { name: string };
  assignedTo?: { name: string } | null;
  _count?: { actions: number };
}

export interface SportsTeam {
  id: string;
  name: string;
  category?: string | null;
  isActive: boolean;
  sport: { id: string; name: string };
  coach?: { id: string; name: string } | null;
  _count?: { members: number; fixtures: number };
}

export interface Timetable {
  id: string;
  name: string;
  type: string;
  status: string;
  version: number;
  class?: { id: string; name: string } | null;
  academicYear?: { name: string };
  _count?: { periods: number; conflicts: number };
}

export interface TimetablePeriod {
  id: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isBreak: boolean;
  label?: string | null;
  subject?: { id: string; name: string; code: string } | null;
  class?: { id: string; name: string } | null;
  teacher?: { id: string; firstName: string; lastName: string } | null;
  classroom?: { id: string; name: string } | null;
}

export interface AttendanceRecord {
  id: string;
  date: string;
  status: string;
  reason?: string | null;
  note?: string | null;
  session: string;
}

export interface SchoolSettings {
  id: string;
  schoolName: string;
  schoolMotto?: string | null;
  schoolAddress?: string | null;
  schoolPhone?: string | null;
  schoolEmail?: string | null;
  logoUrl?: string | null;
  currentAcademicYearId?: string | null;
  currentTermId?: string | null;
  lessonDurationMinutes: number;
  schoolStartTime: string;
  schoolEndTime: string;
  breakStartTime: string;
  breakEndTime: string;
  libraryLoanDays: number;
  libraryMaxActiveLoans: number;
  libraryMaxRenewals: number;
  libraryFinePerDay: number;
  libraryFineEnabled: boolean;
  allowApplicationsToClosedVacancies: boolean;
}

export interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
  createdAt: string;
  actor?: { name: string; role: Role; email: string } | null;
}

// ---------------------------------------------------------------- Assignments
export type AssignmentType =
  | "HOMEWORK"
  | "ASSIGNMENT"
  | "PROJECT"
  | "PRACTICAL"
  | "REVISION";

export interface AssignmentAttachment {
  name: string;
  url: string;
  sizeBytes?: number;
}

export interface Assignment {
  id: string;
  title: string;
  description?: string | null;
  instructions?: string | null;
  type: AssignmentType;
  classId: string;
  subjectId: string;
  totalMarks: number;
  assignedAt: string;
  dueAt: string;
  allowLateSubmission: boolean;
  attachments: AssignmentAttachment[];
  isPublished: boolean;
  class: { id: string; name: string };
  subject: { id: string; name: string; code: string };
  teacher?: { id: string; firstName: string; lastName: string } | null;
  _count?: { submissions: number };
}

export interface AssignmentSubmission {
  id: string;
  assignmentId: string;
  studentId: string;
  content?: string | null;
  attachments: AssignmentAttachment[];
  submittedAt: string;
  state: "ON_TIME" | "LATE";
  score?: number | null;
  grade?: string | null;
  feedback?: string | null;
  markedAt?: string | null;
  student?: {
    id: string;
    firstName: string;
    lastName: string;
    admissionNumber: string;
  };
  markedBy?: { name: string } | null;
}

export interface MyAssignment extends Assignment {
  submission: {
    id: string;
    content: string | null;
    submittedAt: string;
    state: "ON_TIME" | "LATE";
    score: number | null;
    grade: string | null;
    feedback: string | null;
    markedAt: string | null;
  } | null;
  status: "PENDING" | "OVERDUE" | "SUBMITTED" | "MARKED";
}

export interface AssignmentRosterRow {
  student: {
    id: string;
    firstName: string;
    lastName: string;
    admissionNumber: string;
  };
  submitted: boolean;
  state: "PENDING" | "MISSING" | "SUBMITTED" | "MARKED";
  submission: AssignmentSubmission | null;
}
