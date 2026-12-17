export interface AudioPlaybackState {
  key: string | null;
  playing: boolean;
}

type Listener = () => void;

let element: HTMLAudioElement | null = null;
let currentKey: string | null = null;
let currentSrc: string | null = null;
let playing = false;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) listener();
}

function ensureElement(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (element) return element;
  element = new Audio();
  element.preload = 'metadata';
  element.addEventListener('play', () => {
    playing = true;
    emit();
  });
  element.addEventListener('pause', () => {
    playing = false;
    emit();
  });
  element.addEventListener('ended', () => {
    playing = false;
    emit();
  });
  return element;
}

export function getAudioPlaybackState(): AudioPlaybackState {
  return { key: currentKey, playing };
}

export function subscribeAudioPlayback(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Plays a clip and stops any other clip that is already playing. */
export function toggleAudioPlayback(key: string, src: string): void {
  const audio = ensureElement();
  if (!audio) return;
  if (currentKey === key && currentSrc === src && !audio.paused && playing) {
    audio.pause();
    playing = false;
    emit();
    return;
  }
  if (audio.pause) audio.pause();
  if (currentSrc !== src) {
    audio.src = src;
    currentSrc = src;
  }
  currentKey = key;
  playing = true;
  emit();
  const result = audio.play();
  if (result && typeof result.catch === 'function') {
    result.catch(() => {
      if (currentKey === key) {
        playing = false;
        emit();
      }
    });
  }
}

export function stopAudioPlayback(): void {
  if (element && !element.paused) element.pause();
  playing = false;
  currentKey = null;
  currentSrc = null;
  emit();
}
