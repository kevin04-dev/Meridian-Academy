import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { RedirectIfAuthed, FullPageLoader, RequireAuth, RequireRole } from "./guards";

/* Routes are code-split so each dashboard loads only what it needs. */
const AppLayout = lazy(() => import("../layouts/AppLayout"));
const ParentLayout = lazy(() => import("../layouts/ParentLayout"));
const ParentLogin = lazy(() => import("../pages/parent/ParentLogin"));
const ParentRegister = lazy(() => import("../pages/parent/ParentRegister"));
const ParentHome = lazy(() => import("../pages/parent/ParentHome"));
const ParentFees = lazy(() => import("../pages/parent/ParentFees"));
const ParentAcademics = lazy(() => import("../pages/parent/ParentAcademics"));
import {
  ParentAnnouncements,
  ParentCalendar,
  ParentMessages,
  ParentNotifications,
  ParentProfile,
} from "../pages/parent/ParentMisc";
const Login = lazy(() => import("../pages/auth/Login"));
const ForgotPassword = lazy(() => import("../pages/auth/ForgotPassword"));
const ResetPassword = lazy(() => import("../pages/auth/ResetPassword"));
const Careers = lazy(() => import("../pages/careers/Careers"));
const Dashboard = lazy(() => import("../pages/dashboard/Dashboard"));
const Students = lazy(() => import("../pages/students/Students"));
const StudentProfile = lazy(() => import("../pages/students/StudentProfile"));
const ReportCard = lazy(() => import("../pages/students/ReportCard"));
const Staff = lazy(() => import("../pages/staff/Staff"));
const Users = lazy(() => import("../pages/admin/Users"));
const Permissions = lazy(() => import("../pages/admin/Permissions"));
import {
  AcademicYears,
  Classes,
  Departments,
  Subjects,
} from "../pages/academics/Structure";
import { Examinations, Results } from "../pages/academics/Examinations";
import Attendance from "../pages/academics/Attendance";
import TimetablePage from "../pages/academics/Timetable";
import AssignmentsPage from "../pages/academics/Assignments";
import ReportRemarksPage from "../pages/academics/ReportRemarks";
import MyAssignments from "../pages/student/MyAssignments";
import {
  Curriculum,
  DepartmentReports,
  Inspections,
} from "../pages/academics/Oversight";
import Catalogue from "../pages/library/Catalogue";
import Circulation from "../pages/library/Circulation";
import DigitalLibrary from "../pages/library/DigitalLibrary";
import Finance from "../pages/operations/Finance";
import { FeeStructures, Invoices } from "../pages/finance/Invoices";
import MpesaAdmin from "../pages/finance/MpesaAdmin";
import Expenditure from "../pages/finance/Expenditure";
import Admissions from "../pages/admissions/Admissions";
import NewAdmission from "../pages/admissions/NewAdmission";
import Analytics from "../pages/academics/Analytics";
import Parents from "../pages/school/Parents";
import StaffPerformance from "../pages/staff/StaffPerformance";
import CommunicationCentre from "../pages/communications/CommunicationCentre";
const GlobalSearchPage = lazy(() => import("../pages/shared/GlobalSearch"));
const TransportPage = lazy(() => import("../pages/operations/Transport"));
const BoardingPage = lazy(() => import("../pages/operations/Boarding"));
const InventoryPage = lazy(() => import("../pages/operations/Inventory"));
const ProcurementPage = lazy(() => import("../pages/operations/Procurement"));
const HealthPage = lazy(() => import("../pages/wellbeing/Health"));
const PayrollPage = lazy(() => import("../pages/wellbeing/Payroll"));
const AlumniPage = lazy(() => import("../pages/wellbeing/Alumni"));
const DocumentsPage = lazy(() => import("../pages/wellbeing/Documents"));
const VisitorsPage = lazy(() => import("../pages/wellbeing/Visitors"));
const ComplaintsPage = lazy(() => import("../pages/wellbeing/Complaints"));
const ReportsHub = lazy(() => import("../pages/reports/ReportsHub"));
const SystemPage = lazy(() => import("../pages/admin/System"));
const AdmissionPortal = lazy(() => import("../pages/admissions/AdmissionPortal"));
import Discipline from "../pages/operations/Discipline";
import { Equipment, Sports, Teams } from "../pages/operations/Sports";
import Tasks from "../pages/operations/Tasks";
import Recruitment from "../pages/recruitment/Recruitment";
import {
  Announcements,
  AuditLogPage,
  CalendarPage,
  Notifications,
  Profile,
  Reports,
  SearchPage,
  Settings,
} from "../pages/shared/Misc";
import {
  MyAttendance,
  MyLibrary,
  MyProgress,
  MyResults,
  MySports,
  MyStatement,
} from "../pages/student/StudentPages";

