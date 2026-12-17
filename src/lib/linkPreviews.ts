import type { Attachment, Card, LinkPreview, VideoProvider } from '../types';

export interface ParsedVideoLink {
  provider: VideoProvider;
  /** Provider id for hosted videos, or null for direct files. */
  id: string | null;
  url: string;
  embedUrl: string;
  /** Known thumbnail URL without a network request (YouTube). */
  thumbnailUrl: string | null;
}

export interface CardVideoLink {
  url: string;
  name: string;
  parsed: ParsedVideoLink;
}

export interface PreviewDeps {
  fetchImpl?: typeof fetch;
  probeImage?: (url: string) => Promise<boolean>;
  probeVideo?: (url: string) => Promise<boolean>;
  timeoutMs?: number;
}

const VIDEO_FILE_EXTENSION = /\.(mp4|webm|ogg|ogv|mov|m4v)(?:$|[?#])/i;
const URL_PATTERN = /https?:\/\/[^\s<>"'`]+/gi;

function cleanUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/[),.;:!?]+$/g, '');
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^[A-Za-z0-9_-]{6,}$/.test(id) ? id : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') {
      const id = url.searchParams.get('v');
      return id && /^[A-Za-z0-9_-]{6,}$/.test(id) ? id : null;
    }
    const match = /^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/.exec(url.pathname);
    return match ? match[1] : null;
  }
  return null;
}

function vimeoId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'vimeo.com') {
    const match = /\/(\d{4,})(?:$|\/)/.exec(url.pathname);
    return match ? match[1] : null;
  }
  if (host === 'player.vimeo.com') {
    const match = /^\/video\/(\d{4,})/.exec(url.pathname);
    return match ? match[1] : null;
  }
  return null;
}

function loomId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'loom.com') return null;
  const match = /^\/(?:share|embed)\/([A-Za-z0-9-]+)/.exec(url.pathname);
  return match ? match[1] : null;
}

/** Recognises Loom, YouTube, Vimeo, and direct video file links. */
export function parseVideoLink(rawUrl: string): ParsedVideoLink | null {
  const cleaned = cleanUrl(rawUrl);
  if (!cleaned) return null;
  let url: URL;
  try {
    url = new URL(cleaned);
  } catch {
    return null;
  }

  const youtube = youtubeId(url);
  if (youtube) {
    return {
      provider: 'youtube',
      id: youtube,
      url: cleaned,
      embedUrl: `https://www.youtube.com/embed/${youtube}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${youtube}/hqdefault.jpg`,
    };
  }

  const vimeo = vimeoId(url);
  if (vimeo) {
    return {
      provider: 'vimeo',
      id: vimeo,
      url: cleaned,
      embedUrl: `https://player.vimeo.com/video/${vimeo}`,
      thumbnailUrl: null,
    };
  }

  const loom = loomId(url);
  if (loom) {
    return {
      provider: 'loom',
      id: loom,
      url: cleaned,
      embedUrl: `https://www.loom.com/embed/${loom}`,
      thumbnailUrl: null,
    };
  }

  if (VIDEO_FILE_EXTENSION.test(url.pathname + url.search)) {
    return {
      provider: 'direct',
      id: null,
      url: cleaned,
      embedUrl: cleaned,
      thumbnailUrl: null,
    };
  }

  return null;
}

/** Returns all http(s) links in a block of text. */
export function extractLinksFromText(text: string): string[] {
  if (!text) return [];
  const found: string[] = [];
  const seen = new Set<string>();
  for (const match of text.match(URL_PATTERN) ?? []) {
    const cleaned = cleanUrl(match);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    found.push(cleaned);
  }
  return found;
}

export function linkUrlOf(attachment: Attachment): string | null {
  const direct = attachment.url?.trim();
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  if (attachment.mime === 'text/uri-list' && /^https?:\/\//i.test(attachment.dataUrl)) {
    return attachment.dataUrl;
  }
  return null;
}

/** Video links found in the card description and link attachments. */
export function collectCardVideoLinks(card: Pick<Card, 'description' | 'attachments'>): CardVideoLink[] {
  const result: CardVideoLink[] = [];
  const seen = new Set<string>();
  const add = (rawUrl: string, name: string) => {
    const parsed = parseVideoLink(rawUrl);
    if (!parsed) return;
    const key = parsed.url.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push({ url: parsed.url, name, parsed });
  };

  for (const url of extractLinksFromText(card.description)) {
    add(url, 'Description link');
  }
  for (const attachment of card.attachments) {
    const url = linkUrlOf(attachment);
    if (url) add(url, attachment.name);
  }
  return result;
}

function defaultTimeout(timeoutMs: number | undefined): number {
  return typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
    ? timeoutMs
    : 4000;
}

function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve(fallback);
    }, ms);
    promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(fallback);
      },
    );
  });
}

