import { z } from 'zod';
import { GUIDE_CONTENT_MAX } from '@trek/shared';
import { guideBad } from './guide-media';

const PAGE_HOSTS = new Set(['xhslink.com', 'www.xhslink.com', 'xiaohongshu.com', 'www.xiaohongshu.com', 'rednote.com', 'www.rednote.com']);
const noteSchema = z.object({
  noteId: z.string().optional(), title: z.string().default(''), desc: z.string().default(''),
  type: z.string().optional(),
  imageList: z.array(z.object({
    url: z.string().optional(), urlDefault: z.string().optional(),
    infoList: z.array(z.object({ imageScene: z.string().optional(), url: z.string() })).optional(),
  })).default([]),
});
export function xhsPageUrl(raw: string): URL {
  let url: URL;
  try { url = new URL(raw); } catch { throw guideBad('请输入分享内容或笔记链接'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.port || !PAGE_HOSTS.has(url.hostname)
    || (url.hostname.endsWith('xhslink.com') ? !/^\/[a-z0-9/_-]+$/i.test(url.pathname)
      : !/^\/(?:explore|discovery\/item)\/[a-f0-9]{24}\/?$/i.test(url.pathname))) {
    throw guideBad('暂不支持导入这个链接');
  }
  return url;
}
export function xhsShareUrl(text: string): string {
  const urls = (text.match(/https?:\/\/[^\s<>"'`]+/gi) ?? []).map(raw => raw.replace(/[，。；！、）》）)\],.;!?]+$/, ''));
  const supported = [...new Set(urls.filter(raw => {
    try { xhsPageUrl(raw); return true; } catch { return false; }
  }))];
  if (supported.length !== 1) throw guideBad(supported.length ? '请一次导入一条笔记'
    : urls.length ? '暂不支持导入这个链接' : '未识别到笔记链接，请粘贴完整分享内容');
  return supported[0];
}
export function xhsImageUrl(raw: string): string | null {
  try {
    const url = new URL(raw.startsWith('//') ? `https:${raw}` : raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port
      || !['.xhscdn.com', '.rednotecdn.com'].some(suffix => url.hostname.endsWith(suffix))) return null;
    url.protocol = 'https:';
    return url.toString();
  } catch { return null; }
}
const object = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
function stateNote(html: string, id: string): unknown {
  for (const script of html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) {
    const match = /^\s*window\.__INITIAL_STATE__\s*=\s*([\s\S]*?)\s*;?\s*$/.exec(script[1]);
    if (!match) continue;
    try {
      // Serialized state uses undefined values. Replace tokens, leaving quoted text intact.
      const json = match[1].replace(/"(?:\\.|[^"\\])*"|\bundefined\b/g, value => value === 'undefined' ? 'null' : value);
      const state = object(JSON.parse(json));
      const rednote = object(object(state.noteData).data).noteData;
      if (rednote) return rednote;
      const map = object(object(state.note).noteDetailMap);
      const entry = map[id] ?? Object.values(map).find(entry => object(object(entry).note).noteId === id);
      if (entry) return object(entry).note;
    } catch { /* A malformed script is never executed; try the page metadata instead. */ }
  }
  return undefined;
}
function decodeHtml(value: string) {
  const named: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>' };
  return value.replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (original, token: string) => {
    if (!token.startsWith('#')) return named[token.toLowerCase()] ?? original;
    const code = Number.parseInt(token.slice(token[1].toLowerCase() === 'x' ? 2 : 1), token[1].toLowerCase() === 'x' ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : original;
  });
}
function metaNote(html: string) {
  const values = new Map<string, string[]>();
  for (const tag of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = Object.fromEntries([...tag[0].matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
      .map(match => [match[1].toLowerCase(), decodeHtml(match[2] ?? match[3])]));
    const key = attrs.property ?? attrs.name;
    if (key && attrs.content) values.set(key, [...values.get(key) ?? [], attrs.content]);
  }
  if (values.get('og:type')?.[0] !== 'article' || !values.get('og:title')?.[0]) return undefined;
  return { title: values.get('og:title')?.[0].replace(/\s*[-–]\s*(?:小红书|rednote)\s*$/i, ''),
    desc: values.get('og:description')?.[0] ?? values.get('description')?.[0] ?? '',
    imageList: (values.get('og:image') ?? []).map(url => ({ url })) };
}
export function extractXhsNote(html: string, pageUrl: string) {
  const url = xhsPageUrl(pageUrl);
  const id = url.pathname.split('/').filter(Boolean).at(-1) ?? '';
  const parsed = noteSchema.safeParse(stateNote(html, id) ?? metaNote(html));
  if (!parsed.success || (parsed.data.noteId && parsed.data.noteId !== id)) {
    throw guideBad('小红书未提供笔记内容，可能需要登录、链接失效或笔记已删除，请确认分享链接后重试');
  }
  const note = parsed.data;
  if (note.type === 'video') throw guideBad('暂不支持导入视频笔记');
  const content = note.desc.replace(/\r\n?/g, '\n').replace(/#([^#\n]+)\[话题\]#/g, '#$1')
    .trim().split('\n').join('\n\n');
  const title = (note.title.trim() || note.desc.trim().split('\n')[0] || '小红书笔记').slice(0, 200);
  if (!note.title.trim() && !note.desc.trim() && !note.imageList.length) throw guideBad('未能提取到小红书笔记内容');
  if (content.length > GUIDE_CONTENT_MAX) throw guideBad('笔记正文超过 500 KB，暂时无法导入');
  const images = note.imageList.map(image => {
    const detail = image.infoList?.find(info => ['H5_DTL', 'WB_DFT'].includes(info.imageScene ?? ''));
    return xhsImageUrl(detail?.url ?? image.urlDefault ?? image.url ?? image.infoList?.[0]?.url ?? '');
  });
  return { title, content, images };
}