const ADMIN: "ADMINISTRATOR"[] = ["ADMINISTRATOR"];

export default function AppRoutes() {
  return (
    <Suspense fallback={<FullPageLoader />}>
    <Routes>
      {/* Public */}
      <Route path="/careers" element={<Careers />} />
      <Route path="/admissions" element={<AdmissionPortal />} />
      <Route
        path="/login"
        element={
          <RedirectIfAuthed>
            <Login />
          </RedirectIfAuthed>
        }
      />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />

      {/* Parent portal */}
      <Route path="/parent/login" element={<ParentLogin />} />
      <Route path="/parent/register" element={<ParentRegister />} />
      <Route path="/parent" element={<ParentLayout />}>
        <Route index element={<ParentHome />} />
        <Route path="fees" element={<ParentFees />} />
        <Route path="academics" element={<ParentAcademics />} />
        <Route path="messages" element={<ParentMessages />} />
        <Route path="announcements" element={<ParentAnnouncements />} />
        <Route path="notifications" element={<ParentNotifications />} />
        <Route path="calendar" element={<ParentCalendar />} />
        <Route path="profile" element={<ParentProfile />} />
      </Route>

      {/* Authenticated app */}
      <Route
        path="/app"
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Dashboard />} />

        {/* School */}
        <Route
          path="students"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "ACADEMIC_HOD",
                "CLASS_TEACHER",
                "SENIOR_TEACHER",
              ]}
            >
              <Students />
            </RequireRole>
          }
        />
        <Route
          path="students/:id"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "ACADEMIC_HOD",
                "CLASS_TEACHER",
                "SENIOR_TEACHER",
              ]}
            >
              <StudentProfile />
            </RequireRole>
          }
        />
        <Route
          path="students/:id/report-card"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "ACADEMIC_HOD",
                "CLASS_TEACHER",
                "SENIOR_TEACHER",
              ]}
            >
              <ReportCard />
            </RequireRole>
          }
        />
        <Route
          path="staff"
          element={
            <RequireRole
              roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "HR_MANAGER"]}
            >
              <Staff />
            </RequireRole>
          }
        />
        <Route
          path="departments"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
              ]}
            >
              <Departments />
            </RequireRole>
          }
        />
        <Route
          path="subjects"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
              ]}
            >
              <Subjects />
            </RequireRole>
          }
        />
        <Route
          path="classes"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
              ]}
            >
              <Classes />
            </RequireRole>
          }
        />
        <Route
          path="academic-years"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "ACADEMIC_HOD"]}>
              <AcademicYears />
            </RequireRole>
          }
        />

        {/* Academics */}
        <Route path="attendance" element={<Attendance />} />
        <Route
          path="examinations"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
              ]}
            >
              <Examinations />
            </RequireRole>
          }
        />
        <Route
          path="results"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
              ]}
            >
              <Results />
            </RequireRole>
          }
        />
        <Route
          path="report-remarks"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "CLASS_TEACHER",
              ]}
            >
              <ReportRemarksPage />
            </RequireRole>
          }
        />
        <Route path="timetables" element={<TimetablePage />} />
        <Route path="assignments" element={<AssignmentsPage />} />
        <Route
          path="curriculum"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
              ]}
            >
              <Curriculum />
            </RequireRole>
          }
        />
        <Route
          path="inspections"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "ACADEMIC_HOD"]}>
              <Inspections />
            </RequireRole>
          }
        />
        <Route
          path="department-reports"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
              ]}
            >
              <DepartmentReports />
            </RequireRole>
          }
        />

        {/* Library */}
        <Route path="library" element={<Catalogue />} />
        <Route
          path="library/circulation"
          element={
            <RequireRole roles={["ADMINISTRATOR", "LIBRARIAN"]}>
              <Circulation />
            </RequireRole>
          }
        />
        <Route path="library/digital" element={<DigitalLibrary />} />
        <Route
          path="my-library"
          element={
            <RequireRole roles={["STUDENT"]}>
              <MyLibrary />
            </RequireRole>
          }
        />

        {/* Operations */}
        <Route
          path="finance"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "BURSAR"]}>
              <Finance />
            </RequireRole>
          }
        />
        <Route
          path="finance/invoices"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "BURSAR"]}>
              <Invoices />
            </RequireRole>
          }
        />
        <Route
          path="finance/fee-structures"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "BURSAR"]}>
              <FeeStructures />
            </RequireRole>
          }
        />
        <Route
          path="finance/mpesa"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "BURSAR"]}>
              <MpesaAdmin />
            </RequireRole>
          }
        />
        <Route
          path="finance/expenditure"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "BURSAR"]}>
              <Expenditure />
            </RequireRole>
          }
        />
        <Route
          path="admissions"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "ADMISSION_OFFICER",
              ]}
            >
              <Admissions />
            </RequireRole>
          }
        />
        <Route
          path="admissions/new"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "ADMISSION_OFFICER",
              ]}
            >
              <NewAdmission />
            </RequireRole>
          }
        />
        <Route
          path="parents"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "CLASS_TEACHER",
                "ADMISSION_OFFICER",
                "BURSAR",
              ]}
            >
              <Parents />
            </RequireRole>
          }
        />
        <Route
          path="analytics"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "ACADEMIC_HOD",
                "DEPARTMENT_HOD",
                "SENIOR_TEACHER",
                "CLASS_TEACHER",
              ]}
            >
              <Analytics />
            </RequireRole>
          }
        />
        <Route
          path="staff-performance"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "ACADEMIC_HOD",
                "HR_MANAGER",
              ]}
            >
              <StaffPerformance />
            </RequireRole>
          }
        />
        <Route
          path="communications"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"]}>
              <CommunicationCentre />
            </RequireRole>
          }
        />
        <Route
          path="discipline"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "CLASS_TEACHER",
                "SENIOR_TEACHER",
              ]}
            >
              <Discipline />
            </RequireRole>
          }
        />
        <Route
          path="sports"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "GAMES_TEACHER",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
              ]}
            >
              <Sports />
            </RequireRole>
          }
        />
        <Route
          path="transport"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "TRANSPORT_MANAGER",
              ]}
            >
              <TransportPage />
            </RequireRole>
          }
        />
        <Route
          path="boarding"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "TRANSPORT_MANAGER",
              ]}
            >
              <BoardingPage />
            </RequireRole>
          }
        />
        <Route
          path="inventory"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "STOREKEEPER",
              ]}
            >
              <InventoryPage />
            </RequireRole>
          }
        />
        <Route
          path="procurement"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
                "STOREKEEPER",
                "BURSAR",
              ]}
            >
              <ProcurementPage />
            </RequireRole>
          }
        />
        <Route
          path="health"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"]}>
              <HealthPage />
            </RequireRole>
          }
        />
        <Route
          path="payroll"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "HR_MANAGER"]}>
              <PayrollPage />
            </RequireRole>
          }
        />
        <Route
          path="alumni"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"]}>
              <AlumniPage />
            </RequireRole>
          }
        />
        <Route
          path="documents"
          element={
            <RequireRole
              roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "ACADEMIC_HOD"]}
            >
              <DocumentsPage />
            </RequireRole>
          }
        />
        <Route
          path="visitors"
          element={
            <RequireRole
              roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL", "NON_TEACHING_STAFF"]}
            >
              <VisitorsPage />
            </RequireRole>
          }
        />
        <Route
          path="complaints"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"]}>
              <ComplaintsPage />
            </RequireRole>
          }
        />
        <Route
          path="sports/teams"
          element={
            <RequireRole
              roles={[
                "ADMINISTRATOR",
                "GAMES_TEACHER",
                "PRINCIPAL",
                "DEPUTY_PRINCIPAL",
              ]}
            >
              <Teams />
            </RequireRole>
          }
        />
        <Route
          path="sports/equipment"
          element={
            <RequireRole roles={["ADMINISTRATOR", "GAMES_TEACHER"]}>
              <Equipment />
            </RequireRole>
          }
        />
        <Route path="tasks" element={<Tasks />} />
        <Route path="requests" element={<Tasks />} />

        {/* People */}
        <Route
          path="recruitment"
          element={
            <RequireRole
              roles={["ADMINISTRATOR", "PRINCIPAL", "DEPUTY_PRINCIPAL"]}
            >
              <Recruitment />
            </RequireRole>
          }
        />
        <Route
          path="users"
          element={
            <RequireRole
              roles={["SUPER_ADMINISTRATOR", "PRINCIPAL", "HR_MANAGER"]}
            >
              <Users />
            </RequireRole>
          }
        />
        <Route
          path="permissions"
          element={
            <RequireRole roles={["SUPER_ADMINISTRATOR"]}>
              <Permissions />
            </RequireRole>
          }
        />

        {/* Insights */}
        <Route path="reports" element={<ReportsHub />} />
        <Route
          path="system"
          element={
            <RequireRole roles={["ADMINISTRATOR"]}>
              <SystemPage />
            </RequireRole>
          }
        />
        <Route
          path="audit"
          element={
            <RequireRole roles={["ADMINISTRATOR", "PRINCIPAL", "BURSAR"]}>
              <AuditLogPage />
            </RequireRole>
          }
        />
        <Route
          path="settings"
          element={
            <RequireRole roles={ADMIN}>
              <Settings />
            </RequireRole>
          }
        />

        {/* Workspace */}
        <Route path="announcements" element={<Announcements />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="notifications" element={<Notifications />} />
        <Route path="profile" element={<Profile />} />
        <Route path="search" element={<GlobalSearchPage />} />

        {/* Student portal */}
        <Route
          path="my-timetable"
          element={
            <RequireRole roles={["STUDENT"]}>
              <TimetablePage />
            </RequireRole>
          }
        />
        <Route
          path="my-assignments"
          element={
            <RequireRole roles={["STUDENT"]}>
              <MyAssignments />
            </RequireRole>
          }
        />
        <Route
          path="my-attendance"
          element={
            <RequireRole roles={["STUDENT"]}>
              <MyAttendance />
            </RequireRole>
          }
        />
        <Route
          path="my-results"
          element={
            <RequireRole roles={["STUDENT"]}>
              <MyResults />
            </RequireRole>
          }
        />
        <Route
          path="my-progress"
          element={
            <RequireRole roles={["STUDENT"]}>
              <MyProgress />
            </RequireRole>
          }
        />
        <Route
          path="my-sports"
          element={
            <RequireRole roles={["STUDENT"]}>
              <MySports />
            </RequireRole>
          }
        />
        <Route
          path="my-statement"
          element={
            <RequireRole roles={["STUDENT"]}>
              <MyStatement />
            </RequireRole>
          }
        />

        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>

      <Route path="/" element={<Navigate to="/app" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
  );
}