function defaultProbeImage(url: string): Promise<boolean> {
  if (typeof Image === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const image = new Image();
    const timer = setTimeout(() => resolve(false), 3500);
    image.onload = () => {
      clearTimeout(timer);
      resolve(true);
    };
    image.onerror = () => {
      clearTimeout(timer);
      resolve(false);
    };
    image.src = url;
  });
}

function defaultProbeVideo(url: string): Promise<boolean> {
  if (typeof document === 'undefined') return Promise.resolve(false);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      video.removeAttribute('src');
      video.load();
      resolve(value);
    };
    const timer = setTimeout(() => finish(false), 3500);
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.onloadedmetadata = () => {
      clearTimeout(timer);
      finish(true);
    };
    video.onerror = () => {
      clearTimeout(timer);
      finish(false);
    };
    video.src = url;
  });
}

function oembedEndpoint(parsed: ParsedVideoLink): string | null {
  if (parsed.provider === 'youtube') {
    return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(parsed.url)}`;
  }
  if (parsed.provider === 'vimeo') {
    return `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(parsed.url)}`;
  }
  if (parsed.provider === 'loom') {
    return `https://www.loom.com/v1/oembed?url=${encodeURIComponent(parsed.url)}`;
  }
  return null;
}

interface OEmbedData {
  title?: unknown;
  thumbnail_url?: unknown;
}

async function fetchOEmbed(
  endpoint: string,
  fetchImpl: typeof fetch,
  timeoutMs: number,
): Promise<OEmbedData | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      signal: controller?.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return null;
    return (await response.json()) as OEmbedData;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function humanTitle(parsed: ParsedVideoLink): string {
  if (parsed.provider === 'youtube') return 'YouTube video';
  if (parsed.provider === 'vimeo') return 'Vimeo video';
  if (parsed.provider === 'loom') return 'Loom video';
  try {
    const url = new URL(parsed.url);
    const file = url.pathname.split('/').filter(Boolean).pop();
    return file ? decodeURIComponent(file) : 'Video';
  } catch {
    return 'Video';
  }
}

/**
 * Fetches preview metadata for one video link and checks that the thumbnail
 * can load. It never throws and returns null when offline or when the link
 * cannot be previewed, so saving the card is never blocked.
 */
export async function fetchVideoPreview(
  rawUrl: string,
  deps: PreviewDeps = {},
): Promise<LinkPreview | null> {
  const parsed = parseVideoLink(rawUrl);
  if (!parsed) return null;
  const timeoutMs = defaultTimeout(deps.timeoutMs);
  const probeImage = deps.probeImage ?? defaultProbeImage;
  const probeVideo = deps.probeVideo ?? defaultProbeVideo;
  const fetchImpl = deps.fetchImpl ?? (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);

  if (parsed.provider === 'direct') {
    const playable = await withTimeout(probeVideo(parsed.url), timeoutMs, false);
    if (!playable) return null;
    return {
      url: parsed.url,
      provider: 'direct',
      embedUrl: parsed.embedUrl,
      thumbnailUrl: '',
      title: humanTitle(parsed),
      addedAt: new Date().toISOString(),
    };
  }

  let data: OEmbedData | null = null;
  const endpoint = oembedEndpoint(parsed);
  if (endpoint && fetchImpl) {
    data = await fetchOEmbed(endpoint, fetchImpl, timeoutMs);
  }

  const oembedThumb =
    data && typeof data.thumbnail_url === 'string' && /^https?:\/\//i.test(data.thumbnail_url)
      ? data.thumbnail_url
      : null;
  const thumbnailUrl = parsed.thumbnailUrl ?? oembedThumb;
  if (!thumbnailUrl) return null;
  const imageOk = await withTimeout(probeImage(thumbnailUrl), timeoutMs, false);
  if (!imageOk) return null;

  const title =
    data && typeof data.title === 'string' && data.title.trim()
      ? data.title.trim()
      : humanTitle(parsed);

  return {
    url: parsed.url,
    provider: parsed.provider,
    embedUrl: parsed.embedUrl,
    thumbnailUrl,
    title,
    addedAt: new Date().toISOString(),
  };
}

export function previewForUrl(
  card: Pick<Card, 'linkPreviews'>,
  url: string,
): LinkPreview | null {
  const parsed = parseVideoLink(url);
  const key = parsed?.url ?? cleanUrl(url) ?? url;
  const previews = card.linkPreviews ?? {};
  const direct = previews[key] ?? previews[url];
  if (direct) return direct;
  if (!parsed) return null;
  // Match the same hosted video even when the link uses another URL form
  // (for example youtu.be vs youtube.com/watch).
  for (const preview of Object.values(previews)) {
    const other = parseVideoLink(preview.url);
    if (!other || other.provider !== parsed.provider) continue;
    if (parsed.id && other.id === parsed.id) return preview;
    if (!parsed.id && other.embedUrl === parsed.embedUrl) return preview;
  }
  return null;
}
