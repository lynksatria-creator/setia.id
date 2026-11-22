import { useEffect, useState } from 'react';
import { createWhatsAppUrl } from '../lib/whatsapp';
import { invitationsApi } from '../lib/api';
import './DraftTestShare.css';

const createEmptyRecipients = () => Array.from({ length: 3 }, () => ({ name: '', phone: '' }));

const normalizeIndonesianPhone = (value) => {
  let digits = String(value || '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  return /^628\d{7,11}$/.test(digits) ? digits : '';
};

const formatExpiration = (value) => new Date(value).toLocaleString('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

export default function DraftTestShare({ invitation, token }) {
  const [recipients, setRecipients] = useState(createEmptyRecipients);
  const [testers, setTesters] = useState([]);
  const [isCreating, setIsCreating] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    setTesters([]);
    setStatusMessage('');
  }, [invitation.updated_at]);

  const updateRecipient = (index, field, value) => {
    setRecipients((current) => current.map((recipient, recipientIndex) => (
      recipientIndex === index ? { ...recipient, [field]: value } : recipient
    )));
  };

  const createTestLinks = async (event) => {
    event.preventDefault();
    setError('');
    setStatusMessage('');

    const enteredRecipients = recipients.filter((recipient) => recipient.name.trim() || recipient.phone.trim());
    if (!enteredRecipients.length) {
      setError('Isi data satu hingga tiga tester terlebih dahulu.');
      return;
    }

    const validatedRecipients = enteredRecipients.map((recipient) => ({
      name: recipient.name.trim(),
      phone: normalizeIndonesianPhone(recipient.phone),
    }));
    if (validatedRecipients.some((recipient) => recipient.name.length < 2 || !recipient.phone)) {
      setError('Setiap tester perlu nama minimal 2 karakter dan nomor WhatsApp Indonesia yang valid.');
      return;
    }

    setIsCreating(true);
    try {
      const result = await invitationsApi.createDraftTestShares(
        token,
        invitation.id,
        validatedRecipients.map(({ name }) => ({ name })),
      );
      if (!Array.isArray(result?.testers) || result.testers.length !== validatedRecipients.length) {
        throw new Error('API tidak mengembalikan link untuk setiap tester.');
      }
      setTesters(result.testers.map((tester, index) => ({
        ...tester,
        phone: validatedRecipients[index].phone,
        url: `${window.location.origin}/undangan-test-preview/${encodeURIComponent(tester.token)}`,
      })));
      setStatusMessage('Link tester siap. Buka WhatsApp satu per satu untuk mengirimnya secara manual.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsCreating(false);
    }
  };

  const copyTestLink = async (url) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Fitur salin tidak tersedia di browser ini.');
      await navigator.clipboard.writeText(url);
      setStatusMessage('Link tester berhasil disalin.');
    } catch (copyError) {
      setError(copyError.message);
    }
  };

  return (
    <section className="draft-test-share" aria-labelledby={`draft-test-title-${invitation.id}`}>
      <div>
        <span className="eyebrow">Pratinjau privat</span>
        <h4 id={`draft-test-title-${invitation.id}`}>Kirim draft ke maksimal 3 tester</h4>
        <p>Link hanya untuk melihat draft, berlaku 24 jam, dan tidak berlaku saat draft diedit, dipublikasikan, atau batch tester baru dibuat.</p>
      </div>
      <form onSubmit={createTestLinks}>
        <div className="draft-test-recipient-grid">
          {recipients.map((recipient, index) => (
            <fieldset key={index}>
              <legend>Tester {index + 1}</legend>
              <label>
                Nama
                <input
                  type="text"
                  aria-label={`Nama tester ${index + 1}`}
                  value={recipient.name}
                  onChange={(event) => updateRecipient(index, 'name', event.target.value)}
                  placeholder="Nama tester"
                  maxLength={120}
                />
              </label>
              <label>
                Nomor WhatsApp
                <input
                  type="tel"
                  inputMode="tel"
                  aria-label={`Nomor WhatsApp tester ${index + 1}`}
                  value={recipient.phone}
                  onChange={(event) => updateRecipient(index, 'phone', event.target.value)}
                  placeholder="08xxxxxxxxxx"
                />
              </label>
            </fieldset>
          ))}
        </div>
        <button className="primary-btn" type="submit" disabled={isCreating}>
          {isCreating ? 'Membuat link…' : 'Buat link tester'}
        </button>
      </form>
      {error ? <p className="draft-test-error" role="alert">{error}</p> : null}
      {statusMessage ? <p className="form-hint" role="status">{statusMessage}</p> : null}
      {testers.length ? (
        <ol className="draft-test-links">
          {testers.map((tester, index) => {
            const message = [
              `Halo ${tester.recipient_name}, boleh bantu cek pratinjau draft undangan ini?`,
              'Tautan ini hanya untuk melihat desain, bukan undangan yang sudah dipublikasikan.',
              tester.url,
              `Link berlaku sampai ${formatExpiration(tester.expires_at)}.`,
            ].join('\n\n');
            const whatsAppUrl = createWhatsAppUrl(
              tester.phone,
              message,
              'Nuansa Invite',
              'Dashboard Undangan > Tes draft',
            );
            return (
              <li key={`${tester.token}-${index}`}>
                <strong>{tester.recipient_name}</strong>
                <a className="draft-test-link-url" href={tester.url} target="_blank" rel="noreferrer">{tester.url}</a>
                <span>Berlaku sampai {formatExpiration(tester.expires_at)}</span>
                <div className="draft-test-link-actions">
                  <button type="button" className="secondary-btn" onClick={() => copyTestLink(tester.url)}>Salin link</button>
                  <a className="primary-btn" href={whatsAppUrl} target="_blank" rel="noopener noreferrer">Buka WhatsApp untuk {tester.recipient_name}</a>
                </div>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}
