import { useEffect, useState } from 'react';
import { invitationsApi } from '../lib/api';
import PublicInvitation from './PublicInvitation';

export default function DraftTestPreview({ token }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    invitationsApi.getDraftTestShare(token)
      .then((result) => { if (active) setPreview(result); })
      .catch((requestError) => { if (active) setError(requestError.message); });
    return () => { active = false; };
  }, [token]);

  if (error) {
    return (
      <main className="public-invitation-state">
        <p className="eyebrow">Pratinjau tidak tersedia</p>
        <h1>{error}</h1>
        <a href="/undangan">Kunjungi Nuansa Invite</a>
      </main>
    );
  }
  if (!preview) return <main className="public-invitation-state"><p>Memuat pratinjau undangan…</p></main>;

  return (
    <PublicInvitation
      slug={preview.slug}
      invitation={preview}
      previewRecipientName={preview.preview_recipient_name}
      isReadOnlyPreview
      previewExpiresAt={preview.expires_at}
    />
  );
}
