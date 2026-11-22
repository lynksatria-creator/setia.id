import { useState } from 'react';
import { contactTicketsApi } from '../lib/api';

const emptyForm = {
  name: '',
  email: '',
  subject: '',
  message: '',
};

export default function ContactTickets() {
  const [form, setForm] = useState(emptyForm);
  const [ticketId, setTicketId] = useState('');
  const [error, setError] = useState('');
  const [isSending, setIsSending] = useState(false);

  const updateField = (event) => {
    setForm((current) => ({ ...current, [event.target.name]: event.target.value }));
    setError('');
    setTicketId('');
  };

  const submitTicket = async (event) => {
    event.preventDefault();
    setIsSending(true);
    setError('');
    setTicketId('');
    try {
      const result = await contactTicketsApi.createPublic(form);
      setTicketId(result.ticket_id);
      setForm(emptyForm);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <section className="section-wrap invitation-contact-ticket-section" aria-labelledby="contact-ticket-title">
      <div className="container invitation-contact-ticket-layout">
        <aside className="invitation-contact-ticket-info">
          <p className="eyebrow">Dukungan Nuansa Invite</p>
          <h2 id="contact-ticket-title">Kami siap membantu.</h2>
          <p>Ceritakan kendala atau pertanyaan Anda. Tim kami akan membalas langsung melalui email.</p>
          <a href="mailto:nuansainvite.site@gmail.com">nuansainvite.site@gmail.com</a>
          <div className="invitation-contact-ticket-note">
            <span aria-hidden="true">✦</span>
            <p>Gunakan alamat email yang aktif agar balasan dan nomor tiket sampai kepada Anda.</p>
          </div>
        </aside>

        <form className="invitation-contact-ticket-form" onSubmit={submitTicket}>
          <div className="invitation-contact-ticket-fields">
            <label>
              Nama
              <input
                autoComplete="name"
                maxLength={100}
                name="name"
                onChange={updateField}
                required
                value={form.name}
              />
            </label>
            <label>
              Email
              <input
                autoComplete="email"
                maxLength={254}
                name="email"
                onChange={updateField}
                required
                type="email"
                value={form.email}
              />
            </label>
            <label className="invitation-contact-ticket-full">
              Subjek
              <input
                maxLength={160}
                minLength={4}
                name="subject"
                onChange={updateField}
                required
                value={form.subject}
              />
            </label>
            <label className="invitation-contact-ticket-full">
              Pesan
              <textarea
                maxLength={4000}
                minLength={10}
                name="message"
                onChange={updateField}
                required
                rows={6}
                value={form.message}
              />
            </label>
          </div>
          {error ? <p className="invitation-contact-ticket-error" role="alert">{error}</p> : null}
          {ticketId ? (
            <p className="invitation-contact-ticket-success" role="status">
              Tiket <strong>{ticketId}</strong> terkirim. Salinan konfirmasi telah dikirim ke email Anda.
            </p>
          ) : null}
          <button className="primary-btn" disabled={isSending} type="submit">
            {isSending ? 'Mengirim tiket…' : 'Kirim tiket'} <span aria-hidden="true">↗</span>
          </button>
          <p className="invitation-contact-ticket-privacy">Jangan sertakan kata sandi atau informasi pembayaran di dalam pesan.</p>
        </form>
      </div>
    </section>
  );
}
