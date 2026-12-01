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

test('creates a Forest Blossom preview with falling petals and a forest palette', () => {
  const forestBlossomTemplate = {
    name: 'Forest Blossom',
    category: 'Pernikahan',
    description: 'Nuansa hutan sage dan bunga berguguran.',
    palette: 'forest',
    colors: ['#707b61', '#f3f1e8'],
    active: true,
  };
  const invitation = createPreviewInvitation(forestBlossomTemplate);
  const { container } = render(<PublicInvitation invitation={invitation} previewMode />);
  const page = container.querySelector('.public-invitation-page');

  expect(invitation.content.template_id).toBe('forest-blossom');
  expect(page).toHaveClass('public-template-forest-blossom');
  expect(container.querySelectorAll('.wedding-falling-petals span')).toHaveLength(12);
  expect(page.style.getPropertyValue('--inv-cover-photo')).toContain('images.unsplash.com');
});

test('creates a Botanical Line Art preview with a clean background and four animated corners', () => {
  const botanicalTemplate = {
    name: 'Botanical Line Art',
    category: 'Pernikahan',
    description: 'Undangan putih minimalis dengan ilustrasi botani.',
    palette: 'line-art',
    colors: ['#c97f64', '#fffdfa'],
    active: true,
  };
  const invitation = createPreviewInvitation(botanicalTemplate);
  const { container } = render(<PublicInvitation invitation={invitation} previewMode />);
  const page = container.querySelector('.public-invitation-page');

  expect(invitation.content.template_id).toBe('botanical-line-art');
  expect(page).toHaveClass('public-template-botanical-line-art');
  expect(container.querySelectorAll('.wedding-line-art-corner')).toHaveLength(4);
  expect(container.querySelector('.wedding-template-portrait')).not.toBeNull();
  expect(page.style.getPropertyValue('--inv-cover-photo')).toBe('none');
});

test('creates an animated Bali Heritage preview with its gate, drifting clouds, and couple portrait', () => {
  const baliTemplate = {
    name: 'Bali Heritage Motion',
    category: 'Pernikahan',
    description: 'Gapura Bali dan awan bergerak lembut.',
    palette: 'bali',
    colors: ['#514783', '#d9def8'],
    active: true,
  };
  const invitation = createPreviewInvitation(baliTemplate);
  const { container } = render(<PublicInvitation invitation={invitation} previewMode />);
  const page = container.querySelector('.public-invitation-page');

  expect(invitation.content.template_id).toBe('bali-heritage-motion');
  expect(page).toHaveClass('public-template-bali-heritage-motion');
  expect(container.querySelector('.bali-heritage-gate')).not.toBeNull();
  expect(container.querySelectorAll('.bali-heritage-cloud')).toHaveLength(4);
  expect(container.querySelector('.wedding-template-portrait')).not.toBeNull();
  expect(page.style.getPropertyValue('--inv-cover-photo')).toBe('none');
});

test('creates an animated Midnight Mandala preview with gold ornaments and no cover photo', () => {
  const mandalaTemplate = {
    name: 'Midnight Mandala Motion',
    category: 'Pernikahan',
    description: 'Charcoal elegan dengan mandala emas.',
    palette: 'mandala',
    colors: ['#c59a52', '#1c1c1c'],
    active: true,
  };
  const invitation = createPreviewInvitation(mandalaTemplate);
  const { container } = render(<PublicInvitation invitation={invitation} previewMode />);
  const page = container.querySelector('.public-invitation-page');

  expect(invitation.content.template_id).toBe('midnight-mandala-motion');
  expect(page).toHaveClass('public-template-midnight-mandala-motion');
  expect(container.querySelector('.midnight-mandala-top')).not.toBeNull();
  expect(container.querySelector('.midnight-mandala-bottom')).not.toBeNull();
  expect(container.querySelectorAll('.midnight-mandala-dust span')).toHaveLength(8);
  expect(page.style.getPropertyValue('--inv-cover-photo')).toBe('none');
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
