import { useEffect, useRef, useState } from 'react';
import { deletePartnerMessage, listPartnerMessages, listPartnerThreads, sendPartnerMessage, type PartnerMessage, type PartnerThreadInfo } from './firebase';
import type { Locale } from './plan';
import { threadMessages } from './thread-messages';

type CycleKey = { programId: string; planId: string; cycleId: string };

function PartnerMessageItem({ item, locale, busy, onDelete }: {
  item: PartnerMessage; locale: Locale; busy: boolean; onDelete: () => void;
}) {
  const t = threadMessages[locale];
  return <li className="partner-message">
    <small>{item.mine ? t.sender : t.partner} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(item.createdAt)}</small>
    <p>{item.text}</p>
    {item.mine && <button className="secondary" type="button" disabled={busy} onClick={onDelete}>{t.remove}</button>}
  </li>;
}

function Conversation({ scope, thread, locale }: { scope: CycleKey; thread: PartnerThreadInfo; locale: Locale }) {
  const t = threadMessages[locale];
  const [messages, setMessages] = useState<PartnerMessage[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [older, setOlder] = useState<string | null>();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const { programId, planId, cycleId } = scope;
  const pairId = thread.id;
  const active = useRef(true);
  const request = useRef(0);
  const readOnly = thread.expiry !== null;

  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  useEffect(() => {
    let mounted = true;
    async function reload() {
      const version = ++request.current;
      try {
        const { data } = await listPartnerMessages({ programId, planId, cycleId, pairId, cursor });
        if (mounted && version === request.current) {
          setMessages(data.items.filter((item) => item.kind === 'text'));
          setOlder(data.cursor);
        }
      } catch (error) {
        if (!mounted || version !== request.current) return;
        if ((error as { message?: string }).message === 'thread-changed') setCursor(undefined);
        else { setMessages([]); setFailed(true); }
      }
    }
    void reload();
    const timer = window.setInterval(reload, 5500);
    return () => { mounted = false; window.clearInterval(timer); };
  }, [programId, planId, cycleId, pairId, cursor, refresh]);

  async function send(text: string) {
    setBusy(true);
    setFailed(false);
    try {
      await sendPartnerMessage({ ...scope, pairId, kind: 'text', text });
      if (active.current) { setCursor(undefined); setRefresh((value) => value + 1); }
      return true;
    } catch { if (active.current) setFailed(true); return false; }
    finally { if (active.current) setBusy(false); }
  }

  return <>
    {thread.expiry !== null && <p>{t.readOnly} {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(thread.expiry)}.</p>}
    {messages.length === 0 && older !== undefined && <p>{t.empty}</p>}
    <ul className="partner-messages">{[...messages].reverse().map((item) => <PartnerMessageItem key={item.id} item={item} locale={locale} busy={busy}
      onDelete={async () => {
        if (!window.confirm(t.confirm)) return;
        setBusy(true);
        setFailed(false);
        try {
          await deletePartnerMessage({ ...scope, pairId, id: item.id });
          if (active.current) { ++request.current; setMessages((previous) => previous.filter((row) => row.id !== item.id)); setRefresh((value) => value + 1); }
        } catch { if (active.current) setFailed(true); }
        finally { if (active.current) setBusy(false); }
      }} />)}</ul>
    <div className="account-links">
      {older && <button type="button" className="secondary" onClick={() => { setMessages([]); setCursor(older); }}>{t.older}</button>}
      {cursor && <button type="button" className="secondary" onClick={() => { setMessages([]); setCursor(undefined); }}>{t.newest}</button>}
    </div>
    {!readOnly && <>
      <form onSubmit={async (event) => {
        event.preventDefault();
        if (draft.trim() && await send(draft)) setDraft('');
      }}>
        <label>{t.message}<textarea rows={3} maxLength={1000} placeholder={t.placeholder} value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
        <button type="submit" disabled={busy || !draft.trim()}>{t.send}</button>
      </form>
    </>}
    {failed && <p role="alert">{t.messageError}</p>}
  </>;
}

export function PartnerThread({ programId, planId, cycleId, locale, activePair, focusRequest, focusPair }: CycleKey & {
  locale: Locale; activePair: string | null; focusRequest?: number; focusPair?: string;
}) {
  const t = threadMessages[locale];
  const [threads, setThreads] = useState<PartnerThreadInfo[]>([]);
  const [selected, setSelected] = useState('');
  const [open, setOpen] = useState(false);
  const summary = useRef<HTMLElement>(null);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data } = await listPartnerThreads({ programId, planId, cycleId });
        if (active) setThreads(data);
      } catch { if (active) setThreads([]); }
    }
    void load();
    const timer = window.setInterval(load, 6000);
    return () => { active = false; window.clearInterval(timer); };
  }, [programId, planId, cycleId, activePair]);

  const target = focusPair ? threads.find((item) => item.id === focusPair)?.id : undefined;
  useEffect(() => {
    if (focusRequest && target) { setSelected(target); setOpen(true); summary.current?.focus(); }
  }, [focusRequest, target]);
  const thread = threads.find((item) => item.id === selected) ?? threads[0];
  if (!thread) return null;
  return <details className="private-thread" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
    <summary ref={summary}>{t.title}</summary>
    {open && <>
      {threads.length > 1 && <label>{t.choose}<select value={thread.id} onChange={(event) => setSelected(event.target.value)}>
        {threads.map((item) => <option key={item.id} value={item.id}>{item.name ?? t.unnamed} · {item.expiry === null ? t.current : t.former}</option>)}
      </select></label>}
      <Conversation key={thread.id} scope={{ programId, planId, cycleId }} thread={thread} locale={locale} />
    </>}
  </details>;
}
