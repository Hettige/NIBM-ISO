import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, useData } from '../api.ts';
import { Icon } from '../icons.tsx';
import type { IconName } from '../icons.tsx';
import { ACCEPT, Avatar, Empty, ErrorText, Field, Form, formatDate, Modal, PageHead, useUser } from '../ui.tsx';
import { isLeader, ROLES } from '../../../shared/constants.ts';

type Box = 'inbox' | 'starred' | 'sent' | 'trash';
const FOLDERS: [Box, string, IconName][] = [['inbox', 'Inbox', 'mail'], ['starred', 'Starred', 'star'], ['sent', 'Sent', 'send'], ['trash', 'Trash', 'trash']];
type Draft = { reply?: any; forward?: any };

export function Messages({ onRead }: { onRead: () => void }) {
  const [params, setParams] = useSearchParams();
  const box = (params.get('box') ?? 'inbox') as Box;
  const openId = Number(params.get('open'));
  const { data, error, reload } = useData<any[]>(`/messages?box=${box}`);
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [withFile, setWithFile] = useState(false);
  const [since, setSince] = useState('');
  const [draft, setDraft] = useState<Draft | undefined>(params.get('compose') ? {} : undefined);
  const current = data?.find((m) => m.id === openId);
  const received = box !== 'sent';
  const rows = (data ?? []).filter((m) => (!unreadOnly || (received && !m.readAt)) && (!withFile || m.fileId) && (!since || m.createdAt.slice(0, 10) >= since) &&
    `${m.subject} ${m.sender} ${m.audience} ${m.body}`.toLowerCase().includes(search.toLowerCase()));

  const unread = received && current && !current.readAt;
  // Opening a message marks it as read once; "Mark unread" closes it again.
  useEffect(() => {
    if (unread) api(`/messages/${current.id}/read`, 'POST').then(() => { reload(); onRead(); });
  }, [current?.id]);

  const go = (next: Record<string, string>) => setParams(next);
  async function flag(m: any, action: string, close = false) {
    await api(`/messages/${m.id}/flag`, 'POST', { flag: action });
    if (close) go({ box });
    reload();
    onRead();
  }

  return (
    <>
      <PageHead title="Messages" sub="Internal mail for staff">
        <button className="primary" onClick={() => setDraft({})}><Icon name="plus" size={16} />Compose</button>
      </PageHead>
      <ErrorText>{error}</ErrorText>
      <div className="mail card">
        <nav className="folders">
          {FOLDERS.map(([key, label, icon]) => (
            <button key={key} className={box === key ? 'on' : ''} onClick={() => go({ box: key })}><Icon name={icon} size={16} />{label}</button>
          ))}
        </nav>
        <section className="mail-list">
          <input type="search" placeholder="Search mail" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="check"><input type="checkbox" checked={withFile} onChange={(e) => setWithFile(e.target.checked)} />Has attachment</label>
          <label className="since">Since <input type="date" value={since} onChange={(e) => setSince(e.target.value)} /></label>
          {received && <label className="check"><input type="checkbox" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />Unread only</label>}
          {data && rows.length === 0 && <Empty>No messages here.</Empty>}
          <ul className="list">
            {rows.map((m) => (
              <li key={m.id} className={`${received && !m.readAt ? 'unread' : ''} ${m.id === openId ? 'on' : ''}`}>
                <Avatar name={received ? m.sender : m.audience} />
                <button className="link" onClick={() => go({ box, open: String(m.id) })}>
                  <strong>{received ? m.sender : `To ${m.audience}`}</strong>
                  <span className="subject">{m.subject}</span>
                  <small>{m.body.slice(0, 70)}</small>
                </button>
                <div className="when">
                  <small>{formatDate(m.createdAt)}</small>
                  {received && (
                    <button className={`ghost star ${m.starred ? 'on' : ''}`} aria-label={m.starred ? 'Remove star' : 'Add star'}
                      onClick={() => flag(m, m.starred ? 'unstar' : 'star')}><Icon name="star" size={16} filled={!!m.starred} /></button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
        <section className="mail-read">
          {!current ? <Empty><Icon name="mail" size={40} /><p>Select a message to read it.</p></Empty> : (
            <>
              <h2>{current.subject}</h2>
              <div className="person">
                <Avatar name={current.sender} />
                <div><strong>{current.sender}</strong><small>To {current.audience} · {formatDate(current.createdAt)} {current.createdAt.slice(11, 16)}</small></div>
              </div>
              <p className="body">{current.body}</p>
              {current.fileId && <p><a className="button" href={`/api/documents/${current.fileId}/download`}><Icon name="file" size={16} />{current.fileName}</a></p>}
              <div className="actions">
                {current.recipient && <button className="primary" onClick={() => setDraft({ reply: current })}>Reply</button>}
                <button onClick={() => setDraft({ forward: current })}>Forward</button>
                {current.recipient && box !== 'trash' && <button onClick={() => flag(current, 'unread', true)}>Mark unread</button>}
                {current.recipient && box !== 'sent' && (box === 'trash'
                  ? <button onClick={() => flag(current, 'restore', true)}>Restore</button>
                  : <button onClick={() => flag(current, 'trash', true)}>Move to trash</button>)}
              </div>
            </>
          )}
        </section>
      </div>
      {draft && <Compose {...draft} onClose={() => setDraft(undefined)} onSent={() => { setDraft(undefined); reload(); }} />}
    </>
  );
}

function Compose({ reply, forward, onClose, onSent }: Draft & { onClose: () => void; onSent: () => void }) {
  const user = useUser();
  const { data: people } = useData<any[]>('/messages/people');
  const [group, setGroup] = useState(false);
  const [chosen, setChosen] = useState<number[]>([]);
  const [filter, setFilter] = useState('');
  const source = reply ?? forward;
  const subject = source ? `${reply ? 'Re' : 'Fwd'}: ${source.subject.replace(/^(Re|Fwd): /, '')}`.slice(0, 150) : '';
  const toggle = (n: number) => setChosen((c) => (c.includes(n) ? c.filter((x) => x !== n) : [...c, n]));

  return (
    <Modal title={reply ? `Reply to ${reply.sender}` : forward ? 'Forward message' : 'New message'} onClose={onClose}>
      <Form submit="Send" onSubmit={async (data) => {
        if (!reply && !group) {
          if (!chosen.length) throw new Error('Choose at least one recipient.');
          data.set('recipientIds', chosen.join(','));
        }
        await api('/messages', 'POST', data);
        onSent();
      }}>
        {reply && <input type="hidden" name="replyTo" value={reply.id} />}
        {!reply && isLeader(user.role) && (
          <label className="check"><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} />Send to a department</label>
        )}
        {!reply && (group ? (
          <Field label="Department">
            <select name="department">
              <option value="all">Everyone</option>
              {Object.entries(ROLES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        ) : (
          <div className="field">
            <span>To ({chosen.length} selected)</span>
            <input type="search" placeholder="Find a colleague" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <div className="picker">
              {people?.filter((p) => p.name.toLowerCase().includes(filter.toLowerCase())).map((p) => (
                <label key={p.id} className="check"><input type="checkbox" checked={chosen.includes(p.id)} onChange={() => toggle(p.id)} />
                  {p.name}<small>{ROLES[p.role as keyof typeof ROLES]}</small></label>
              ))}
            </div>
          </div>
        ))}
        <Field label="Subject"><input name="subject" required maxLength={150} defaultValue={subject} /></Field>
        <Field label="Message">
          <textarea name="body" required maxLength={4000} rows={7}
            defaultValue={forward ? `\n\n--- Forwarded from ${forward.sender} ---\n${forward.body}`.slice(0, 4000) : ''} />
        </Field>
        <Field label="Attachment (optional)"><input type="file" name="file" accept={ACCEPT} /></Field>
      </Form>
    </Modal>
  );
}
