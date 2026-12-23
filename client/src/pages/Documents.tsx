import { DataTable } from '../DataTable.tsx';
import { useState } from 'react';
import { api, useData } from '../api.ts';
import { ACCEPT, ErrorText, fileSize, Form, formatDate, PageHead, useUser } from '../ui.tsx';
import { isLeader } from '../../../shared/constants.ts';

export function Documents() {
  const user = useUser();
  const { data, error, reload } = useData<any[]>('/documents');
  const [uploads, setUploads] = useState(0);

  async function remove(d: any) {
    if (!confirm(`Delete "${d.name}"? This cannot be undone.`)) return;
    await api(`/documents/${d.id}`, 'DELETE');
    reload();
  }
  return (
    <>
      <PageHead title="Documents" sub="Controlled documents and evidence. Library files are visible to all staff." />
      <section className="card">
        <h2>Add to library</h2>
        <Form key={uploads} className="row-form" submit="Upload" onSubmit={async (form) => { await api('/documents', 'POST', form); setUploads(uploads + 1); reload(); }}>
          <input type="file" name="file" accept={ACCEPT} required />
        </Form>
      </section>
      <ErrorText>{error}</ErrorText>
      <DataTable rows={data} exportName="iso-documents" empty="No documents found." columns={[
        { label: 'Name', value: (d) => d.name, render: (d) => <a href={`/api/documents/${d.id}/download`}>{d.name}</a> },
        { label: 'Source', value: (d) => (d.taskId ? 'Task' : d.messageId ? 'Message' : 'Library'), filter: 'select' },
        { label: 'File type', value: (d) => d.name.split('.').pop().toUpperCase(), filter: 'select' },
        { label: 'Uploaded by', value: (d) => d.uploader, filter: 'select' },
        { label: 'Date', value: (d) => d.createdAt.slice(0, 10), filter: 'date', render: (d) => formatDate(d.createdAt) },
        { label: 'Size (KB)', value: (d) => Math.max(1, Math.round(d.size / 1024)), render: (d) => fileSize(d.size) },
      ]} actions={(d: any) => !d.taskId && !d.messageId && (d.uploadedBy === user.id || isLeader(user.role)) && <button onClick={() => remove(d)}>Delete</button>} />
    </>
  );
}
