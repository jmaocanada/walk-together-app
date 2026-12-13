import { useEffect, useRef, useState } from 'react';
import type { Locale } from './plan';
import { threadMessages } from './thread-messages';

const maxBytes = 3 * 1024 * 1024;
const audioTypes = ['audio/mp4', 'audio/webm', 'audio/ogg', 'audio/wav', 'audio/aac', 'audio/mpeg'];

async function jpeg(file: File) {
  if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) throw new Error('invalid-image');
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('missing-canvas');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
      if (blob && blob.size <= maxBytes) resolve(blob);
      else reject(new Error('invalid-image'));
    }, 'image/jpeg', .82));
  } finally { image.close(); }
}

function encode(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.readAsDataURL(blob);
  });
}

type Preview = { kind: 'photo' | 'audio'; blob: Blob; url: string };

export function PartnerAttachment({ locale, busy, onSend }: {
  locale: Locale; busy: boolean; onSend: (kind: 'photo' | 'audio', mime: string, base64: string) => Promise<boolean>;
}) {
  const t = threadMessages[locale];
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<'fileError' | 'micError'>();
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const intent = useRef(0);
  const active = useRef(true);
  const canRecord = window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined';

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      intent.current++;
      window.clearTimeout(timer.current);
      const current = recorder.current;
      if (current && current.state !== 'inactive') current.stop();
      current?.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);

  function audioPreview(blob: Blob) {
    const mime = blob.type.split(';')[0];
    const normalized = ['audio/m4a', 'audio/x-m4a'].includes(mime) ? 'audio/mp4' : mime === 'audio/x-wav' ? 'audio/wav' : mime;
    if (!blob.size || blob.size > maxBytes || !audioTypes.includes(normalized)) throw new Error('invalid-audio');
    const audio = blob.slice(0, blob.size, normalized);
    setPreview({ kind: 'audio', blob: audio, url: URL.createObjectURL(audio) });
  }

  async function choose(file: File, kind: 'photo' | 'audio') {
    setProcessing(true);
    setError(undefined);
    try {
      if (kind === 'photo') {
        const image = await jpeg(file);
        if (active.current) setPreview({ kind, blob: image, url: URL.createObjectURL(image) });
      } else audioPreview(file);
    } catch { if (active.current) setError('fileError'); }
    finally { if (active.current) setProcessing(false); }
  }

  function stop() {
    intent.current++;
    window.clearTimeout(timer.current);
    if (recorder.current?.state === 'recording') recorder.current.stop();
  }

  async function start() {
    if (!canRecord || busy || processing || recorder.current?.state === 'recording') return;
    const request = ++intent.current;
    setError(undefined);
    setProcessing(true);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current || request !== intent.current) { stream.getTracks().forEach((track) => track.stop()); return; }
      const mimeType = audioTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const capture = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
      recorder.current = capture;
      const parts: Blob[] = [];
      capture.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
      capture.onerror = () => { if (active.current) setError('micError'); stop(); };
      capture.onstop = () => {
        capture.stream.getTracks().forEach((track) => track.stop());
        window.clearTimeout(timer.current);
        if (!active.current) return;
        setRecording(false);
        try { audioPreview(new Blob(parts, { type: capture.mimeType })); } catch { setError('fileError'); }
      };
      capture.start();
      setRecording(true);
      timer.current = window.setTimeout(stop, 60_000);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (active.current) setError('micError');
    } finally { if (active.current) setProcessing(false); }
  }

  const disabled = busy || processing || recording;
  return <div className="attachment-picker">
    <div className="account-links">
      {([['photo', t.photo, true], ['photo', t.uploadPhoto, false], ['audio', t.uploadAudio, false]] as const).map(([kind, label, camera]) => <label key={label}>
        {label}<input type="file" disabled={disabled} accept={kind === 'photo' ? 'image/*' : 'audio/*'} capture={camera ? 'environment' : undefined}
          onChange={(event) => {
            const picked = event.target.files?.[0];
            event.target.value = '';
            if (picked) void choose(picked, kind);
          }} />
      </label>)}
    </div>
    {canRecord ? <div className="account-links">
      <button type="button" className="secondary" disabled={busy}
        onPointerDown={(event) => { event.currentTarget.setPointerCapture(event.pointerId); void start(); }}
        onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>{t.hold}</button>
      <button type="button" className="secondary" disabled={busy || processing} onClick={() => { if (recording) stop(); else void start(); }}>
        {recording ? t.stop : t.start}
      </button>
      {recording && <p role="status">{t.recording}</p>}
    </div> : <small>{t.secure}</small>}
    {error && <p role="alert">{t[error]}</p>}
    {preview && <div className="attachment-preview">
      <strong>{t.preview}</strong>
      {preview.kind === 'photo' ? <img src={preview.url} alt={t.photoTitle} /> : <audio src={preview.url} controls preload="none" />}
      <div className="account-links">
        <button type="button" disabled={disabled} onClick={async () => {
          setProcessing(true);
          try { if (await onSend(preview.kind, preview.blob.type, await encode(preview.blob))) setPreview(undefined); }
          catch { setError('fileError'); }
          finally { if (active.current) setProcessing(false); }
        }}>{t.sendAttachment}</button>
        <button type="button" className="secondary" disabled={disabled} onClick={() => setPreview(undefined)}>{t.removePreview}</button>
      </div>
    </div>}
  </div>;
}
