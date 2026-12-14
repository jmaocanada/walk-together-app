import { useEffect, useRef, useState } from 'react';
import { beginAudioCapture, prepareAudioPlayback } from './audio-session';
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

export function PartnerAttachment({ locale, partnerName, onSend }: {
  locale: Locale; partnerName: string | null;
  onSend: (kind: 'photo' | 'audio', mime: string, base64: string) => Promise<void>;
}) {
  const t = threadMessages[locale];
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState<'fileError' | 'micError' | 'micUnavailable' | 'emptyRecording' | 'sendError'>();
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [inputId, setInputId] = useState('');
  const [recordedWith, setRecordedWith] = useState('');
  const [startedAt, setStartedAt] = useState<number>();
  const [seconds, setSeconds] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const holdTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const recordingRequest = useRef(false);
  const releaseAudioCapture = useRef<(() => void) | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const photo = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLInputElement>(null);
  const intent = useRef(0);
  const active = useRef(true);
  const canRecord = window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined';

  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      intent.current++;
      window.clearTimeout(timer.current);
      window.clearTimeout(holdTimer.current);
      const current = recorder.current;
      if (current && current.state !== 'inactive') current.stop();
      current?.stream.getTracks().forEach((track) => track.stop());
      releaseAudioCapture.current?.();
    };
  }, []);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  useEffect(() => {
    if (startedAt === undefined) return;
    const elapsed = window.setInterval(() => setSeconds(Math.floor((Date.now() - startedAt) / 1000)), 250);
    return () => window.clearInterval(elapsed);
  }, [startedAt]);
  useEffect(() => {
    if (!canRecord) return;
    let mounted = true;
    const devices = navigator.mediaDevices;
    const refresh = () => {
      void listInputs().then((available) => { if (mounted) setInputs(available); });
    };
    refresh();
    devices.addEventListener('devicechange', refresh);
    return () => { mounted = false; devices.removeEventListener('devicechange', refresh); };
  }, [canRecord]);

  async function listInputs() {
    try {
      return (await navigator.mediaDevices.enumerateDevices()).filter((device) =>
        device.kind === 'audioinput' && device.label && device.deviceId
        && device.deviceId !== 'default' && device.deviceId !== 'communications');
    } catch { return []; }
  }

  function audioPreview(blob: Blob) {
    const mime = blob.type.split(';')[0];
    const normalized = ['audio/m4a', 'audio/x-m4a'].includes(mime) ? 'audio/mp4' : mime === 'audio/x-wav' ? 'audio/wav' : mime;
    if (!blob.size || blob.size > maxBytes || !audioTypes.includes(normalized)) throw new Error('invalid-audio');
    const audio = blob.slice(0, blob.size, normalized);
    setPreview({ kind: 'audio', blob: audio, url: URL.createObjectURL(audio) });
  }

  async function choose(file: File, kind: 'photo' | 'audio') {
    setProcessing(true);
    setRecordedWith('');
    setSent(false);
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
    else if (!recorder.current) releaseAudioCapture.current?.();
  }

  async function start() {
    if (!canRecord || sending || processing || recordingRequest.current || recorder.current) return;
    recordingRequest.current = true;
    const request = ++intent.current;
    setSent(false);
    setError(undefined);
    setRecordedWith('');
    setProcessing(true);
    const release = beginAudioCapture();
    releaseAudioCapture.current = release;
    let stream: MediaStream | undefined;
    function finishCapture() {
      stream?.getTracks().forEach((track) => track.stop());
      release();
      if (releaseAudioCapture.current === release) releaseAudioCapture.current = null;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: {
        autoGainControl: { ideal: true },
        ...(inputId ? { deviceId: { exact: inputId } } : {}),
      } });
      if (!active.current || request !== intent.current) { finishCapture(); return; }
      const track = stream.getAudioTracks()[0];
      setRecordedWith(track?.label ?? '');
      void listInputs().then((available) => { if (active.current) setInputs(available); });
      const mimeType = audioTypes.find((type) => MediaRecorder.isTypeSupported(type));
      const capture = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32_000 } : undefined);
      recorder.current = capture;
      const parts: Blob[] = [];
      let captureFailed = false;
      capture.ondataavailable = (event) => { if (event.data.size) parts.push(event.data); };
      capture.onerror = () => {
        captureFailed = true;
        if (active.current) setError('micError');
        stop();
      };
      capture.onstop = () => {
        recorder.current = null;
        finishCapture();
        window.clearTimeout(timer.current);
        if (!active.current) return;
        setStartedAt(undefined);
        if (captureFailed) return;
        if (!parts.length) { setError('emptyRecording'); return; }
        try { audioPreview(new Blob(parts, { type: capture.mimeType })); } catch { setError('fileError'); }
      };
      capture.start();
      setSeconds(0);
      setStartedAt(Date.now());
      timer.current = window.setTimeout(stop, 60_000);
    } catch (failure) {
      recorder.current = null;
      finishCapture();
      if (active.current && request === intent.current) {
        const name = (failure as { name?: string })?.name;
        const disconnected = inputId && (name === 'NotFoundError' || name === 'OverconstrainedError');
        if (disconnected) setInputId('');
        setError(disconnected ? 'micUnavailable' : 'micError');
      }
    } finally {
      recordingRequest.current = false;
      if (active.current) setProcessing(false);
    }
  }

  const recording = startedAt !== undefined;
  const disabled = sending || processing || recording;
  function endPress() {
    window.clearTimeout(holdTimer.current);
    if (held.current) stop();
  }

  return <section className="quick-share">
    <p>{partnerName ? t.privateTo(partnerName) : t.privateToPartner}</p>
    {([[camera, 'photo', true], [photo, 'photo', false], [audio, 'audio', false]] as const).map(([input, kind, capture], index) =>
      <input key={index} hidden ref={input} type="file" disabled={disabled}
        accept={kind === 'photo' ? 'image/*' : 'audio/*'} capture={capture ? 'environment' : undefined}
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (picked) void choose(picked, kind);
        }} />)}
    {preview ? <div className="attachment-preview">
      <strong>{preview.kind === 'photo' ? t.previewPhoto : t.previewAudio}</strong>
      <small>{t.optionalSharing}</small>
      {preview.kind === 'photo' ? <img src={preview.url} alt={t.photoTitle} /> : <>
        {recordedWith && <small>{t.recordedWith(recordedWith)}</small>}
        <audio src={preview.url} controls preload="metadata" onPlay={prepareAudioPlayback} />
      </>}
      <div className="share-actions">
        <button type="button" disabled={sending} onClick={async () => {
          setSending(true);
          setError(undefined);
          try {
            await onSend(preview.kind, preview.blob.type, await encode(preview.blob));
            if (active.current) { setPreview(undefined); setSent(true); }
          } catch { if (active.current) setError('sendError'); }
          finally { if (active.current) setSending(false); }
        }}>{sending ? t.sending : preview.kind === 'photo' ? t.sendPhoto : t.sendAudio}</button>
        <button type="button" className="secondary" disabled={sending} onClick={() => {
          setPreview(undefined);
          setError(undefined);
        }}>{t.removePreview}</button>
      </div>
    </div> : <>
      <div className="share-actions">
        <button type="button" className="secondary" disabled={disabled} onClick={() => camera.current?.click()}>{t.photo}</button>
        {canRecord && <button type="button" className="secondary share-record" aria-pressed={recording}
          disabled={sending} aria-disabled={processing}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            held.current = false;
            if (recording || processing) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            holdTimer.current = window.setTimeout(() => { held.current = true; void start(); }, 350);
          }}
          onPointerUp={endPress} onPointerCancel={endPress} onLostPointerCapture={endPress}
          onContextMenu={(event) => event.preventDefault()}
          onClick={(event) => {
            if (held.current && event.detail > 0) { held.current = false; return; }
            if (processing) return;
            if (recording) stop();
            else void start();
          }}>{recording ? t.stop : t.start}</button>}
      </div>
      {recording ? <p className="recording-status" role="status">{t.recording} <span aria-hidden="true">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span></p>
        : <small>{canRecord ? t.holdHelp : t.secure}</small>}
      {canRecord && (inputs.length > 1 || Boolean(inputId)) && <label>{t.microphone}
        <select disabled={disabled} value={inputId} onChange={(event) => { setInputId(event.target.value); setError(undefined); }}>
          <option value="">{t.defaultMicrophone}</option>
          {inputId && !inputs.some((input) => input.deviceId === inputId) && <option value={inputId}>{t.disconnectedMicrophone}</option>}
          {inputs.map((input) => <option key={input.deviceId} value={input.deviceId}>{input.label}</option>)}
        </select>
      </label>}
      <div className="share-files">
        <button type="button" disabled={disabled} onClick={() => photo.current?.click()}>{t.uploadPhoto}</button>
        <button type="button" disabled={disabled} onClick={() => audio.current?.click()}>{t.uploadAudio}</button>
      </div>
      {processing && <p role="status">{t.preparing}</p>}
    </>}
    {error && <p role="alert">{t[error]}</p>}
    {sent && <p className="share-confirmation" role="status">{t.sent}</p>}
  </section>;
}
