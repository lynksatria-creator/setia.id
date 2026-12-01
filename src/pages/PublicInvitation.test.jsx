import { render } from '@testing-library/react';
import { expect, test } from 'vitest';
import PublicInvitation from './PublicInvitation';

test('applies invitation colors without replacing the selected template or cover model', () => {
  const invitation = {
    title: 'Alya & Bima',
    slug: 'alya-bima',
    content: {
      event_type: 'Pernikahan',
      template_id: 'luxury-gold',
      custom_colors_enabled: true,
      custom_primary: '#1D4ED8',
      custom_accent: '#38BDF8',
      custom_background: '#EFF6FF',
      cover_model: 'envelope',
    },
  };

  const { container, rerender } = render(<PublicInvitation slug={invitation.slug} invitation={invitation} />);
  const page = container.querySelector('.public-invitation-page');

  expect(page).toHaveClass('public-template-luxury-gold');
  expect(page).toHaveClass('wedding-cover-model-envelope');
  expect(page.style.getPropertyValue('--inv-primary')).toBe('#1D4ED8');
  expect(page.style.getPropertyValue('--inv-primary-accent')).toBe('#38BDF8');
  expect(page.style.getPropertyValue('--inv-bg')).toBe('#EFF6FF');

  rerender(<PublicInvitation
    slug={invitation.slug}
    invitation={{ ...invitation, content: { ...invitation.content, custom_colors_enabled: false } }}
  />);
  expect(page).toHaveClass('public-template-luxury-gold');
  expect(page.style.getPropertyValue('--inv-primary')).not.toBe('#1D4ED8');
});

test('preserves a distinct cover palette for each invitation theme', () => {
  const royalInvitation = {
    title: 'Alya & Bima',
    slug: 'alya-bima',
    content: { event_type: 'Pernikahan', couple_names: 'Alya & Bima', template_id: 'royal-black-gold' },
  };
  const emeraldInvitation = {
    title: 'Alya & Bima',
    slug: 'alya-bima',
    content: { event_type: 'Pernikahan', couple_names: 'Alya & Bima', template_id: 'emerald-royal' },
  };

  const { container: royalContainer } = render(<PublicInvitation invitation={royalInvitation} />);
  const { container: emeraldContainer } = render(<PublicInvitation invitation={emeraldInvitation} />);
  const royalCover = royalContainer.querySelector('.public-invitation-page').style.getPropertyValue('--public-cover');
  const emeraldCover = emeraldContainer.querySelector('.public-invitation-page').style.getPropertyValue('--public-cover');

  expect(royalCover).toContain('#050505');
  expect(emeraldCover).toContain('#092f28');
  expect(royalContainer.querySelector('.public-invitation-page').style.getPropertyValue('--inv-cover-primary')).toBe('#f5dfaa');
  expect(emeraldContainer.querySelector('.public-invitation-page').style.getPropertyValue('--inv-cover-primary')).toBe('#14543f');
  expect(royalCover).not.toBe(emeraldCover);
});

test('marks read-only draft previews and displays a preview notice', () => {
  const invitation = {
    title: 'Alya & Bima',
    slug: 'alya-bima',
    content: { event_type: 'Pernikahan', template_id: 'luxury-gold' },
  };

  const { container } = render(
    <PublicInvitation slug={invitation.slug} invitation={invitation} isReadOnlyPreview />,
  );
  const page = container.querySelector('.public-invitation-page');

  expect(page).toHaveClass('is-read-only-preview');
  expect(container.querySelector('.draft-test-preview-banner')).toBeInTheDocument();
});

test('uses the selected event category instead of wedding copy for non-couple invitations', () => {
  const invitation = {
    title: 'Aqiqah Naira',
    slug: 'aqiqah-naira',
    content: {
      event_type: 'Aqiqah',
      honoree_name: 'Naira',
      template_id: 'islamic-gold',
      cover_model: 'envelope',
    },
  };

  const { container } = render(<PublicInvitation slug={invitation.slug} invitation={invitation} />);

  expect(container.querySelector('.wedding-event-label')).toHaveTextContent('Aqiqah');
  expect(container.querySelector('.wedding-cover h1')).toHaveTextContent('Naira');
  expect(container.querySelector('.wedding-cover').textContent).not.toContain('Our Nikah');
});

test('does not present a generic invitation link QR as an attendance ticket', () => {
  const invitation = {
    title: 'Aqiqah Naira',
    slug: 'aqiqah-naira',
    content: { event_type: 'Aqiqah', honoree_name: 'Naira' },
  };

  const { container } = render(<PublicInvitation slug={invitation.slug} invitation={invitation} />);

  expect(container.querySelector('.wedding-public-link-qr')).toBeNull();
});

test('locks full-page invitation scrolling until the guest opens the cover', () => {
  const invitation = {
    title: 'Alya & Bima',
    slug: 'alya-bima',
    content: { event_type: 'Pernikahan', template_id: 'luxury-gold' },
  };

  const { container } = render(<PublicInvitation
    slug={invitation.slug}
    invitation={invitation}
    isStandalonePage
  />);

  expect(container.querySelector('.public-invitation-page')).toHaveClass('is-cover-locked');
});
