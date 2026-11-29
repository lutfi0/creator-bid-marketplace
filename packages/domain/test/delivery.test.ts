import { describe, expect, it } from 'vitest';
import { isVideoLink, sniffVideoType } from '../src';

describe('the link that completes a delivery', () => {
  it('has to point at a video on the campaign platform', () => {
    for (const link of [
      'https://www.tiktok.com/@creator/video/7301234567890123456',
      'https://tiktok.com/@a.b_c/video/1?lang=de',
      'https://vm.tiktok.com/ZMabc123/',
    ]) expect(isVideoLink('tiktok', link)).toBe(true);
    for (const link of ['https://www.instagram.com/reel/Cx123abc/', 'https://instagram.com/p/AbC-1_2']) expect(isVideoLink('instagram', link)).toBe(true);
    for (const link of [
      'https://www.tiktok.com/',
      'https://www.tiktok.com/@creator',
      'http://www.tiktok.com/@a/video/1',
      'https://tiktok.com.evil.test/@a/video/1',
      'https://evil.test/@a/video/1?tiktok.com',
      'https://nottiktok.com/@a/video/1',
      'https://user@tiktok.com/@a/video/1',
      'javascript:alert(1)',
      'https://www.instagram.com/reel/abc/',
    ]) expect(isVideoLink('tiktok', link)).toBe(false);
    expect(isVideoLink('instagram', 'https://www.instagram.com/')).toBe(false);
  });
});


describe('an uploaded file', () => {
  /** The first bytes of a file: a box size, then a name, then a brand. */
  const head = (size: string, ...words: string[]) => Uint8Array.from([...(size + words.join(''))], (c) => c.charCodeAt(0));

  it('counts as a video by what it starts with', () => {
    expect(sniffVideoType(head('\0\0\0\x20', 'ftyp', 'isom'))).toBe('video/mp4');
    expect(sniffVideoType(head('\0\0\0\x14', 'ftyp', 'qt  '))).toBe('video/quicktime');
    expect(sniffVideoType(head('\0\0\0\x08', 'wide', '\0\0\0\0'))).toBe('video/quicktime');
    expect(sniffVideoType(new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]))).toBe('video/webm');
  });

  it('is refused when it is a photo, a sound file or text that happens to contain a box name', () => {
    for (const brand of ['heic', 'avif', 'M4A ']) expect(sniffVideoType(head('\0\0\0\x18', 'ftyp', brand))).toBeNull();
    expect(sniffVideoType(head('Get ', 'free', ' now'))).toBeNull();
    expect(sniffVideoType(head('\x89PNG', '\r\n\x1a\n', '\0\0\0\r'))).toBeNull();
  });
});
