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
