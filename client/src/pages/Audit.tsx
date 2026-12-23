import { DataTable } from '../DataTable.tsx';
import { useData } from '../api.ts';
import { ErrorText, formatDate, PageHead } from '../ui.tsx';

export function Audit() {
  const { data, error } = useData<any[]>('/audit');
  return (
    <>
      <PageHead title="Audit trail" sub="The latest 1,000 recorded actions. Older entries are in Reports → Audit trail." />
      <ErrorText>{error}</ErrorText>
      <DataTable rows={data} exportName="iso-audit-trail" columns={[
        { label: 'When', value: (a) => a.createdAt, filter: 'date', render: (a) => `${formatDate(a.createdAt)} ${a.createdAt.slice(11, 16)}` },
        { label: 'Who', value: (a) => a.name ?? '—', filter: 'select' },
        { label: 'Action', value: (a) => a.action, filter: 'select' },
        { label: 'Detail', value: (a) => a.detail },
      ]} />
    </>
  );
}
