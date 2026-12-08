export interface AdminNavItem {
  id: string;
  label: string;
  href: string;
}

export interface AdminNavGroup {
  id: string;
  label: string;
  icon: string;
  /** Sidebar section heading this top-level entry sits under; absent for entries above the first heading. */
  section?: string;
  children: AdminNavItem[];
}

export type AdminNavEntry = (AdminNavItem & { icon: string; section?: string }) | AdminNavGroup;

export function isNavGroup(entry: AdminNavEntry): entry is AdminNavGroup {
  return 'children' in entry;
}

/**
 * Pairs each entry with the section heading to print above it: the entry's section when it differs
 * from the previous entry's, otherwise null. Works on a filtered tree too (a section whose entries
 * were all removed simply prints no heading).
 */
export function sectionHeadings(tree: readonly AdminNavEntry[]): Array<{ entry: AdminNavEntry; heading: string | null }> {
  return tree.map((entry, i) => {
    const section = entry.section ?? null;
    const previous = i > 0 ? (tree[i - 1]?.section ?? null) : null;
    return { entry, heading: section !== null && section !== previous ? section : null };
  });
}

// Sidebar sections (Naji 2026-12-08, "group it like Upcarrera Skills LMS"): each top-level entry
// carries a `section`; the sidebar prints a heading where the section changes, so the entries of one
// section must stay next to each other (sectionHeadings below, guarded by admin-nav-tree.test.ts).
export const ADMIN_NAV_TREE: readonly AdminNavEntry[] = [
  { id: 'dashboard', label: 'Dashboard', href: '/admin/dashboard/index', icon: 'LayoutDashboard' },
  {
    section: 'Learners',
    id: 'learner-management',
    label: 'Learner Management',
    icon: 'GraduationCap',
    children: [
      { id: 'applications', label: 'Applications', href: '/admin/applications/index' },
      { id: 'students', label: 'Students', href: '/admin/students/index' },
      { id: 'enrollments', label: 'Enrollments', href: '/admin/enrol/index' },
    ],
  },
  {
    section: 'Learners',
    id: 'cohorts-management',
    label: 'Cohorts Management',
    icon: 'Users',
    children: [
      { id: 'cohorts', label: 'Cohorts', href: '/admin/cohorts/index' },
      { id: 'add-cohorts', label: 'Add Cohorts', href: '/admin/cohorts/add' },
      { id: 'live-sessions', label: 'Live Sessions', href: '/admin/live_class/index' },
      // Naji 2026-08-14 asked us for an attendance report. The page and its two
      // endpoints already existed and worked — it simply had a route and no nav
      // entry, so the only way in was to type the URL.
      { id: 'attendance', label: 'Attendance', href: '/admin/cohorts/attendance' },
      // Same audit, 2026-08-17: SessionFeedbacksPage was built and routed but
      // never linked, and unlike the Fee Information and CRM entries below it
      // carries no note saying it was hidden on purpose — so it was simply
      // missed. Every OTHER unlinked route was checked and left alone: the
      // "Add X" pages and the Lesson Builder open from their parent list,
      // Global Calendar has its own button in the navbar, /admin/admin/index is
      // the role-1 half of loadAdminUsers rather than a page, and Scholarships,
      // Student Payments, Course Fee Status, Mentorship and Circulars are
      // deliberately hidden (see the comments below). Do not "restore" those.
      { id: 'session-feedbacks', label: 'Session Feedbacks', href: '/admin/cohorts/sessions' },
      { id: 'assignments-cm', label: 'Assignment Summary', href: '/admin/assignment/index' },
      { id: 'assignment-evaluation', label: 'Assignment Evaluation', href: '/admin/assignment/evaluation' },
      { id: 'announcements', label: 'Announcements', href: '/admin/announcements/index' },
    ],
  },
  {
    section: 'Learners',
    id: 'fee-information',
    label: 'Fee Information',
    icon: 'IndianRupee',
    // Naji 2026-05-09 — Course Fee Status, Scholarships, Student
    // Payments hidden from the sidebar. Routes still registered in
    // admin-routes.ts so deep links and any future re-enable work.
    children: [
      { id: 'course-fee-structure', label: 'Course Fee Structure', href: '/admin/fee_management/course_fee_structure' },
      { id: 'fee-summary', label: 'Fee Summary', href: '/admin/fee_management/fee_summary' },
      { id: 'fee-installments', label: 'Fee Installments', href: '/admin/fee_management/installments' },
      { id: 'payment-status', label: 'Payment Status', href: '/admin/fee_management/payment_status' },
      { id: 'payment-approval', label: 'Payment Approval', href: '/admin/fee_management/payment_approvals' },
    ],
  },
  {
    section: 'Academics',
    id: 'courses',
    label: 'Courses',
    icon: 'BookOpen',
    // Order locked by Naji 2026-04-30: Course Offerings first, then
    // Program → Course → Subject → Lessons → Content Library.
    // Naji UAT 2026-05-22 — certification stack moved into its own
    // top-level "Partner Management" group below; Completion Policies
    // + Certificates stay under Courses since they target the
    // students/courses (not the partners).
    children: [
      { id: 'offerings', label: 'Course Offerings', href: '/admin/offerings/index' },
      { id: 'programs', label: 'Programs', href: '/admin/programs/index' },
      { id: 'course-directory', label: 'Courses', href: '/admin/course/index' },
      { id: 'subjects', label: 'Subjects', href: '/admin/subjects/index' },
      { id: 'lessons', label: 'Lessons', href: '/admin/course_new/index' },
      { id: 'content-library', label: 'Content Library', href: '/admin/content-library/index' },
      { id: 'completion-policies', label: 'Completion Policies', href: '/admin/completion-policies/index' },
      { id: 'certificates', label: 'Certificates', href: '/admin/certificates/index' },
    ],
  },
  // CRM, AI Mentor, Circulars: hidden on Naji's request 2026-05-07.
  // Routes still registered so deep links + future re-enable work.
  {
    section: 'Academics',
    id: 'content-library',
    label: 'Content Library',
    icon: 'Library',
    children: [
      { id: 'books-library', label: 'Books Library', href: '/admin/books/index' },
      { id: 'short-content', label: 'Short Content', href: '/admin/short_content/index' },
    ],
  },
  {
    section: 'Academics',
    id: 'exam',
    label: 'Exam',
    icon: 'FileText',
    children: [
      { id: 'exam-dashboard', label: 'Dashboard', href: '/admin/exam/dashboard' },
      { id: 'exams', label: 'Exams', href: '/admin/exam/index' },
      { id: 'exam-calendar', label: 'Exam Calendar', href: '/admin/exam/calendar' },
      { id: 'exam-submissions', label: 'Exam Submissions', href: '/admin/exam/submissions' },
      { id: 're-examination', label: 'Re-Examination', href: '/admin/Re_exam/index' },
      { id: 'evaluation', label: 'Evaluation', href: '/admin/Exam_evaluation/index' },
      { id: 'result', label: 'Result', href: '/admin/Exam_result/index' },
      { id: 'question-bank', label: 'Question Bank', href: '/admin/question_bank/index' },
      // Naji 2026-05-09 — Student Eligibility scaffolded; spec pending.
      { id: 'student-eligibility', label: 'Student Eligibility', href: '/admin/exam/eligibility/index' },
    ],
  },
  {
    section: 'Academics',
    id: 'entrance-exam',
    label: 'Entrance Exam',
    icon: 'ClipboardCheck',
    children: [
      { id: 'ee-registrations', label: 'Registrations', href: '/admin/entrance_exam/registrations' },
      { id: 'ee-exams', label: 'Entrance Exams', href: '/admin/entrance_exam/index' },
      { id: 'ee-results', label: 'Exam Results', href: '/admin/entrance_exam/results' },
      { id: 'ee-add', label: 'Add Entrance', href: '/admin/entrance_exam/add' },
    ],
  },
  // Naji 2026-11-14 — Credential Manager (his order). Pages are permission-
  // gated server-side; the sidebar shows them to Admin/Subadmin.
  {
    section: 'Academics',
    id: 'credential-manager',
    label: 'Credential Manager',
    icon: 'FileSignature',
    children: [
      { id: 'credential-dashboard', label: 'Dashboard', href: '/admin/credentials/dashboard' },
      { id: 'credential-ready', label: 'Ready to Issue', href: '/admin/credentials/ready' },
      { id: 'credential-issued', label: 'Issued', href: '/admin/credentials/issued' },
      { id: 'credential-delivery', label: 'Delivery Tracking', href: '/admin/credentials/delivery' },
      { id: 'credential-scans', label: 'Scan History', href: '/admin/credentials/scans' },
      { id: 'credential-reports', label: 'Reports', href: '/admin/credentials/reports' },
      { id: 'credential-settings', label: 'Settings', href: '/admin/credentials/settings' },
    ],
  },
  // "Documents Manager" (Requests / Documents Issued / Documents Delivery) was removed from the sidebar
  // (QA CM-15): the three pages are stubs (their API returns no rows, there is no table behind them) and
  // overlap the Credential Manager. Their routes in admin-routes.ts still resolve so old links do not 404.
  {
    section: 'Partners & Team',
    id: 'centres',
    label: 'Centres',
    icon: 'Building2',
    children: [
      // Order: Naji's 2026-10-22 prototype. His "Applications" and "Centre
      // Offerings" entries are held until he settles the centre application
      // payment flow and what a centre offering is.
      { id: 'centre-dashboard', label: 'Centre Dashboard', href: '/admin/centres/dashboard' },
      { id: 'centre-onboarding', label: 'Centre Onboarding', href: '/admin/centres/onboarding' },
      { id: 'centre-directory', label: 'Centre Directory', href: '/admin/centres/index' },
      { id: 'centre-affiliation', label: 'Affiliation & Agreements', href: '/admin/centres/affiliation' },
      { id: 'centre-cohorts', label: 'Centre Cohorts', href: '/admin/centres/cohorts' },
      { id: 'wallet-status', label: 'Wallet & Payment', href: '/admin/wallet/index' },
      { id: 'chat-support', label: 'Chat Support', href: '/admin/chat_support' },
    ],
  },
  {
    section: 'Partners & Team',
    // Naji UAT 2026-05-22 — Partner Management is its own top-level
    // group so the partner stack (org-level) stays separated from
    // the course curriculum stack.
    id: 'partner-management',
    label: 'Partner Management',
    icon: 'Award',
    children: [
      { id: 'certification-partners', label: 'Certification Partners', href: '/admin/certification-partners/index' },
      { id: 'certificate-combinations', label: 'Certificate Combinations', href: '/admin/certificate-combinations/index' },
    ],
  },
  {
    section: 'Partners & Team',
    id: 'instructors',
    label: 'Instructors',
    icon: 'UserCheck',
    children: [
      { id: 'instructors-directory', label: 'Instructors Directory', href: '/admin/instructor/index' },
    ],
  },
  // Naji's sidebar (2026-10-12): the old "Users", "Counsellors" and
  // "Associates" groups became "Counsellor Management" and "Associate
  // Management" here, right after Instructors, and "Administration" (User
  // Management, Roles & Permissions, Audit Logs) just above Settings.
  // Item ids must stay unique across the WHOLE tree: the sidebar highlights by
  // item id, so a second 'dashboard' would also light up the top-level one.
  {
    section: 'Partners & Team',
    id: 'counsellor-management',
    label: 'Counsellor Management',
    icon: 'Headphones',
    children: [
      { id: 'counsellors-directory', label: 'Counsellors', href: '/admin/counsellor/index' },
      { id: 'counsellor-teams', label: 'Teams', href: '/admin/teams/index' },
      { id: 'counsellor-groups', label: 'Groups', href: '/admin/groups/index' },
      { id: 'counsellor-target', label: 'Targets', href: '/admin/counsellor_target/index' },
    ],
  },
  {
    section: 'Partners & Team',
    id: 'associate-management',
    label: 'Associate Management',
    icon: 'Handshake',
    children: [
      { id: 'associates-dashboard', label: 'Dashboard', href: '/admin/associates/dashboard' },
      { id: 'associates-directory', label: 'Associates', href: '/admin/associates/index' },
      { id: 'associates-onboarding', label: 'Onboarding', href: '/admin/associates/onboarding' },
      { id: 'associates-students', label: 'Associate Students', href: '/admin/associates/students' },
      { id: 'associates-commissions', label: 'Commissions', href: '/admin/associates/commissions' },
      { id: 'associates-communications', label: 'Communications', href: '/admin/associates/communications' },
    ],
  },
  // Naji 2026-06-30 — Resources + Training Videos pulled out of the Centres
  // group into their own top-level sidebar modules. Training videos uploaded
  // here sync to the counsellor, centre and associate portals (shared
  // training_videos table).
  { section: 'Resources', id: 'resources', label: 'Resources', href: '/admin/resources/index', icon: 'FolderOpen' },
  { section: 'Resources', id: 'training-videos', label: 'Training Videos', href: '/admin/training_videos', icon: 'PlayCircle' },
  { section: 'Resources', id: 'events', label: 'Events', href: '/admin/events/index', icon: 'CalendarDays' },
  {
    section: 'System',
    id: 'administration',
    label: 'Administration',
    icon: 'ShieldCheck',
    children: [
      { id: 'admin-users', label: 'User Management', href: '/admin/sub_admin/index' },
      { id: 'roles-permissions', label: 'Roles & Permissions', href: '/admin/roles/index' },
      { id: 'audit-logs', label: 'Audit Logs', href: '/admin/audit_logs/index' },
    ],
  },
  {
    section: 'System',
    id: 'settings',
    label: 'Settings',
    icon: 'Settings',
    children: [
      { id: 'app-enrollments', label: 'App Enrollments', href: '/admin/enrol/index' },
      { id: 'notifications', label: 'Notifications', href: '/admin/notification/index' },
      { id: 'banners', label: 'Banners', href: '/admin/banners/index' },
      { id: 'feeds', label: 'Feeds', href: '/admin/feed/index' },
      { id: 'integrations', label: 'Integrations', href: '/admin/integration/index' },
      { id: 'teams-meeting-hosts', label: 'Teams Meeting Hosts', href: '/admin/integrations/teams_meeting_hosts' },
      { id: 'user-feedbacks', label: 'User Feedbacks', href: '/admin/review/index' },
      { id: 'testimonials', label: 'Testimonials', href: '/admin/testimonials/index' },
      { id: 'faqs', label: 'FAQs', href: '/admin/faq/index' },
      { id: 'language', label: 'Language', href: '/admin/language/index' },
      { id: 'document-types', label: 'Document Types', href: '/admin/settings/document_types' },
      { id: 'app-version', label: 'App Version', href: '/admin/settings/app_version' },
      { id: 'system-settings', label: 'System Settings', href: '/admin/settings/system_settings' },
      { id: 'contact-settings', label: 'Contact Settings', href: '/admin/settings/contact_settings' },
      { id: 'website-settings', label: 'Website Settings', href: '/admin/settings/website_settings' },
    ],
  },
];

