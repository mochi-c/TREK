import { describe, expect, it } from 'vitest';
import { guideWriteSchema, guidePatchSchema, guideSourceSchema, GUIDE_CONTENT_MAX } from './guides.schema';

describe('Guide contracts', () => {
  it('allows source-only guides and preserves exact static content', () => {
    expect(guideWriteSchema.parse({ title: '  Kyoto  ', source_url: 'https://example.org/note' }))
      .toEqual({ title: 'Kyoto', source_url: 'https://example.org/note', content: '', place_ids: [] });
    expect(guideWriteSchema.parse({ title: 'Notes', content: '  # Tea\n\nText  ' }).content).toBe('  # Tea\n\nText  ');
  });
  it.each(['javascript:alert(1)', 'data:text/html,hello', 'file:///etc/passwd', '//example.org', 'not a url'])('rejects executable or invalid source %s', value => {
    expect(guideSourceSchema.safeParse(value).success).toBe(false);
  });
  it.each([{ title: '' }, { title: ' ' }, { title: 'a'.repeat(201) }, { title: 'A', format: 'pdf' },
    { title: 'A', place_ids: [0] }, { title: 'A', place_ids: ['1'] }, { title: 'A', trip_id: 3 },
    { title: 'A', content: 'a'.repeat(GUIDE_CONTENT_MAX + 1) }])('rejects invalid input', input => {
    expect(guideWriteSchema.safeParse(input).success).toBe(false);
  });
  it('patches only the requested field without injecting defaults', () => {
    expect(guidePatchSchema.parse({ content: '' })).toEqual({ content: '' });
    expect(guidePatchSchema.parse({ place_ids: [] })).toEqual({ place_ids: [] });
  });
  it('rejects repeated photo IDs, unknown format and separate cover edits', () => {
    const id = 'd0d534cc-a4a3-4a83-a97c-a55bf3d10e24';
    expect(guideWriteSchema.safeParse({ title: 'Images', photo_ids: [id, id] }).success).toBe(false);
    expect(guideWriteSchema.safeParse({ title: 'Images', cover_photo_id: '../file' }).success).toBe(false);
    expect(guideWriteSchema.safeParse({ title: 'Images', cover_photo_id: id }).success).toBe(false);
    expect(guidePatchSchema.safeParse({ cover_photo_id: null }).success).toBe(false);
    expect(guideWriteSchema.safeParse({ title: 'Images', format: 'html' }).success).toBe(false);
  });
});
