import {
  LayoutDashboard,
  GraduationCap,
  Building2,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  FileSpreadsheet,
  Wallet,
  Library,
  Trophy,
  ListChecks,
  UserSearch,
  BarChart3,
  Settings,
  Bell,
  CalendarRange,
  School,
  ClipboardList,
  BookMarked,
  MonitorPlay,
  UserCog,
  Megaphone,
  FileText,
  Search,
  Award,
  HeartHandshake,
  Dumbbell,
  Package,
  Inbox,
  UserRound,
  ScrollText,
  Layers,
  Clock,
  Bus,
  BedDouble,
  Boxes,
  ShoppingCart,
  Stethoscope,
  Banknote,
  FolderOpen,
  UserCheck,
  MessageSquareWarning,
  BrainCircuit,
  MessagesSquare,
  UserPlus,
  Sparkles,
  Receipt,
  TrendingUp,
  Users,
  Contact,
  Briefcase,
  Baby,
  PenLine,
  ShieldCheck,
} from "lucide-react";
import type { Role } from "../types";

export const roleLabels: Record<Role, string> = {
  SUPER_ADMINISTRATOR: "System Administrator",
  ADMINISTRATOR: "School Administrator",
  PRINCIPAL: "Principal",
  DEPUTY_PRINCIPAL: "Deputy Principal",
  ACADEMIC_HOD: "Academic HOD",
  DEPARTMENT_HOD: "Department HOD",
  SENIOR_TEACHER: "Senior Teacher",
  CLASS_TEACHER: "Class Teacher",
  TEACHER: "Teacher",
  GAMES_TEACHER: "Games Teacher",
  LIBRARIAN: "Librarian",
  ADMISSION_OFFICER: "Admissions Officer",
  BURSAR: "Bursar / Accountant",
  TRANSPORT_MANAGER: "Transport Manager",
  HR_MANAGER: "Human Resource Manager",
  STOREKEEPER: "Storekeeper",
  NON_TEACHING_STAFF: "Non-Teaching Staff",
  STUDENT: "Student",
  PARENT: "Parent / Guardian",
};

export const roleShortLabels: Record<Role, string> = {
  SUPER_ADMINISTRATOR: "System Admin",
  ADMINISTRATOR: "Admin",
  PRINCIPAL: "Principal",
  DEPUTY_PRINCIPAL: "Deputy",
  ACADEMIC_HOD: "Academic HOD",
  DEPARTMENT_HOD: "Dept HOD",
  SENIOR_TEACHER: "Senior Teacher",
  CLASS_TEACHER: "Class Teacher",
  TEACHER: "Teacher",
  GAMES_TEACHER: "Games Teacher",
  LIBRARIAN: "Librarian",
  ADMISSION_OFFICER: "Admissions",
  BURSAR: "Bursar",
  TRANSPORT_MANAGER: "Transport",
  HR_MANAGER: "HR",
  STOREKEEPER: "Stores",
  NON_TEACHING_STAFF: "Staff",
  STUDENT: "Student",
  PARENT: "Parent",
};

