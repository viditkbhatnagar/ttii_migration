import type { ReactNode } from 'react';
import { Eye, Pencil, PowerOff, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TableCell, TableHead, TableRow } from '@/components/ui/table';
import { asString } from '../../../shared/utils/admin-data-utils.js';
import { Pill } from '../../../shared/components/ui-kit.js';
import {
  cgpaLabel, dmyOf, type BuiltInTemplate, docTypeLabel, passRuleLabel, type ConfigRow, type CourseOption, type SeriesRow, type SettingTab,
} from './settings-model.js';

// Column sets per tab (spec §1.7) and row cells. Rows for Number Series are SeriesRow, all others ConfigRow.

export const COLUMNS: Record<SettingTab, string[]> = {
  rule: ['Course', 'Rule type', 'Version', 'Effective from', 'Auto-issue', 'Status'],
  template: ['Template', 'Document type', 'Applies to', 'Version', 'Effective from', 'Front background', 'Status'],
  number_series: ['Document type', 'Prefix', 'Year', 'Padding', 'Next number', 'Reset yearly', 'Example'],
  signatory: ['Name', 'Designation', 'Signature image', 'Valid from', 'Valid to', 'Status'],
  grading: ['Scheme', 'Scale maximum', 'Pass minimum (%)', 'Pass rule', 'CGPA method', 'Linked courses', 'Status'],
  hold_reason: ['Reason', 'Status'],
  courier: ['Courier partner', 'Tracking URL pattern', 'Status'],
};

export const EMPTY_MESSAGE: Record<SettingTab, string> = {
  rule: 'No completion rules yet. Add one per TTII course.', template: 'No templates yet.', number_series: 'No number series yet.',
  signatory: 'No signatories yet.', grading: 'No grading schemes yet.', hold_reason: 'No hold reasons yet.', courier: 'No courier partners yet.',
};

export const SEARCH_PLACEHOLDER: Record<SettingTab, string> = {
  rule: 'Search rules…', template: 'Search templates…', number_series: 'Search series…', signatory: 'Search signatories…',
  grading: 'Search schemes…', hold_reason: 'Search reasons…', courier: 'Search couriers…',
};

const status = (active: boolean): ReactNode => <Pill tone={active ? 'emerald' : 'slate'}>{active ? 'Active' : 'Inactive'}</Pill>;

export function TableHeaders({ tab }: { tab: SettingTab }) {
  return (
    <TableRow className="bg-muted/40 hover:bg-muted/40">
      {COLUMNS[tab].map((c) => <TableHead key={c} className="whitespace-nowrap text-xs">{c}</TableHead>)}
      <TableHead className="text-right text-xs">Action</TableHead>
    </TableRow>
  );
}

const courseTitle = (courses: CourseOption[], id: number | null): string => (id === null ? '' : courses.find((o) => o.id === id)?.title ?? `Course ${id}`);

/** The text a row is searched by. */
export function searchText(tab: SettingTab, row: ConfigRow | SeriesRow, courses: CourseOption[]): string {
  if (tab === 'number_series') { const r = row as SeriesRow; return `${r.docType} ${docTypeLabel(r.docType)} ${r.prefix} ${r.year} ${r.example}`; }
  const r = row as ConfigRow;
  return `${r.name} ${courseTitle(courses, r.courseId)} ${asString(r.data.ruleType)} ${asString(r.data.designation)} ${asString(r.data.docType)} ${asString(r.data.level)}`;
}

export function RowCells({ tab, row, courses, onViewImage }: {
  tab: SettingTab; row: ConfigRow | SeriesRow; courses: CourseOption[]; onViewImage: (key: string) => void;
}) {
  const fileLink = (key: unknown, label: string) => (typeof key === 'string' && key
    ? <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => onViewImage(key)}>{label}</Button>
    : <span className="text-muted-foreground">None</span>);

  if (tab === 'number_series') {
    const r = row as SeriesRow;
    return (
      <>
        <TableCell className="text-sm font-medium">{docTypeLabel(r.docType)}</TableCell>
        <TableCell className="font-mono text-xs">{r.prefix}</TableCell>
        <TableCell className="text-sm tabular-nums">{r.year}</TableCell>
        <TableCell className="text-sm tabular-nums">{r.padding}</TableCell>
        <TableCell className="text-sm tabular-nums">{r.nextNumber}</TableCell>
        <TableCell className="text-sm">{r.resetYearly ? 'Yes' : 'No'}</TableCell>
        <TableCell className="font-mono text-xs">{r.example}</TableCell>
      </>
    );
  }
  const r = row as ConfigRow;
  const d = r.data;
  switch (tab) {
    case 'rule': return (
      <>
        <TableCell className="max-w-xs text-sm font-medium">{courseTitle(courses, r.courseId) || '—'}</TableCell>
        <TableCell className="text-sm">{asString(d.ruleType)}</TableCell>
        <TableCell className="text-sm tabular-nums">v{r.version}</TableCell>
        <TableCell className="whitespace-nowrap text-sm">{dmyOf(r.effectiveFrom)}</TableCell>
        <TableCell className="text-sm">{d.autoIssue === true ? 'Yes' : 'No'}</TableCell>
        <TableCell>{status(r.active)}</TableCell>
      </>
    );
    case 'template': return (
      <>
        <TableCell className="text-sm font-medium">{r.name}</TableCell>
        <TableCell className="text-sm">{docTypeLabel(asString(d.docType))}</TableCell>
        <TableCell className="max-w-xs text-sm">{r.courseId === null ? `Level: ${asString(d.level)}` : courseTitle(courses, r.courseId)}</TableCell>
        <TableCell className="text-sm tabular-nums">v{r.version}</TableCell>
        <TableCell className="whitespace-nowrap text-sm">{dmyOf(r.effectiveFrom)}</TableCell>
        <TableCell>{fileLink(d.backgroundKey, 'View')}</TableCell>
        <TableCell>{status(r.active)}</TableCell>
      </>
    );
    case 'signatory': return (
      <>
        <TableCell className="text-sm font-medium">{r.name}</TableCell>
        <TableCell className="text-sm">{asString(d.designation)}</TableCell>
        <TableCell>{fileLink(d.signatureKey, 'View')}</TableCell>
        <TableCell className="whitespace-nowrap text-sm">{dmyOf(asString(d.validFrom))}</TableCell>
        <TableCell className="whitespace-nowrap text-sm">{dmyOf(asString(d.validTo)) || 'Open'}</TableCell>
        <TableCell>{status(r.active)}</TableCell>
      </>
    );
    case 'grading': {
      const linked = (Array.isArray(d.courseIds) ? d.courseIds : []).map((id) => courseTitle(courses, Number(id))).filter(Boolean);
      return (
        <>
          <TableCell className="text-sm font-medium">{r.name}</TableCell>
          <TableCell className="text-sm tabular-nums">{asString(d.scaleMax)}</TableCell>
          <TableCell className="text-sm tabular-nums">{asString(d.passMinimum)}</TableCell>
          <TableCell className="text-sm">{passRuleLabel(asString(d.passRule))}</TableCell>
          <TableCell className="text-sm">{cgpaLabel(asString(d.cgpaMethod))}</TableCell>
          <TableCell className="max-w-xs text-sm">{linked.length ? linked.join(', ') : 'Default for all'}</TableCell>
          <TableCell>{status(r.active)}</TableCell>
        </>
      );
    }
    case 'courier': return (
      <>
        <TableCell className="text-sm font-medium">{r.name}</TableCell>
        <TableCell className="max-w-sm break-all font-mono text-xs">{asString(d.trackingUrlPattern)}</TableCell>
        <TableCell>{status(r.active)}</TableCell>
      </>
    );
    default: return (
      <>
        <TableCell className="text-sm font-medium">{r.name}</TableCell>
        <TableCell>{status(r.active)}</TableCell>
      </>
    );
  }
}

