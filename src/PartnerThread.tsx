import { useEffect, useRef, useState } from 'react';
import { prepareAudioPlayback } from './audio-session';
import { deletePartnerMessage, listPartnerMessages, listPartnerThreads, readPartnerMedia, sendPartnerMessage, type PartnerMessage, type PartnerThreadInfo } from './firebase';
import type { Locale } from './plan';
import { PartnerAttachment } from './PartnerAttachment';
import { threadMessages } from './thread-messages';

type CycleKey = { programId: string; planId: string; cycleId: string };

export function PartnerMessageItem({ item, scope, locale, busy, onDelete }: {
  item: PartnerMessage; scope: CycleKey & { pairId: string }; locale: Locale; busy?: boolean; onDelete?: () => void;
}) {
  const t = threadMessages[locale];
  const [source, setSource] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const active = useRef(true);
  const url = useRef<string | undefined>(undefined);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; if (url.current) URL.revokeObjectURL(url.current); };
  }, []);
  return <li className="partner-message">
    <small>{item.mine ? t.sender : t.partner} · {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(item.createdAt)}</small>
    {item.kind === 'text' ? <p>{item.text}</p> : source ? (
      item.kind === 'photo' ? <img src={source} alt={t.photoTitle} /> : <audio src={source} controls preload="none" onPlay={prepareAudioPlayback} />
    ) : <button type="button" className="secondary" disabled={loading || busy} onClick={async () => {
      setLoading(true);
      setFailed(false);
      if (item.kind === 'audio') prepareAudioPlayback();
      try {
        const { data } = await readPartnerMedia({ ...scope, id: item.id });
        if (active.current) {
          const bytes = Uint8Array.from(atob(data.base64), (char) => char.charCodeAt(0));
          url.current = URL.createObjectURL(new Blob([bytes], { type: data.mime }));
          setSource(url.current);
        }
      } catch { if (active.current) setFailed(true); }
      finally { if (active.current) setLoading(false); }
    }}>{item.kind === 'photo' ? t.openPhoto : t.openAudio}</button>}
    {failed && <p role="alert">{t.messageError}</p>}
    {item.mine && onDelete && <button className="secondary" type="button" disabled={busy} onClick={onDelete}>{t.remove}</button>}
  </li>;
}

function Conversation({ scope, thread, locale, shared }: { scope: CycleKey; thread: PartnerThreadInfo; locale: Locale; shared: number }) {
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
          setMessages(data.items);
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
  }, [programId, planId, cycleId, pairId, cursor, refresh, shared]);

  async function send(message: { kind: PartnerMessage['kind']; text?: string; base64?: string; mime?: string }) {
    setBusy(true);
    setFailed(false);
    try {
      await sendPartnerMessage({ ...scope, pairId, ...message });
      if (active.current) { setCursor(undefined); setRefresh((value) => value + 1); }
      return true;
    } catch { if (active.current) setFailed(true); return false; }
    finally { if (active.current) setBusy(false); }
  }

  return <>
    {thread.expiry !== null && <p>{t.readOnly} {new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(thread.expiry)}.</p>}
    {messages.length === 0 && older !== undefined && <p>{t.empty}</p>}
    <ul className="partner-messages">{[...messages].reverse().map((item) => <PartnerMessageItem key={item.id} item={item} scope={{ ...scope, pairId }} locale={locale} busy={busy}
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
        if (draft.trim() && await send({ kind: 'text', text: draft })) setDraft('');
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
  const [shared, setShared] = useState(0);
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
  const current = threads.find((item) => item.id === activePair && item.expiry === null);
  if (!thread) return null;
  return <>
    {current && <PartnerAttachment key={current.id} locale={locale} partnerName={current.name} onSend={async (kind, mime, base64) => {
      await sendPartnerMessage({ programId, planId, cycleId, pairId: current.id, kind, mime, base64 });
      setShared((count) => count + 1);
    }} />}
    <details className="private-thread" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary ref={summary}>{t.title}</summary>
      {open && <>
        {threads.length > 1 && <label>{t.choose}<select value={thread.id} onChange={(event) => setSelected(event.target.value)}>
          {threads.map((item) => <option key={item.id} value={item.id}>{item.name ?? t.unnamed} · {item.expiry === null ? t.current : t.former}</option>)}
        </select></label>}
        <Conversation key={thread.id} scope={{ programId, planId, cycleId }} thread={thread} locale={locale} shared={shared} />
      </>}
    </details>
  </>;
}