export interface NavItem {
  label: string;
  to: string;
  icon: typeof LayoutDashboard;
  /** Roles allowed to see this item. Administrators always see everything. */
  roles: Role[];
  end?: boolean;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

const ALL: Role[] = [
  "SUPER_ADMINISTRATOR",
  "ADMINISTRATOR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
  "GAMES_TEACHER",
  "LIBRARIAN",
  "ADMISSION_OFFICER",
  "BURSAR",
  "TRANSPORT_MANAGER",
  "HR_MANAGER",
  "STOREKEEPER",
  "NON_TEACHING_STAFF",
  "STUDENT",
  "PARENT",
];

const LEADERSHIP: Role[] = ["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"];
const ACADEMIC: Role[] = [
  "ADMINISTRATOR",
  "PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
];
const TEACHING: Role[] = [
  "ADMINISTRATOR",
  "PRINCIPAL",
  "ACADEMIC_HOD",
  "DEPARTMENT_HOD",
  "SENIOR_TEACHER",
  "CLASS_TEACHER",
  "TEACHER",
];
const STAFF: Role[] = ALL.filter((r) => r !== "STUDENT" && r !== "PARENT");

/**
 * Navigation is grouped by domain. Each item declares the roles that may see it;
 * the backend enforces the same rules, so hiding an item is convenience only.
 */
export const navigation: NavGroup[] = [
  {
    title: "Workspace",
    items: [
      {
        label: "Dashboard",
        to: "/app",
        icon: LayoutDashboard,
        roles: STAFF,
        end: true,
      },
      {
        label: "Announcements",
        to: "/app/announcements",
        icon: Megaphone,
        roles: STAFF,
      },
      {
        label: "Calendar",
        to: "/app/calendar",
        icon: CalendarRange,
        roles: STAFF,
      },
      {
        label: "Messages",
        to: "/app/messages",
        icon: MessagesSquare,
        roles: STAFF,
      },
    ],
  },
  {
    title: "School",
    items: [
      {
        label: "Students",
        to: "/app/students",
        icon: GraduationCap,
        roles: [
          "ADMINISTRATOR",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
          "ACADEMIC_HOD",
          "CLASS_TEACHER",
          "SENIOR_TEACHER",
          "ADMISSION_OFFICER",
          "BURSAR",
          "TRANSPORT_MANAGER",
          "HR_MANAGER",
        ],
      },
      {
        label: "Parents",
        to: "/app/parents",
        icon: Users,
        roles: [
          "ADMINISTRATOR",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
          "CLASS_TEACHER",
          "ADMISSION_OFFICER",
          "BURSAR",
        ],
      },
      {
        label: "Admissions",
        to: "/app/admissions",
        icon: UserPlus,
        roles: [...LEADERSHIP, "ADMISSION_OFFICER"],
      },
      {
        label: "Staff",
        to: "/app/staff",
        icon: Briefcase,
        roles: [...LEADERSHIP, "HR_MANAGER"],
      },
      {
        label: "Departments",
        to: "/app/departments",
        icon: Building2,
        roles: ACADEMIC,
      },
      {
        label: "Subjects",
        to: "/app/subjects",
        icon: BookOpen,
        roles: ACADEMIC,
      },
      { label: "Classes", to: "/app/classes", icon: School, roles: ACADEMIC },
      {
        label: "Academic years",
        to: "/app/academic-years",
        icon: CalendarDays,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "ACADEMIC_HOD"],
      },
    ],
  },
  {
    title: "Academics",
    items: [
      {
        label: "Attendance",
        to: "/app/attendance",
        icon: ClipboardCheck,
        roles: [...TEACHING, "DEPUTY_PRINCIPAL"],
      },
      {
        label: "Examinations",
        to: "/app/examinations",
        icon: FileSpreadsheet,
        roles: ACADEMIC,
      },
      { label: "Results", to: "/app/results", icon: Award, roles: ACADEMIC },
      {
        label: "Report remarks",
        to: "/app/report-remarks",
        icon: PenLine,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "CLASS_TEACHER"],
      },
      {
        label: "Performance insights",
        to: "/app/analytics",
        icon: BrainCircuit,
        roles: [...ACADEMIC, "CLASS_TEACHER", "DEPUTY_PRINCIPAL"],
      },
      {
        label: "Timetables",
        to: "/app/timetables",
        icon: CalendarDays,
        roles: [...ACADEMIC, "CLASS_TEACHER", "TEACHER", "DEPUTY_PRINCIPAL"],
      },
      {
        label: "Assignments",
        to: "/app/assignments",
        icon: ClipboardList,
        roles: [...TEACHING, "DEPUTY_PRINCIPAL"],
      },
      {
        label: "Curriculum",
        to: "/app/curriculum",
        icon: Layers,
        roles: ACADEMIC,
      },
      {
        label: "Inspections",
        to: "/app/inspections",
        icon: Search,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "ACADEMIC_HOD"],
      },
      {
        label: "Department reports",
        to: "/app/department-reports",
        icon: FileText,
        roles: ACADEMIC,
      },
      {
        label: "Teacher performance",
        to: "/app/staff-performance",
        icon: TrendingUp,
        roles: [
          "ADMINISTRATOR",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
          "ACADEMIC_HOD",
          "HR_MANAGER",
        ],
      },
    ],
  },
  {
    title: "Library",
    items: [
      {
        label: "Catalogue",
        to: "/app/library",
        icon: Library,
        roles: [
          "ADMINISTRATOR",
          "LIBRARIAN",
          "PRINCIPAL",
          "ACADEMIC_HOD",
          "TEACHER",
          "CLASS_TEACHER",
          "SENIOR_TEACHER",
          "DEPARTMENT_HOD",
        ],
      },
      {
        label: "Circulation",
        to: "/app/library/circulation",
        icon: BookMarked,
        roles: ["ADMINISTRATOR", "LIBRARIAN"],
      },
      {
        label: "Digital library",
        to: "/app/library/digital",
        icon: MonitorPlay,
        roles: [
          "ADMINISTRATOR",
          "LIBRARIAN",
          "PRINCIPAL",
          "ACADEMIC_HOD",
          "TEACHER",
          "CLASS_TEACHER",
          "SENIOR_TEACHER",
          "DEPARTMENT_HOD",
        ],
      },
      {
        label: "My library",
        to: "/app/my-library",
        icon: BookOpen,
        roles: ["STUDENT"],
      },
    ],
  },
  {
    title: "Finance",
    items: [
      {
        label: "Overview",
        to: "/app/finance",
        icon: Wallet,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "BURSAR"],
      },
      {
        label: "Invoices",
        to: "/app/finance/invoices",
        icon: Receipt,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "BURSAR"],
      },
      {
        label: "Fee structure",
        to: "/app/finance/fee-structures",
        icon: Layers,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "BURSAR"],
      },
      {
        label: "M-Pesa",
        to: "/app/finance/mpesa",
        icon: Banknote,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "BURSAR"],
      },
      {
        label: "Expenditure",
        to: "/app/finance/expenditure",
        icon: TrendingUp,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "BURSAR"],
      },
      {
        label: "Payroll",
        to: "/app/payroll",
        icon: Banknote,
        roles: ["ADMINISTRATOR", "PRINCIPAL", "HR_MANAGER"],
      },
    ],
  },
  {
    title: "Operations",
    items: [
      {
        label: "Discipline",
        to: "/app/discipline",
        icon: HeartHandshake,
        roles: [
          "ADMINISTRATOR",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
          "CLASS_TEACHER",
          "SENIOR_TEACHER",
        ],
      },
      {
        label: "Sports",
        to: "/app/sports",
        icon: Trophy,
        roles: [
          "ADMINISTRATOR",
          "GAMES_TEACHER",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
        ],
      },
      {
        label: "Equipment",
        to: "/app/sports/equipment",
        icon: Package,
        roles: ["ADMINISTRATOR", "GAMES_TEACHER"],
      },
      {
        label: "Transport",
        to: "/app/transport",
        icon: Bus,
        roles: [...LEADERSHIP, "TRANSPORT_MANAGER"],
      },
      {
        label: "Boarding",
        to: "/app/boarding",
        icon: BedDouble,
        roles: [...LEADERSHIP, "TRANSPORT_MANAGER"],
      },
      {
        label: "Inventory & assets",
        to: "/app/inventory",
        icon: Boxes,
        roles: [...LEADERSHIP, "STOREKEEPER"],
      },
      {
        label: "Procurement",
        to: "/app/procurement",
        icon: ShoppingCart,
        roles: [...LEADERSHIP, "STOREKEEPER", "BURSAR"],
      },
      {
        label: "Visitors",
        to: "/app/visitors",
        icon: UserCheck,
        roles: [
          "ADMINISTRATOR",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
          "NON_TEACHING_STAFF",
        ],
      },
      {
        label: "Complaints",
        to: "/app/complaints",
        icon: MessageSquareWarning,
        roles: LEADERSHIP,
      },
      { label: "Tasks", to: "/app/tasks", icon: ListChecks, roles: STAFF },
      { label: "Requests", to: "/app/requests", icon: Inbox, roles: STAFF },
    ],
  },
  {
    title: "Wellbeing",
    items: [
      {
        label: "Student health",
        to: "/app/health",
        icon: Stethoscope,
        roles: LEADERSHIP,
      },
      {
        label: "Documents",
        to: "/app/documents",
        icon: FolderOpen,
        roles: [
          "ADMINISTRATOR",
          "PRINCIPAL",
          "DEPUTY_PRINCIPAL",
          "ACADEMIC_HOD",
        ],
      },
      {
        label: "Alumni",
        to: "/app/alumni",
        icon: Contact,
        roles: LEADERSHIP,
      },
    ],
  },
  {
    title: "People",
    items: [
      {
        label: "Recruitment",
        to: "/app/recruitment",
        icon: UserSearch,
        roles: LEADERSHIP,
      },
      {
        label: "User accounts",
        to: "/app/users",
        icon: UserCog,
        roles: ["SUPER_ADMINISTRATOR", "PRINCIPAL", "HR_MANAGER"],
      },
      {
        label: "Permissions",
        to: "/app/permissions",
        icon: ShieldCheck,
        roles: ["SUPER_ADMINISTRATOR"],
      },
    ],
  },
  {
    title: "Insights",
    items: [
      {
        label: "Reports",
        to: "/app/reports",
        icon: BarChart3,
        roles: [
          ...LEADERSHIP,
          "ACADEMIC_HOD",
          "DEPARTMENT_HOD",
          "SENIOR_TEACHER",
          "CLASS_TEACHER",
          "LIBRARIAN",
          "GAMES_TEACHER",
        ],
      },
      {
        label: "Communication centre",
        to: "/app/communications",
        icon: Bell,
        roles: LEADERSHIP,
      },
      {
        label: "Audit log",
        to: "/app/audit",
        icon: ScrollText,
        roles: ["ADMINISTRATOR", "PRINCIPAL"],
      },
      {
        label: "System",
        to: "/app/system",
        icon: Sparkles,
        roles: ["ADMINISTRATOR"],
      },
      {
        label: "Settings",
        to: "/app/settings",
        icon: Settings,
        roles: ["ADMINISTRATOR"],
      },
    ],
  },
  {
    title: "My account",
    items: [
      {
        label: "My profile",
        to: "/app/profile",
        icon: UserRound,
        roles: STAFF,
      },
      {
        label: "Notifications",
        to: "/app/notifications",
        icon: Bell,
        roles: STAFF,
      },
    ],
  },
];

