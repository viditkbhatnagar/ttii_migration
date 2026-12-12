import { GraduationCap } from 'lucide-react';
import type { AdminPortalApi } from '../../../admin-portal-api.js';
import { useAdminPageData } from '../../../shared/hooks/useAdminPageData.js';
import { Pill } from '../../../shared/components/ui-kit.js';
import { asNumber, asString, formatDate } from '../../../shared/utils/admin-data-utils.js';
import { examResultItems, examSubjectLabel, toGradedItem, type GradedItem } from '../../../../student/pages/grades/grades-model.js';
import { EmptyLine, Panel, SectionHeader } from './student-view-ui.js';

// Risha 2026-12-12: the student's Grades & Performance, from the admin side. The data is the
// student's own exam list and assignments (/admin/students/grades) and the scores go through the
// student page's own model, so both screens always show the same numbers. Papers whose result is
// not published yet are listed too, so admins can see what the student cannot.

const TH = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground';
const TD = 'px-3 py-2 text-sm';

function ResultRow({ item }: { item: GradedItem }) {
  return (
    <tr className="border-t">
      <td className={`${TD} font-medium`}>{item.title}</td>
      <td className={`${TD} tabular-nums`}>{item.obtained}/{item.total}</td>
      <td className={`${TD} tabular-nums`}>{item.pct}%</td>
      <td className={TD}>{item.grade}</td>
      <td className={TD}>
        {item.status === 'passed' ? <Pill tone="emerald">Passed</Pill> : item.status === 'failed' ? <Pill tone="rose">Not passed</Pill> : <Pill tone="emerald">Published</Pill>}
      </td>
      <td className={`${TD} text-muted-foreground`}>{item.date ? formatDate(item.date) : '-'}</td>
    </tr>
  );
}

function Table({ title, children, empty }: { title: string; children: React.ReactNode; empty: boolean }) {
  return (
    <div className="mt-4">
      <h4 className="mb-2 text-sm font-semibold">{title}</h4>
      {empty ? <EmptyLine>None yet.</EmptyLine> : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full min-w-[560px]">
            <thead className="bg-muted/40">
              <tr><th className={TH}>Subject</th><th className={TH}>Marks</th><th className={TH}>%</th><th className={TH}>Grade</th><th className={TH}>Status</th><th className={TH}>Date</th></tr>
            </thead>
            <tbody>{children}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function StudentGradesPanel({ api, token, studentId }: { api: AdminPortalApi; token: string; studentId: string }) {
  const { data, loading, error } = useAdminPageData(() => api.getStudentGrades(token, studentId), [studentId]);
  const exams = data?.exams ?? [];
  const published = examResultItems(exams);
  const sealed = exams.filter((row) => asNumber(row.result_published) !== 1);
  const assignments = (data?.assignments ?? []).map((row) => toGradedItem(row)).filter((i): i is GradedItem => i !== null);
  const pendingAssignments = (data?.assignments ?? []).filter((row) => asNumber(row.is_submitted) === 1 && asNumber(row.is_reviewed) !== 1);

  return (
    <Panel>
      <SectionHeader icon={GraduationCap} title="Grades" description="What the student sees on Grades & Performance, plus papers whose result is not published yet" />
      {loading ? <EmptyLine>Loading grades...</EmptyLine> : error ? <EmptyLine>{error}</EmptyLine> : (
        <>
          <Table title={`Exam results (${published.length})`} empty={published.length === 0 && sealed.length === 0}>
            {published.map((item) => <ResultRow key={item.id} item={item} />)}
            {sealed.map((row) => (
              <tr key={`sealed-${asString(row.id)}`} className="border-t">
                <td className={`${TD} font-medium`}>{examSubjectLabel(asString(row.title))}</td>
                <td className={`${TD} text-muted-foreground`} colSpan={3}>Submitted</td>
                <td className={TD}><Pill tone="amber">Result not published</Pill></td>
                <td className={`${TD} text-muted-foreground`}>{asString(row.date) || '-'}</td>
              </tr>
            ))}
          </Table>
          <Table title={`Graded assignments (${assignments.length})`} empty={assignments.length === 0 && pendingAssignments.length === 0}>
            {assignments.map((item) => <ResultRow key={item.id} item={item} />)}
            {pendingAssignments.map((row) => (
              <tr key={`pending-${asString(row.id)}`} className="border-t">
                <td className={`${TD} font-medium`}>{asString(row.title)}</td>
                <td className={`${TD} text-muted-foreground`} colSpan={3}>Submitted</td>
                <td className={TD}><Pill tone="amber">Not evaluated / not verified</Pill></td>
                <td className={`${TD} text-muted-foreground`}>{asString(row.date) || '-'}</td>
              </tr>
            ))}
          </Table>
        </>
      )}
    </Panel>
  );
}
