import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GuidesImportService } from '../../../src/nest/guides/guides-import.service';
import { extractXhsNote, xhsImageUrl, xhsShareUrl } from '../../../src/nest/guides/xiaohongshu-import';
import { safeFetchFollow } from '../../../src/utils/ssrfGuard';

vi.mock('../../../src/utils/ssrfGuard', () => ({ safeFetchFollow: vi.fn() }));
const ID = '6b2a37ec000000002a010af6';
const PAGE = `https://www.rednote.com/discovery/item/${ID}`;
const IMAGE = 'https://sns-web-i10.rednotecdn.com/note/one.jpg';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64');
const note = { noteId: ID, title: '京都游记', desc: '第一段\n第二段\n#京都[话题]#', imageList: [{ url: IMAGE }] };
const html = (value: unknown = note) => `<script>window.__INITIAL_STATE__=${JSON.stringify({ noteData: { data: { noteData: value } } })}</script>`;
function response(body: string | Buffer, url: string, status = 200) {
  const result = new Response(body, { status });
  Object.defineProperty(result, 'url', { value: url });
  return result;
}
beforeEach(() => vi.mocked(safeFetchFollow).mockReset());
describe('Xiaohongshu share parsing', () => {
  it('recognizes a note URL in Chinese share text and trims delimiters', () => {
    expect(xhsShareUrl('京都游记 https://xhslink.com/o/3jfYEGowvh。 复制后打开【小红书】')).toBe('https://xhslink.com/o/3jfYEGowvh');
    expect(xhsShareUrl(`链接（https://www.xiaohongshu.com/explore/${ID}?xsec_token=abc）`))
      .toBe(`https://www.xiaohongshu.com/explore/${ID}?xsec_token=abc`);
  });
  it.each(['https://xhslink.com.evil.test/o/a', 'http://xhslink.com/o/a', 'https://me:secret@xhslink.com/o/a',
    'https://xhslink.com:8443/o/a', 'https://127.0.0.1/o/a', 'https://www.xiaohongshu.com/user/profile/abc',
    '只有文案没有链接', 'https://xhslink.com/o/a https://xhslink.com/o/b'])('rejects unsupported or ambiguous input: %s', text => {
    expect(() => xhsShareUrl(text)).toThrow();
  });
  it('reads original Chinese Rednote content, normalizes topics and prefers detail images', () => {
    const result = extractXhsNote(html({ ...note, imageList: [{ url: 'http://sns-web-i10.rednotecdn.com/thumb.jpg',
      infoList: [{ imageScene: 'H5_DTL', url: IMAGE }] }] }), PAGE);
    expect(result).toEqual({ title: note.title, content: '第一段\n\n第二段\n\n#京都', images: [IMAGE] });
  });
  it('reads the desktop note map, handling undefined tokens without modifying text or running scripts', () => {
    const json = JSON.stringify({ note: { noteDetailMap: { [ID]: { note: { ...note, desc: 'undefined stays text' }, cache: null } } } })
      .replace('"cache":null', '"cache":undefined');
    expect(extractXhsNote(`<script>window.__INITIAL_STATE__=${json};</script>`, PAGE).content).toBe('undefined stays text');
    expect(() => extractXhsNote('<script>window.__INITIAL_STATE__=alert("bad")</script>', PAGE)).toThrow();
  });
  it('uses article metadata when state is absent, decodes entities and keeps all images', () => {
    const data = extractXhsNote(`<meta property="og:type" content="article"><meta property="og:title" content="Tea &amp; travel - 小红书">
      <meta property="og:description" content="Tea &#x1f375;"><meta property="og:image" content="${IMAGE}">`, PAGE);
    expect(data.title).toBe('Tea & travel'); expect(data.content).toBe('Tea 🍵'); expect(data.images).toEqual([IMAGE]);
  });
  it('refuses an unrelated note, login page and video note', () => {
    expect(() => extractXhsNote(html({ ...note, noteId: 'another' }), PAGE)).toThrow();
    expect(() => extractXhsNote('<title>Login</title>', PAGE)).toThrow();
    expect(() => extractXhsNote(html({ ...note, type: 'video' }), PAGE)).toThrow();
  });
  it.each(['https://evil.test/image.jpg', 'https://rednotecdn.com.evil.test/a', 'https://localhost/a', 'file:///tmp/a',
    'https://user:pass@sns-web-i10.rednotecdn.com/a', 'https://sns-web-i10.rednotecdn.com:444/a'])('refuses image host %s', url => {
    expect(xhsImageUrl(url)).toBeNull();
  });
});
describe('Guide import preview', () => {
  it('downloads valid image bytes with bounded guarded fetches and returns a draft without persistence', async () => {
    vi.mocked(safeFetchFollow).mockResolvedValueOnce(response(html(), PAGE)).mockResolvedValueOnce(response(png, IMAGE));
    const result = await new GuidesImportService().preview('京都 https://xhslink.com/o/a 分享文案');
    expect(result).toMatchObject({ title: note.title, source_url: 'https://xhslink.com/o/a', skipped_images: 0,
      images: [{ mime: 'image/png', data: png.toString('base64') }] });
    for (const call of vi.mocked(safeFetchFollow).mock.calls) {
      expect(call[2]).toMatchObject({ bypassInternalIpAllowed: true });
      expect(call[2]?.maxBytes).toBeGreaterThan(0);
      expect(call[1]?.headers).not.toHaveProperty('Cookie');
      expect(call[1]?.headers).not.toHaveProperty('Authorization');
    }
  });
  it('reports missing images while retaining text and ordering of successful images', async () => {
    const two = `${IMAGE}?two`;
    vi.mocked(safeFetchFollow).mockResolvedValueOnce(response(html({ ...note, imageList: [{ url: IMAGE }, { url: two }, { url: 'http://127.0.0.1/a' }] }), PAGE))
      .mockResolvedValueOnce(response('not an image', IMAGE)).mockResolvedValueOnce(response(png, two));
    const result = await new GuidesImportService().preview('https://xhslink.com/o/a');
    expect(result.images).toHaveLength(1); expect(result.skipped_images).toBe(2); expect(result.content).toContain('第一段');
    expect(safeFetchFollow).toHaveBeenCalledTimes(3);
  });
  it('rejects HTTP failures, unavailable state and unrelated final destinations with readable errors', async () => {
    vi.mocked(safeFetchFollow).mockResolvedValueOnce(response('', PAGE, 403));
    await expect(new GuidesImportService().preview('https://xhslink.com/o/a')).rejects.toMatchObject({ response: { error: expect.stringMatching(/无法读取/) } });
    vi.mocked(safeFetchFollow).mockResolvedValueOnce(response(html(), 'https://evil.test/note'));
    await expect(new GuidesImportService().preview('https://xhslink.com/o/a')).rejects.toMatchObject({ response: { error: expect.stringMatching(/不支持/) } });
    vi.mocked(safeFetchFollow).mockRejectedValueOnce(new Error('Timeout'));
    await expect(new GuidesImportService().preview('https://xhslink.com/o/a')).rejects.toMatchObject({ response: { error: expect.stringMatching(/超时/) } });
  });
});
