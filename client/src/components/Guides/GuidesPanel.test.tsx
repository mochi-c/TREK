import { beforeEach, describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import userEvent from '@testing-library/user-event';
import { render, screen, waitFor, within } from '../../../tests/helpers/render';
import { server } from '../../../tests/helpers/msw/server';
import { resetAllStores } from '../../../tests/helpers/store';
import { buildTrip, buildUser } from '../../../tests/helpers/factories';
import { useTripStore } from '../../store/tripStore';
import { useAuthStore } from '../../store/authStore';
import { usePermissionsStore } from '../../store/permissionsStore';
import type { GuidesState, GuideWrite, TripGuide } from '@trek/shared';
import GuidesPanel from './GuidesPanel';
import { GuidePlaceSection } from './GuidePlaceSection';

let tripId = 9300;
let data: GuidesState;
const note = (patch: Partial<TripGuide> = {}): TripGuide => ({ id: 1, trip_id: tripId, title: 'Reference',
  source_url: 'https://example.org/note', content: '# Notes', place_ids: [5], photos: [], cover_photo_id: null,
  created_at: '', updated_at: '', ...patch });
beforeEach(() => {
  resetAllStores(); tripId++;
  useAuthStore.setState({ user: buildUser({ id: 1, role: 'admin' }) });
  useTripStore.setState({ trip: buildTrip({ id: tripId }) });
  data = { guides: [], targets: [{ place_id: 5, name: 'Temple' }, { place_id: 6, name: 'Tea shop' }] };
  server.use(
    http.get(`/api/trips/${tripId}/guides`, () => HttpResponse.json(data)),
    http.post(`/api/trips/${tripId}/guides`, async ({ request }) => {
      const input = await request.json() as GuideWrite;
      const guide = note(input);
      data.guides.push(guide); return HttpResponse.json({ guide });
    }),
    http.put(`/api/trips/${tripId}/guides/:id`, async ({ request, params }) => {
      const guide = data.guides.find(guide => guide.id === Number(params.id));
      if (!guide) return HttpResponse.json({ error: 'Missing' }, { status: 404 });
      Object.assign(guide, await request.json()); return HttpResponse.json({ guide });
    }),
    http.put(`/api/trips/${tripId}/guides/:id/places`, async ({ request, params }) => {
      const guide = data.guides.find(guide => guide.id === Number(params.id));
      if (!guide) return HttpResponse.json({ error: 'Missing' }, { status: 404 });
      Object.assign(guide, await request.json()); return HttpResponse.json({ guide });
    }),
    http.delete(`/api/trips/${tripId}/guides/:id`, ({ params }) => {
      data.guides = data.guides.filter(guide => guide.id !== Number(params.id)); return HttpResponse.json({ success: true });
    }),
  );
});
describe('Image notes and place links', () => {
  it.each([false, true])('imports share text into an editable local draft, then cancels without saving (phone=%s)', async mobile => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:imported'), revokeObjectURL: vi.fn() }));
    let received = '';
    server.use(http.post(`/api/trips/${tripId}/guides/import`, async ({ request }) => {
      received = (await request.json() as { text: string }).text;
      return HttpResponse.json({ title: '小红书笔记', source_url: 'https://xhslink.com/o/3jfYEGowvh', content: '完整中文正文',
        images: [1, 2, 3].map(() => ({ mime: 'image/png', data: btoa('photo') })), skipped_images: 0 });
    }));
    const user = userEvent.setup();
    render(<GuidesPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Import' }));
    const importer = within(await screen.findByRole('dialog', { name: 'Import guide' }));
    const text = '半夜在男朋友手机里发现了这个怎么办… https://xhslink.com/o/3jfYEGowvh 复制后打开【小红书】';
    await user.type(importer.getByRole('textbox', { name: 'Shared note' }), text);
    await user.click(importer.getByRole('button', { name: 'Extract content' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add guide' }));
    expect(received).toBe(text);
    expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('小红书笔记');
    expect(editor.getByRole('textbox', { name: 'Content' })).toHaveValue('完整中文正文');
    expect(editor.getByRole('textbox', { name: 'Original link' })).toHaveValue('https://xhslink.com/o/3jfYEGowvh');
    await waitFor(() => expect(editor.getAllByRole('img')).toHaveLength(3));
    expect(editor.queryByLabelText('Upload cover')).not.toBeInTheDocument();
    expect(data.guides).toEqual([]);
    await user.click(editor.getByRole('button', { name: 'Cancel' }));
    expect(data.guides).toEqual([]);
    vi.unstubAllGlobals();
  });
  it('retains pasted share text after extraction fails so the user can retry', async () => {
    server.use(http.post(`/api/trips/${tripId}/guides/import`, () => HttpResponse.json({ error: '小红书暂时无法读取' }, { status: 400 })));
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Import' }));
    const importer = within(await screen.findByRole('dialog', { name: 'Import guide' }));
    await user.type(importer.getByRole('textbox', { name: 'Shared note' }), 'https://xhslink.com/o/a');
    await user.click(importer.getByRole('button', { name: 'Extract content' }));
    expect(await importer.findByRole('alert')).toHaveTextContent('小红书暂时无法读取');
    expect(importer.getByRole('textbox', { name: 'Shared note' })).toHaveValue('https://xhslink.com/o/a');
    expect(data.guides).toEqual([]);
  });
  it.each([false, true])('creates a Markdown note and reads the source and linked places (phone=%s)', async mobile => {
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Add guide' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add guide' }));
    await user.type(editor.getByRole('textbox', { name: 'Title' }), 'Kyoto notes');
    await user.type(editor.getByRole('textbox', { name: 'Original link' }), 'https://example.org/notes');
    await user.type(editor.getByRole('textbox', { name: 'Content' }), '# Tea guide\n\nRead before visiting');
    await user.click(editor.getByRole('button', { name: 'Link place' }));
    await user.click(await screen.findByRole('button', { name: 'Temple' }));
    await user.click(editor.getByRole('button', { name: 'Preview' }));
    expect(editor.getByRole('heading', { name: 'Tea guide' })).toBeVisible();
    expect(editor.queryByRole('button', { name: 'Content format' })).not.toBeInTheDocument();
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(await screen.findByRole('button', { name: 'Read guide Kyoto notes' }));
    const detail = within(await screen.findByRole('dialog', { name: 'Kyoto notes' }));
    expect(detail.getByRole('heading', { name: 'Tea guide' })).toBeVisible();
    expect(detail.getByRole('link', { name: 'Open original link' })).toHaveAttribute('href', 'https://example.org/notes');
    await user.click(detail.getByRole('button', { name: 'Unlink Temple' }));
    await waitFor(() => expect(data.guides[0].place_ids).toEqual([]));
    await waitFor(() => expect(detail.getByRole('button', { name: /^Edit$/ })).toBeEnabled());
    await user.click(detail.getByRole('button', { name: /^Edit$/ }));
    const edited = within(await screen.findByRole('dialog', { name: 'Edit guide' }));
    await user.clear(edited.getByRole('textbox', { name: 'Title' }));
    await user.type(edited.getByRole('textbox', { name: 'Title' }), 'Updated Kyoto');
    await user.click(edited.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.guides[0].title).toBe('Updated Kyoto'));
  });
  it.each([false, true])('creates from a place with the link preselected (phone=%s)', async mobile => {
    const user = userEvent.setup(); render(<GuidePlaceSection tripId={tripId} placeId={5} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Add guide' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add guide' }));
    expect(editor.getByRole('button', { name: 'Unlink Temple' })).toBeVisible();
    await user.type(editor.getByRole('textbox', { name: 'Title' }), 'Temple reference');
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.guides[0]?.place_ids).toEqual([5]));
  });
  it('imports Markdown and rejects HTML files', async () => {
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Add guide' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add guide' }));
    await user.upload(editor.getByLabelText('Import file', { selector: 'input' }), new File(['# Imported'], 'Reference.md', { type: 'text/markdown' }));
    await waitFor(() => expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Reference'));
    await user.click(editor.getByRole('button', { name: 'Preview' }));
    expect(editor.getByRole('heading', { name: 'Imported' })).toBeVisible();
    expect(editor.getByLabelText('Import file', { selector: 'input' })).toHaveAttribute('accept', '.md,.markdown,.txt');
  });
  it('keeps the draft after failed saves', async () => {
    server.use(http.post(`/api/trips/${tripId}/guides`, () => HttpResponse.json({ error: 'Guide permission denied' }, { status: 403 })));
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Add guide' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add guide' }));
    await user.type(editor.getByRole('textbox', { name: 'Title' }), 'Draft');
    await user.click(editor.getByRole('button', { name: 'Save' }));
    expect(await editor.findByRole('alert')).toHaveTextContent('Guide permission denied');
    expect(editor.getByRole('textbox', { name: 'Title' })).toHaveValue('Draft');
  });
  it.each([false, true])('reorders all images and cancels drafts without saving (phone=%s)', async mobile => {
    let blobNumber = 0;
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => `blob:photo-${++blobNumber}`), revokeObjectURL: vi.fn() }));
    data.guides = [note()];
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Read guide Reference' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Reference' })).getByRole('button', { name: /^Edit$/ }));
    const editor = within(await screen.findByRole('dialog', { name: 'Edit guide' }));
    await user.upload(editor.getByLabelText('Add images', { selector: 'input' }), [
      new File(['photo'], 'first.png', { type: 'image/png' }), new File(['photo2'], 'second.jpg', { type: 'image/jpeg' }),
    ]);
    expect(editor.getAllByRole('img')).toHaveLength(2);
    expect(editor.queryByLabelText('Upload cover')).not.toBeInTheDocument();
    expect(editor.queryByRole('button', { name: 'Set as cover' })).not.toBeInTheDocument();
    expect(editor.queryByRole('button', { name: 'Insert into text' })).not.toBeInTheDocument();
    editor.getAllByRole('button', { name: 'Reorder image 2' })[0].focus();
    await user.keyboard('{ArrowLeft}');
    expect(editor.getByRole('img', { name: 'Image 1' })).toHaveAttribute('src', 'blob:photo-2');
    await user.click(editor.getByRole('button', { name: 'Preview' }));
    expect(editor.getAllByRole('img')).toHaveLength(2);
    await user.click(editor.getByRole('button', { name: 'Remove image 1' }));
    expect(editor.getAllByRole('img')).toHaveLength(1);
    expect(editor.getByRole('img', { name: 'Image 1' })).toHaveAttribute('src', 'blob:photo-1');
    await user.click(editor.getByRole('button', { name: 'Cancel' }));
    expect(data.guides[0]).toEqual(note());
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
  it('sends each image once in multipart and leaves cover derivation to the server', async () => {
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() }));
    let received = '';
    server.use(http.post(`/api/trips/${tripId}/guides/media`, async ({ request }) => {
      received = await request.text();
      const json = /name="data"\r\n\r\n([^\r]*)/.exec(received)?.[1];
      if (!json) throw new Error('Multipart data field missing');
      const input = JSON.parse(json);
      expect(input).not.toHaveProperty('cover_photo_id');
      const guide = note({ ...input, cover_photo_id: input.photo_ids[0],
        photos: input.photo_ids.map((id: string) => ({ id, mime: 'image/png', width: 1, height: 1 })) });
      data.guides.push(guide); return HttpResponse.json({ guide });
    }));
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Add guide' }));
    const editor = within(await screen.findByRole('dialog', { name: 'Add guide' }));
    await user.type(editor.getByRole('textbox', { name: 'Title' }), 'Photos');
    await user.upload(editor.getByLabelText('Add images', { selector: 'input' }), new File(['photo'], 'first.png', { type: 'image/png' }));
    await user.click(editor.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(data.guides).toHaveLength(1));
    expect(received).toContain('name="photos"; filename="');
    expect(received).toContain('Content-Type: image/png');
    expect(data.guides[0].photos).toHaveLength(1);
    expect(data.guides[0].cover_photo_id).toBe(data.guides[0].photos[0].id);
    vi.unstubAllGlobals();
  });
  it('searches by place and opens one note reader', async () => {
    data.guides = [note(), note({ id: 2, title: 'Second' })];
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} />);
    await screen.findByRole('button', { name: 'Read guide Reference' });
    await user.type(screen.getByRole('searchbox'), 'Temple');
    expect(screen.getAllByRole('article')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Read guide Reference' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    const close = within(screen.getByRole('dialog')).getAllByRole('button', { name: /^Close$/ });
    await user.click(close[close.length - 1]);
    await user.click(screen.getByRole('button', { name: 'Read guide Second' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('dialog', { name: 'Second' })).toBeVisible();
  });
  it('deletes with confirmation and retains places', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true); data.guides = [note()];
    const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} />);
    await user.click(await screen.findByRole('button', { name: 'Read guide Reference' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Reference' })).getByRole('button', { name: /^Delete$/ }));
    await waitFor(() => expect(data.guides).toEqual([]));
    expect(data.targets).toHaveLength(2); vi.restoreAllMocks();
  });
  it.each([false, true])('read-only members can read without write controls (phone=%s)', async mobile => {
    useAuthStore.setState({ user: buildUser({ id: 2, role: 'user' }) });
    useTripStore.setState({ trip: buildTrip({ id: tripId, user_id: 1 }) });
    usePermissionsStore.setState({ permissions: { guide_edit: 'trip_owner' } });
    data.guides = [note()]; const user = userEvent.setup(); render(<GuidesPanel tripId={tripId} mobile={mobile} />);
    await user.click(await screen.findByRole('button', { name: 'Read guide Reference' }));
    expect(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
    const detail = within(screen.getByRole('dialog', { name: 'Reference' }));
    expect(detail.queryByRole('button', { name: /^Edit$/ })).not.toBeInTheDocument();
    expect(detail.queryByRole('button', { name: /^Delete$/ })).not.toBeInTheDocument();
    expect(detail.getByRole('button', { name: 'Open place Temple' })).toBeVisible();
  });
});
