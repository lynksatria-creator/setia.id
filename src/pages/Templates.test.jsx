import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import Templates, { createPreviewInvitation } from './Templates';
import PublicInvitation from './PublicInvitation';

const template = {
  name: 'Klasik Emas',
  category: 'Pernikahan',
  description: 'Klasik dan elegan',
  palette: 'gold',
  colors: ['#b88e44', '#fffdf8'],
  active: true,
};

test('shows an illustrated, theme-specific invitation mockup on each template card', () => {
  const { container } = render(<Templates templates={[template]} demos={[]} />);
  const mockup = container.querySelector('.template-phone-mockup');

  expect(mockup.querySelector('.template-phone-art')).not.toBeNull();
  expect(mockup.querySelector('.template-phone-copy strong').textContent).toBe('Aulia & Farhan');
  expect(mockup.querySelector('.template-phone-action').textContent).toBe('Buka Undangan');
  expect(mockup.style.getPropertyValue('--template-cover-image')).toContain('images.unsplash.com');
});

test('opens an accessible template preview modal with a link to use the template', () => {
  window.history.replaceState({}, '', '/templates');
  render(<Templates templates={[template]} demos={[]} />);

  fireEvent.click(screen.getByRole('button', { name: 'Coba Preview' }));

  const dialog = screen.getByRole('dialog', { name: 'Klasik Emas' });
  expect(dialog).toBeDefined();
  expect(screen.getByRole('link', { name: 'Gunakan template ini' }).getAttribute('href'))
    .toBe('/undangan-dashboard?template=classic-wedding');

  fireEvent.keyDown(document, { key: 'Escape' });
  expect(screen.queryByRole('dialog', { name: 'Klasik Emas' })).toBeNull();
});

test('creates an animated Modern Motion wedding preview', () => {
  const modernMotionTemplate = {
    name: 'Modern Motion',
    category: 'Pernikahan',
    description: 'Gaya editorial modern dengan gradasi aurora dan animasi lembut.',
    palette: 'modern',
    colors: ['#145b63', '#f2f7f5'],
    active: true,
  };
  const invitation = createPreviewInvitation(modernMotionTemplate);
  const { container } = render(<PublicInvitation invitation={invitation} previewMode />);

  expect(invitation.content.template_id).toBe('modern-motion');
  expect(container.querySelector('.public-invitation-page')).toHaveClass('public-template-modern-motion');
  expect(container.querySelector('.wedding-cover-shimmer')).not.toBeNull();
});

test('keeps non-wedding template previews free of wedding photos and schedules', () => {
  const aqiqahTemplate = {
    name: 'Modern Emerald',
    category: 'Aqiqah',
    description: 'Tema hijau yang modern',
    palette: 'emerald',
    colors: ['#285b45', '#f4f8f3'],
    active: true,
  };
  const invitation = createPreviewInvitation(aqiqahTemplate);
  const { container } = render(<PublicInvitation invitation={invitation} previewMode />);

  expect(container.querySelector('.public-invitation-page')).toHaveClass('public-template-emerald-royal');
  expect(invitation.content.gallery).toEqual([]);
  expect(container.querySelector('.public-invitation-page').style.getPropertyValue('--inv-cover-photo')).toBe('none');
  expect(container.querySelector('.wedding-audio')).toBeNull();
  expect(screen.getByText('Doa dan prosesi aqiqah')).toBeDefined();
  expect(screen.getByText('Hari')).toBeDefined();
  expect(screen.getByText('Detik')).toBeDefined();
  expect(screen.queryByText('Akad Nikah')).toBeNull();
  expect(container.querySelector('.wedding-gallery')).toBeNull();
});