/** Student-specific navigation replaces the staff-oriented groups. */
export const studentNavigation: NavGroup[] = [
  {
    title: "Learning",
    items: [
      {
        label: "Dashboard",
        to: "/app",
        icon: LayoutDashboard,
        roles: ["STUDENT"],
        end: true,
      },
      {
        label: "My timetable",
        to: "/app/my-timetable",
        icon: Clock,
        roles: ["STUDENT"],
      },
      {
        label: "My assignments",
        to: "/app/my-assignments",
        icon: ClipboardList,
        roles: ["STUDENT"],
      },
      {
        label: "My attendance",
        to: "/app/my-attendance",
        icon: ClipboardList,
        roles: ["STUDENT"],
      },
      {
        label: "My results",
        to: "/app/my-results",
        icon: Award,
        roles: ["STUDENT"],
      },
      {
        label: "My progress",
        to: "/app/my-progress",
        icon: BrainCircuit,
        roles: ["STUDENT"],
      },
    ],
  },
  {
    title: "Library",
    items: [
      {
        label: "Browse catalogue",
        to: "/app/library",
        icon: Library,
        roles: ["STUDENT"],
      },
      {
        label: "My library",
        to: "/app/my-library",
        icon: BookMarked,
        roles: ["STUDENT"],
      },
      {
        label: "Digital library",
        to: "/app/library/digital",
        icon: MonitorPlay,
        roles: ["STUDENT"],
      },
    ],
  },
  {
    title: "School life",
    items: [
      {
        label: "Announcements",
        to: "/app/announcements",
        icon: Megaphone,
        roles: ["STUDENT"],
      },
      {
        label: "Calendar",
        to: "/app/calendar",
        icon: CalendarRange,
        roles: ["STUDENT"],
      },
      {
        label: "Sports",
        to: "/app/my-sports",
        icon: Dumbbell,
        roles: ["STUDENT"],
      },
      {
        label: "Fee statement",
        to: "/app/my-statement",
        icon: Wallet,
        roles: ["STUDENT"],
      },
    ],
  },
  {
    title: "My account",
    items: [
      {
        label: "My profile",
        to: "/app/profile",
        icon: UserRound,
        roles: ["STUDENT"],
      },
      {
        label: "Notifications",
        to: "/app/notifications",
        icon: Bell,
        roles: ["STUDENT"],
      },
    ],
  },
];

