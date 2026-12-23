import { Link } from 'react-router-dom';

export const STATUS_COLOURS: Record<string, string> = {
  assigned: '#1f4fbf', in_progress: '#e08a00', submitted: '#7b4fd0', completed: '#0f9d8a', declined: '#c1121a', cancelled: '#94a3b8',
};

const R = 42, C = 2 * Math.PI * R;

export function Donut({ items, caption }: { items: { key: string; label: string; count: number }[]; caption: string }) {
  const total = items.reduce((n, i) => n + i.count, 0);
  const shown = items.filter((i) => i.count);
  let offset = 0;
  return (
    <div className="donut">
      <svg viewBox="0 0 120 120" role="img" aria-label={`${total} ${caption}`}>
        <circle cx="60" cy="60" r={R} fill="none" stroke="#eef1f8" strokeWidth="14" />
        {shown.map((i) => {
          const length = (i.count / total) * C;
          const slice = (
            <circle key={i.key} cx="60" cy="60" r={R} fill="none" stroke={STATUS_COLOURS[i.key]} strokeWidth="14"
              strokeDasharray={`${Math.max(length - (shown.length > 1 ? 1.5 : 0), 1)} ${C}`} strokeDashoffset={-offset}
              transform="rotate(-90 60 60)"><title>{`${i.label}: ${i.count}`}</title></circle>
          );
          offset += length;
          return slice;
        })}
        <text x="60" y="60" textAnchor="middle" className="big">{total}</text>
        <text x="60" y="74" textAnchor="middle" className="small-text">{caption}</text>
      </svg>
      <ul>
        {items.map((i) => (
          <li key={i.key}>
            <Link to={`/tasks?status=${i.key}`}><i style={{ background: STATUS_COLOURS[i.key] }} />{i.label}<b>{i.count}</b></Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Trend({ data }: { data: { label: string; created: number; completed: number }[] }) {
  const max = Math.max(4, ...data.flatMap((d) => [d.created, d.completed]));
  return (
    <>
      <div className="legend"><span><i style={{ background: '#1f4fbf' }} />Assigned</span><span><i style={{ background: '#e08a00' }} />Completed</span></div>
      <div className="trend">
        {data.map((d) => (
          <div key={d.label}>
            <div className="columns">
              {([['created', '#1f4fbf', 'assigned'], ['completed', '#e08a00', 'completed']] as const).map(([k, colour, word]) => (
                <div key={k} title={`${d.label}: ${d[k]} ${word}`}>
                  <small>{d[k] || ''}</small>
                  <span style={{ height: `${(d[k] / max) * 100}%`, background: colour }} />
                </div>
              ))}
            </div>
            <em>{d.label}</em>
          </div>
        ))}
      </div>
    </>
  );
}

export function Ring({ percent, label }: { percent: number; label: string }) {
  return (
    <svg className="ring" viewBox="0 0 120 120" role="img" aria-label={`${label}: ${percent}%`}>
      <circle cx="60" cy="60" r={R} fill="none" stroke="#e6ebf7" strokeWidth="12" />
      {percent > 0 && <circle cx="60" cy="60" r={R} fill="none" stroke="#1f4fbf" strokeWidth="12" strokeLinecap="round"
        strokeDasharray={`${(percent / 100) * C} ${C}`} transform="rotate(-90 60 60)" />}
      <text x="60" y="62" textAnchor="middle" className="big">{percent}%</text>
      <text x="60" y="76" textAnchor="middle" className="small-text">{label}</text>
    </svg>
  );
}

export const ProgressRows = ({ rows }: { rows: { label: string; total: number; completed: number }[] }) => (
  <div className="bars">
    {rows.map((r) => (
      <div key={r.label} title={r.total ? `${r.completed} of ${r.total} completed` : 'No tasks'}>
        <span>{r.label}</span>
        <progress max={r.total || 1} value={r.completed} />
        <em>{r.total ? `${r.completed} of ${r.total}` : '—'}</em>
      </div>
    ))}
  </div>
);
