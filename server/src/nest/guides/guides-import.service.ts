import { HttpException, Injectable } from '@nestjs/common';
import { GUIDE_PHOTOS_MAX, GUIDE_PHOTO_BYTES_MAX, type GuideImportResult } from '@trek/shared';
import { safeFetchFollow } from '../../utils/ssrfGuard';
import { boundedRasterHeader } from '../common/bounded-raster';
import { guideBad } from './guide-media';
import { extractXhsNote, xhsImageUrl, xhsPageUrl, xhsShareUrl } from './xiaohongshu-import';

const HEADERS = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
  'Accept-Language': 'zh-CN,zh;q=0.9', Accept: 'text/html,application/xhtml+xml,image/avif,image/webp,*/*' };
@Injectable()
export class GuidesImportService {
  async preview(text: string): Promise<GuideImportResult> {
    const source_url = xhsShareUrl(text);
    const signal = AbortSignal.timeout(45_000);
    try {
      const response = await safeFetchFollow(source_url, { headers: HEADERS, signal },
        { bypassInternalIpAllowed: true, timeoutMs: 20_000, maxBytes: 4 * 1024 * 1024 });
      if (!response.ok) throw guideBad('小红书暂时无法读取这条笔记，请稍后重试或重新复制分享链接');
      xhsPageUrl(response.url);
      const note = extractXhsNote(await response.text(), response.url);
      let totalBytes = 0;
      const images: GuideImportResult['images'] = [];
      const urls = note.images.slice(0, GUIDE_PHOTOS_MAX);
      // Download three at a time, retaining the original ordering even if one fails.
      for (let start = 0; start < urls.length; start += 3) {
        const batch = await Promise.all(urls.slice(start, start + 3).map(async url => {
          if (!url) return null;
          try {
            const image = await safeFetchFollow(url, { headers: { ...HEADERS, Referer: response.url }, signal },
              { bypassInternalIpAllowed: true, timeoutMs: 12_000, maxBytes: GUIDE_PHOTO_BYTES_MAX });
            if (!image.ok || !xhsImageUrl(image.url)) return null;
            const bytes = Buffer.from(await image.arrayBuffer());
            const header = boundedRasterHeader(bytes);
            if (!header || !['image/jpeg', 'image/png', 'image/webp'].includes(header.mimeType)) return null;
            return { bytes, mime: header.mimeType as GuideImportResult['images'][number]['mime'] };
          } catch { return null; }
        }));
        for (const image of batch) {
          if (!image || totalBytes + image.bytes.length > 25 * 1024 * 1024) continue;
          totalBytes += image.bytes.length;
          images.push({ mime: image.mime, data: image.bytes.toString('base64') });
        }
      }
      return { title: note.title, content: note.content, source_url, images, skipped_images: note.images.length - images.length };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw guideBad('小红书导入失败或请求超时，请稍后重试；也可以手动添加原始链接和内容');
    }
  }
}