export function RowActions({ tab, row, onPreview, onEdit, onDelete, onDeactivate }: {
  tab: SettingTab; row: ConfigRow | SeriesRow; onPreview: () => void; onEdit: () => void; onDelete: () => void; onDeactivate: () => void;
}) {
  const retained = tab === 'rule' && (row as ConfigRow).active;
  // A used record keeps its history: Delete becomes Deactivate (numbering series have no off switch, so they just say so).
  const used = row.inUse && (tab === 'grading' || tab === 'hold_reason' || tab === 'number_series');
  if (used) {
    const cfg = row as ConfigRow;
    return (
      <TableCell className="whitespace-nowrap text-right">
        <Button size="sm" variant="ghost" className="gap-1" onClick={onEdit}><Pencil aria-hidden="true" className="size-4" /> Edit</Button>
        {tab !== 'number_series' && cfg.active ? (
          <Button size="sm" variant="ghost" className="gap-1" title="Used by issued credentials or holds, so it cannot be deleted" onClick={onDeactivate}>
            <PowerOff aria-hidden="true" className="size-4" /> Deactivate
          </Button>
        ) : <span className="px-2 text-xs text-muted-foreground">{tab === 'number_series' ? 'In use' : 'In use (inactive)'}</span>}
      </TableCell>
    );
  }
  return (
    <TableCell className="whitespace-nowrap text-right">
      {tab === 'template' ? <Button size="sm" variant="ghost" className="gap-1" onClick={onPreview}><Eye aria-hidden="true" className="size-4" /> Preview</Button> : null}
      <Button size="sm" variant="ghost" className="gap-1" onClick={onEdit}><Pencil aria-hidden="true" className="size-4" /> Edit</Button>
      <Button
        size="sm" variant="ghost" className="gap-1 text-destructive hover:text-destructive" disabled={retained}
        title={retained ? 'Active versions are retained' : undefined} onClick={onDelete}
      >
        <Trash2 aria-hidden="true" className="size-4" /> {retained ? 'Active versions are retained' : 'Delete'}
      </Button>
    </TableCell>
  );
}

/** A built-in TTII design: read-only row with a Built-in badge, Active status and Preview. */
export function BuiltInTemplateRow({ item, onPreview }: { item: BuiltInTemplate; onPreview: () => void }) {
  return (
    <TableRow className="bg-muted/20 hover:bg-muted/30">
      <TableCell className="text-sm font-medium">
        <div className="flex flex-wrap items-center gap-2">
          {item.name} <Badge variant="secondary">Built-in</Badge>
        </div>
        <p className="mt-0.5 text-xs font-normal text-muted-foreground">{item.note}</p>
        {!item.available ? <p role="status" className="mt-0.5 text-xs font-normal text-amber-700">Artwork missing on server</p> : null}
      </TableCell>
      <TableCell className="text-sm">{docTypeLabel(item.docType)}</TableCell>
      <TableCell className="max-w-xs text-sm">{item.appliesTo}</TableCell>
      <TableCell className="text-sm text-muted-foreground">—</TableCell>
      <TableCell className="text-sm text-muted-foreground">—</TableCell>
      <TableCell className="text-sm text-muted-foreground">Built-in artwork</TableCell>
      <TableCell>{status(true)}</TableCell>
      <TableCell className="whitespace-nowrap text-right">
        <Button size="sm" variant="ghost" className="gap-1" disabled={!item.available} onClick={onPreview}><Eye aria-hidden="true" className="size-4" /> Preview</Button>
      </TableCell>
    </TableRow>
  );
}
