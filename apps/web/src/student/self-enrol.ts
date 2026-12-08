// Naji 2026-12-09: learners kept joining other programmes from their portal
// ("Enrol" on Recommended Courses / course detail), which filled the admissions
// Lead stage with self requests. Switched off "for the time being": learners can
// still browse other courses and read More Info, but joining goes through the
// admissions team. Flip to true to bring the Enrol buttons back (the API has the
// matching switch in operations-service: STUDENT_SELF_ENROL_REQUESTS_OPEN).
export const STUDENT_SELF_ENROL_ENABLED = false;

export const SELF_ENROL_CLOSED_MESSAGE = 'To join this programme, please contact the TTII admissions team.';
