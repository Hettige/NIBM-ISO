import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useData } from '../api.ts';
import { Empty, ErrorText, Field, Form, formatDate, Modal, Options, PageHead, today, useUser } from '../ui.tsx';
import { EVENT_TYPES, isLeader, ROLES } from '../../../shared/constants.ts';

const iso = (d: Date) => d.toLocaleDateString('en-CA');
const parse = (s: string) => new Date(`${s}T00:00:00`);
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const VIEWS = ['month', 'week', 'agenda'] as const;
const monday = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));

interface Item {
  key: string; id: number; kind: string; title: string; start: string; end: string; time: string; detail: string; late?: boolean; event?: any;
}

/** A downloadable .ics file that Outlook and Google Calendar can import. */
function download(items: Item[]) {
  const escape = (s: string) => s.replace(/([\\;,])/g, '\\$1').replace(/\r?\n/g, '\\n');
  const stamp = (s: string) => s.replaceAll('-', '');
  const after = (s: string) => { const d = parse(s); d.setDate(d.getDate() + 1); return stamp(iso(d)); };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NIBM//ISO Portal//EN', ...items.flatMap((i) => [
    'BEGIN:VEVENT', `UID:${i.key}@nibm-iso`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
    ...(i.time && i.start === i.end ? [`DTSTART:${stamp(i.start)}T${i.time.replace(':', '')}00`, 'DURATION:PT1H']
      : [`DTSTART;VALUE=DATE:${stamp(i.start)}`, `DTEND;VALUE=DATE:${after(i.end)}`]),
    `SUMMARY:${escape(i.title)}`, `DESCRIPTION:${escape(i.detail)}`, ...(i.event?.location ? [`LOCATION:${escape(i.event.location)}`] : []), 'END:VEVENT',
  ]), 'END:VCALENDAR'];
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  link.download = 'nibm-iso-calendar.ics';
  link.click();
  URL.revokeObjectURL(link.href);
}