/**
 * Returns the nav tree for the admin shell. Counsellors (role 9) get
 * routed to /counsellor (their own portal) before this function is reached,
 * so we no longer need a role-9 carve-out here.
 */
export function getNavTreeForRole(_roleId: number): readonly AdminNavEntry[] {
  return ADMIN_NAV_TREE;
}

interface NavTarget {
  groupId: string | null;
  itemId: string;
  href: string;
}

function navTargets(tree: readonly AdminNavEntry[]): NavTarget[] {
  return tree.flatMap((entry): NavTarget[] =>
    isNavGroup(entry)
      ? entry.children.map((child) => ({ groupId: entry.id, itemId: child.id, href: child.href }))
      : [{ groupId: null, itemId: entry.id, href: entry.href }],
  );
}

/** '/admin/roles/index' → '/admin/roles/'; null for hrefs that are not a section's index page. */
function sectionOf(href: string): string | null {
  return href.endsWith('/index') ? href.slice(0, -'index'.length) : null;
}

/**
 * The menu item (and its group) for a path. An exact match, or a path nested
 * under an item's href, wins; otherwise a detail page highlights the index
 * item of its section (/admin/roles/manage/5 → Roles & Permissions,
 * /admin/associates/view/7 → Associates), so the sidebar keeps its place on
 * pages that are not themselves in the menu.
 */
export function findActiveNavIds(
  pathname: string,
  tree: readonly AdminNavEntry[] = ADMIN_NAV_TREE,
): { groupId: string | null; itemId: string | null } {
  const normalized = pathname.replace(/\/$/, '');
  const targets = navTargets(tree);
  const direct = targets.find((t) => normalized === t.href || normalized.startsWith(t.href + '/'));
  if (direct) return { groupId: direct.groupId, itemId: direct.itemId };
  const inSection = targets.find((t) => {
    const section = sectionOf(t.href);
    return section !== null && normalized.startsWith(section);
  });
  if (inSection) return { groupId: inSection.groupId, itemId: inSection.itemId };
  return { groupId: null, itemId: null };
}
