import { expect, it } from 'vitest';
import { render, screen } from '../../../tests/helpers/render';
import { GuideContent } from './GuideContent';

it('renders formatted text while excluding Markdown and HTML images', () => {
  render(<GuideContent content={'# Notes\n\nText **bold**\n\n- Tea\n\n| Stop | Time |\n| --- | --- |\n| Temple | 9am |\n\n![Remote](https://example.org/a.png)\n\n![Local](/guide-photos/abc)\n\n<img src="https://example.org/b.png" />'} />);
  expect(screen.getByRole('heading', { name: 'Notes' })).toBeVisible();
  expect(screen.getByRole('table')).toBeVisible();
  expect(screen.getByRole('list')).toBeVisible();
  expect(screen.queryAllByRole('img')).toHaveLength(0);
});