export function Calendar() {
  const user = useUser();
  const leader = isLeader(user.role);
  const navigate = useNavigate();
  const { data, error, reload } = useData('/events');
  const [view, setView] = useState<(typeof VIEWS)[number]>(() => (window.innerWidth < 700 ? 'agenda' : 'month'));
  const [cursor, setCursor] = useState(() => parse(today()));
  const [selected, setSelected] = useState(today);
  const [hidden, setHidden] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [mine, setMine] = useState(false);
  const [department, setDepartment] = useState('');
  const [editing, setEditing] = useState<any>();
  const [open, setOpen] = useState<Item>();

  const all: Item[] = [
    ...(data?.events ?? []).map((e: any) => ({
      key: `e${e.id}`, id: e.id, kind: e.category, title: e.title, start: e.startDate, end: e.endDate, time: e.startTime,
      detail: e.description, event: e,
    })),
    ...(data?.deadlines ?? []).filter((t: any) => (!mine || t.assigneeId === user.id) && (!department || t.department === department)).map((t: any) => ({
      key: `t${t.id}`, id: t.id, kind: 'Task due', title: t.title, start: t.dueDate, end: t.dueDate, time: '',
      detail: `${t.priority} priority · ${t.assignee}${t.status === 'completed' ? ' · completed' : t.late ? ' · overdue' : ''}`, late: t.late,
    })),
  ];
  const items = all.filter((i) => !hidden.includes(i.kind) && `${i.title} ${i.detail}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => a.start.localeCompare(b.start) || a.time.localeCompare(b.time));
  const on = (day: string) => items.filter((i) => i.start <= day && day <= i.end);

  const first = view === 'week' ? monday(cursor) : monday(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
  const count = view === 'week' ? 7 : 42;
  const days = Array.from({ length: count }, (_, i) => new Date(first.getFullYear(), first.getMonth(), first.getDate() + i));
  const monthStart = iso(new Date(cursor.getFullYear(), cursor.getMonth(), 1));
  const monthEnd = iso(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
  const agenda = items.filter((i) => i.end >= monthStart && i.start <= monthEnd);
  const title = view === 'week'
    ? `${formatDate(iso(days[0]))} – ${formatDate(iso(days[6]))}`
    : cursor.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  function move(step: number) {
    setCursor(view === 'week'
      ? new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 7 * step)
      : new Date(cursor.getFullYear(), cursor.getMonth() + step, 1));
  }
  function goTo(day: string) { setCursor(parse(day)); setSelected(day); }

  async function remove(item: Item) {
    if (!confirm(`Delete the event "${item.title}"?`)) return;
    await api(`/events/${item.id}`, 'DELETE');
    setOpen(undefined);
    reload();
  }

  const chip = (i: Item) => (
    <button key={i.key} className={`chip k-${i.kind.replace(' ', '-').toLowerCase()} ${i.late ? 'late' : ''}`}
      title={`${i.title} — ${i.detail}`} onClick={(e) => { e.stopPropagation(); setOpen(i); }}>
      {i.time && <em>{i.time}</em>} {i.title}
    </button>
  );
  const row = (i: Item) => (
    <li key={i.key}>
      <span className="date-chip"><b>{parse(i.start).getDate()}</b>{parse(i.start).toLocaleDateString('en-GB', { month: 'short' })}</span>
      <button className="agenda-item" onClick={() => setOpen(i)}>
        <strong>{i.title}</strong>
        <small>{i.time && `${i.time} · `}{i.event?.location && `${i.event.location} · `}{i.end !== i.start && `until ${formatDate(i.end)} · `}{i.detail}</small>
      </button>
      <span className={`tag k-${i.kind.replace(' ', '-').toLowerCase()} ${i.late ? 'late' : ''}`}>{i.late ? 'Overdue' : i.kind}</span>
    </li>
  );

  return (
    <>
      <PageHead title="Calendar" sub="ISO events and task deadlines">
        <button onClick={() => download(items)} disabled={!items.length}>Export (.ics)</button>
        {leader && <button className="primary" onClick={() => setEditing({ startDate: selected, endDate: selected })}>New event</button>}
      </PageHead>
      <ErrorText>{error}</ErrorText>

      <section className="card">
        <div className="filter-bar">
          <label className="search"><span>Search</span><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Event or task" /></label>
          <label><span>Go to date</span><input type="date" value={selected} onChange={(e) => e.target.value && goTo(e.target.value)} /></label>
          {leader && (
            <label><span>Deadlines for department</span>
              <select value={department} onChange={(e) => setDepartment(e.target.value)}>
                <option value="">All departments</option><Options items={ROLES} />
              </select>
            </label>
          )}
          <label className="check"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} />Only my deadlines</label>
        </div>
        <div className="legend-toggles">
          {[...EVENT_TYPES, 'Task due'].map((kind) => (
            <button key={kind} aria-pressed={!hidden.includes(kind)} className={`tag k-${kind.replace(' ', '-').toLowerCase()} ${hidden.includes(kind) ? 'off' : ''}`}
              onClick={() => setHidden((h) => (h.includes(kind) ? h.filter((k) => k !== kind) : [...h, kind]))}>{kind}</button>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="cal-head">
          <div className="actions">
            <button onClick={() => move(-1)} aria-label="Previous">‹</button>
            <button onClick={() => goTo(today())}>Today</button>
            <button onClick={() => move(1)} aria-label="Next">›</button>
          </div>
          <h2>{title}</h2>
          <div className="tabs">
            {VIEWS.map((v) => <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>)}
          </div>
        </div>

        {view === 'agenda' ? (
          agenda.length ? <ul className="list">{agenda.map(row)}</ul> : <Empty>Nothing scheduled this month.</Empty>
        ) : (
          <div className={`calendar ${view}`}>
            {WEEKDAYS.map((d) => <strong key={d}>{d}</strong>)}
            {days.map((d) => {
              const key = iso(d), list = on(key);
              const limit = view === 'week' ? list.length : 3;
              return (
                <div key={key} onClick={() => setSelected(key)} onDoubleClick={() => leader && setEditing({ startDate: key, endDate: key })}
                  className={[view === 'month' && d.getMonth() !== cursor.getMonth() ? 'other' : '', key === today() ? 'today' : '', key === selected ? 'selected' : ''].join(' ')}>
                  <button className="day-number" aria-label={formatDate(key)} onClick={() => setSelected(key)}>{d.getDate()}</button>
                  {list.slice(0, limit).map(chip)}
                  {list.length > limit && <button className="more" onClick={(e) => { e.stopPropagation(); setSelected(key); }}>+{list.length - limit} more</button>}
                  {!!list.length && <i className="dot" />}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {view !== 'agenda' && (
        <section className="card">
          <div className="card-head">
            <h2>{formatDate(selected)}</h2>
            {leader && <button onClick={() => setEditing({ startDate: selected, endDate: selected })}>Add event on this day</button>}
          </div>
          {on(selected).length ? <ul className="list">{on(selected).map(row)}</ul> : <Empty>Nothing on this day.</Empty>}
        </section>
      )}

      {open && (
        <Modal title={open.title} onClose={() => setOpen(undefined)}>
          <p><span className={`tag k-${open.kind.replace(' ', '-').toLowerCase()} ${open.late ? 'late' : ''}`}>{open.late ? 'Overdue' : open.kind}</span></p>
          <p><strong>{formatDate(open.start)}{open.end !== open.start && ` – ${formatDate(open.end)}`}</strong>{open.time && ` at ${open.time}`}</p>
          {open.event?.location && <p>Venue: {open.event.location}</p>}
          <p className="pre">{open.detail || 'No description.'}</p>
          <div className="actions">
            {open.event && leader && <>
              <button className="primary" onClick={() => { setEditing(open.event); setOpen(undefined); }}>Edit</button>
              <button onClick={() => remove(open)}>Delete</button>
            </>}
            {!open.event && <button className="primary" onClick={() => navigate(`/tasks?open=${open.id}`)}>Open task</button>}
          </div>
        </Modal>
      )}

      {editing && (
        <Modal title={editing.id ? 'Edit event' : 'New event'} onClose={() => setEditing(undefined)}>
          <Form submit={editing.id ? 'Save changes' : 'Add event'} onSubmit={async (_, v) => {
            await api(editing.id ? `/events/${editing.id}` : '/events', editing.id ? 'PUT' : 'POST', v);
            setEditing(undefined); goTo(v.startDate); reload();
          }}>
            <Field label="Title"><input name="title" required maxLength={150} defaultValue={editing.title} autoFocus /></Field>
            <div className="row">
              <Field label="Type"><select name="category" defaultValue={editing.category ?? 'Meeting'}><Options items={EVENT_TYPES} /></select></Field>
              <Field label="Start time (optional)"><input type="time" name="startTime" defaultValue={editing.startTime} /></Field>
            </div>
            <div className="row">
              <Field label="Start date"><input type="date" name="startDate" defaultValue={editing.startDate} required /></Field>
              <Field label="End date"><input type="date" name="endDate" defaultValue={editing.endDate} required /></Field>
            </div>
            <Field label="Venue"><input name="location" maxLength={120} defaultValue={editing.location} /></Field>
            <Field label="Description"><textarea name="description" maxLength={1000} defaultValue={editing.description} /></Field>
          </Form>
        </Modal>
      )}
    </>
  );
}
