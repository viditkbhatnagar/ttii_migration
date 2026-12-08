// Which application belongs to an enrolment.
//
// A student's users.application_id is their FIRST application. A second course
// (Add Enrolment, e.g. a Diploma student who also took an AI course) has its own
// application, linked by applications.student_id + course_id. Reading the
// offering, combination or fee from users.application_id for every enrolment
// showed the AI enrolments with the student's PG Diploma offering and fee
// (Naji 2026-12-09, Enrollments page).
//
// Rank, as loadCoursePricing and the credential adapter do: the application
// whose student_id is the learner, then users.application_id, then an
// email-only application (Add Enrolment before approval); newest first on a tie.

export interface EnrolmentAppCandidate {
  id: number;
  student_id: number | null;
  course_id: number | null;
  user_email: string | null;
}

export interface EnrolmentAppUser {
  id: number;
  application_id: number | null;
  user_email: string | null;
  email: string | null;
}

const NO_MATCH = 9;

export function applicationRank(app: EnrolmentAppCandidate, user: EnrolmentAppUser): number {
  if (app.student_id === user.id) return 0;
  if (user.application_id && app.id === user.application_id) return 1;
  const mail = (user.user_email ?? user.email ?? '').trim().toLowerCase();
  return app.student_id === null && mail !== '' && (app.user_email ?? '').trim().toLowerCase() === mail ? 2 : NO_MATCH;
}

/**
 * The application for `user`'s enrolment in `courseId`, or undefined when the
 * course has none (the enrolment then shows no offering / combination).
 * users.application_id with no course on file still counts (legacy rows).
 */
export function pickEnrolmentApplication<A extends EnrolmentAppCandidate>(apps: readonly A[], user: EnrolmentAppUser, courseId: number | null): A | undefined {
  if (courseId === null) return undefined;
  return apps
    .filter((a) => {
      const rank = applicationRank(a, user);
      if (rank === NO_MATCH) return false;
      return a.course_id === courseId || (a.course_id === null && rank === 1);
    })
    .sort((a, b) => applicationRank(a, user) - applicationRank(b, user) || b.id - a.id)[0];
}
