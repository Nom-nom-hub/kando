import { describe, expect, it } from 'vitest';
import { bufferToBase64Url, pushStateLabel, urlBase64ToUint8Array } from './push';

describe('push helpers', () => {
  it('converts a base64url VAPID key to bytes', () => {
    const bytes = urlBase64ToUint8Array('aGVsbG8');
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111]);
    const withUrlChars = urlBase64ToUint8Array('-w');
    expect(Array.from(withUrlChars)).toEqual([251]);
  });

  it('converts an ArrayBuffer to unpadded base64url', () => {
    const buffer = new Uint8Array([104, 101, 108, 108, 111]).buffer;
    expect(bufferToBase64Url(buffer)).toBe('aGVsbG8');
    expect(bufferToBase64Url(null)).toBe('');
  });

  it('labels every browser push state', () => {
    expect(pushStateLabel('subscribed')).toBe('On for this browser');
    expect(pushStateLabel('unsubscribed')).toBe('Off for this browser');
    expect(pushStateLabel('denied')).toContain('blocked');
    expect(pushStateLabel('disabled')).toContain('not configured');
    expect(pushStateLabel('unsupported')).toContain('does not support');
  });
});
