type AudioSession = { type: 'auto' | 'playback' | 'play-and-record' };
let activeCaptures = 0;

function setAudioSession(type: AudioSession['type']) {
  const session = (navigator as Navigator & { audioSession?: AudioSession }).audioSession;
  if (!session) return;
  try {
    session.type = type;
  } catch {
    // Recording and playback can still use the browser's default route.
  }
}

export function prepareAudioPlayback() {
  if (activeCaptures === 0) setAudioSession('playback');
}

export function beginAudioCapture() {
  if (activeCaptures++ === 0) setAudioSession('play-and-record');
  let released = false;
  return () => {
    if (released) return;
    released = true;
    --activeCaptures;
    prepareAudioPlayback();
  };
}