/**
 * Parent portal navigation. Parents live under /parent so their data scoping
 * (their own children only) is visually and structurally separate from staff.
 */
export const parentNavigation: NavGroup[] = [
  {
    title: "Overview",
    items: [
      {
        label: "My children",
        to: "/parent",
        icon: Baby,
        roles: ["PARENT"],
        end: true,
      },
      {
        label: "Announcements",
        to: "/parent/announcements",
        icon: Megaphone,
        roles: ["PARENT"],
      },
      {
        label: "Calendar",
        to: "/parent/calendar",
        icon: CalendarRange,
        roles: ["PARENT"],
      },
    ],
  },
  {
    title: "Communication",
    items: [
      {
        label: "Messages",
        to: "/parent/messages",
        icon: MessagesSquare,
        roles: ["PARENT"],
      },
      {
        label: "Notifications",
        to: "/parent/notifications",
        icon: Bell,
        roles: ["PARENT"],
      },
    ],
  },
  {
    title: "My account",
    items: [
      {
        label: "Profile",
        to: "/parent/profile",
        icon: UserRound,
        roles: ["PARENT"],
      },
    ],
  },
];

/** Returns the navigation groups visible to a role. */
export function navForRole(role: Role, isAdmin: boolean): NavGroup[] {
  const source =
    role === "STUDENT"
      ? studentNavigation
      : role === "PARENT"
        ? parentNavigation
        : navigation;
  return source
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => isAdmin || item.roles.includes(role)),
    }))
    .filter((group) => group.items.length > 0);
}

/** The dashboard route for each role. */
export const roleHome: Record<Role, string> = {
  SUPER_ADMINISTRATOR: "/app",
  ADMINISTRATOR: "/app",
  PRINCIPAL: "/app",
  DEPUTY_PRINCIPAL: "/app",
  ACADEMIC_HOD: "/app",
  DEPARTMENT_HOD: "/app",
  SENIOR_TEACHER: "/app",
  CLASS_TEACHER: "/app",
  TEACHER: "/app",
  GAMES_TEACHER: "/app",
  LIBRARIAN: "/app",
  ADMISSION_OFFICER: "/app",
  BURSAR: "/app",
  TRANSPORT_MANAGER: "/app",
  HR_MANAGER: "/app",
  STOREKEEPER: "/app",
  NON_TEACHING_STAFF: "/app",
  STUDENT: "/app",
  PARENT: "/parent",
};
