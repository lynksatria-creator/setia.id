const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '');

export function resolveApiAssetUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const apiBase = new URL(API_BASE_URL, window.location.origin);
  return new URL(path.replace(/^\//, ''), `${apiBase.href.replace(/\/$/, '')}/`).toString();
}

export async function apiRequest(path, { token, ...options } = {}) {
  const headers = new Headers(options.headers || {});
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
    });
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Tidak dapat terhubung ke API Nuansa Invite. Pastikan backend berjalan di port 8000 dan MongoDB tersedia.');
    }
    throw error;
  }

  let payload = null;
  if (response.status !== 204 && response.headers.get('content-type')?.includes('application/json')) {
    try {
      payload = await response.json();
    } catch {
      if (response.ok) throw new Error('API Nuansa Invite mengirim respons JSON yang tidak valid.');
    }
  }

  if (!response.ok) {
    if (typeof payload?.detail === 'string' && payload.detail) throw new Error(payload.detail);
    if (Array.isArray(payload?.detail)) {
      const details = payload.detail.map((issue) => {
        const location = Array.isArray(issue.loc) ? issue.loc.filter((part) => part !== 'body').join('.') : '';
        return `${location ? `${location}: ` : ''}${issue.msg || 'Data tidak valid.'}`;
      }).join('; ');
      if (details) throw new Error(details);
    }
    if (response.status >= 500) {
      throw new Error(`API Nuansa Invite mengalami gangguan (HTTP ${response.status}). Pastikan backend dan MongoDB aktif.`);
    }
    throw new Error(`Permintaan tidak dapat diproses (HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}).`);
  }

  return payload;
}

export const authApi = {
  register: (data) => apiRequest('/auth/register', { method: 'POST', body: JSON.stringify(data) }),
  resendRegistrationCode: (data) => apiRequest('/auth/register/resend', { method: 'POST', body: JSON.stringify(data) }),
  verifyRegistrationCode: (data) => apiRequest('/auth/register/verify', { method: 'POST', body: JSON.stringify(data) }),
  login: (data) => apiRequest('/auth/login', { method: 'POST', body: JSON.stringify(data) }),
  currentUser: (token) => apiRequest('/auth/me', { token }),
};

export const billingApi = {
  getConfig: () => apiRequest('/billing/config'),
};

export const advertisementsApi = {
  listPublic: () => apiRequest('/public/advertisements'),
};

export const testimonialsApi = {
  listPublic: (site) => apiRequest(`/public/testimonials/${encodeURIComponent(site)}`),
  createPublic: (data) => apiRequest('/public/testimonials', { method: 'POST', body: JSON.stringify(data) }),
  uploadPublicMedia: async (mediaType, file) => {
    const result = await apiRequest(
      `/public/testimonial-media?media_type=${encodeURIComponent(mediaType)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      },
    );
    return { ...result, url: resolveApiAssetUrl(result.path) };
  },
  uploadMedia: async (token, site, mediaType, file) => {
    const result = await apiRequest(
      `/admin/testimonial-media/${encodeURIComponent(site)}?media_type=${encodeURIComponent(mediaType)}`,
      {
        token,
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: file,
      },
    );
    return { ...result, url: resolveApiAssetUrl(result.path) };
  },
  listAdmin: (token, site) => apiRequest(`/admin/testimonials${site ? `?site=${encodeURIComponent(site)}` : ''}`, { token }),
  moderate: (token, id, status) => apiRequest(`/admin/testimonials/${encodeURIComponent(id)}`, {
    token,
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }),
  remove: (token, id) => apiRequest(`/admin/testimonials/${encodeURIComponent(id)}`, {
    token,
    method: 'DELETE',
  }),
};

export const nunuyTestimonialsApi = {
  getPublic: () => apiRequest('/public/nunuy-testimonials'),
  update: (token, testimonials) => apiRequest('/admin/nunuy-testimonials', {
    token,
    method: 'PUT',
    body: JSON.stringify({ testimonials }),
  }),
};

export const nunuyConsultationsApi = {
  createPublic: (data) => apiRequest('/public/nunuy-consultations', { method: 'POST', body: JSON.stringify(data) }),
  listAdmin: (token) => apiRequest('/admin/nunuy-consultations', { token }),
  updateStatus: (token, id, status) => apiRequest(`/admin/nunuy-consultations/${encodeURIComponent(id)}`, {
    token,
    method: 'PATCH',
    body: JSON.stringify({ status }),
  }),
};

export const contactTicketsApi = {
  createPublic: (data) => apiRequest('/public/contact-tickets', { method: 'POST', body: JSON.stringify(data) }),
};

export const invitationsApi = {
  list: (token) => apiRequest('/invitations', { token }),
  create: (token, data) => apiRequest('/invitations', { token, method: 'POST', body: JSON.stringify(data) }),
  update: (token, id, data) => apiRequest(`/invitations/${id}`, { token, method: 'PATCH', body: JSON.stringify(data) }),
  delete: (token, id) => apiRequest(`/invitations/${id}`, { token, method: 'DELETE' }),
  createDraftTestShares: (token, id, recipients) => apiRequest(`/invitations/${id}/draft-test-shares`, {
    token,
    method: 'POST',
    body: JSON.stringify({ recipients }),
  }),
  getDraftTestShare: (shareToken) => apiRequest(`/public/invitation-test-shares/${encodeURIComponent(shareToken)}`),
  publish: (token, id) => apiRequest(`/invitations/${id}/publish`, { token, method: 'POST' }),
};

export const dashboardManagementApi = {
  admins: (token) => apiRequest('/dashboard-admins', { token }),
  createAdmin: (token, data) => apiRequest('/dashboard-admins', { token, method: 'POST', body: JSON.stringify(data) }),
  setAdminActive: (token, id, active) => apiRequest(`/dashboard-admins/${id}`, { token, method: 'PATCH', body: JSON.stringify({ active }) }),
  affiliateProgram: (token) => apiRequest('/affiliate-program', { token }),
  selectAffiliateCombination: (token, combinationId) => apiRequest('/affiliate-program', { token, method: 'PUT', body: JSON.stringify({ combination_id: combinationId }) }),
  createAffiliate: (token, data) => apiRequest('/affiliates', { token, method: 'POST', body: JSON.stringify(data) }),
  updateAffiliate: (token, id, data) => apiRequest(`/affiliates/${id}`, { token, method: 'PATCH', body: JSON.stringify(data) }),
};

export const resellerApi = {
  dashboard: (token) => apiRequest('/reseller/dashboard', { token }),
  createOrder: (token, data) => apiRequest('/reseller/orders', { token, method: 'POST', body: JSON.stringify(data) }),
};

export const guestbookApi = {
  listPublic: (slug) => apiRequest(`/public/invitations/${encodeURIComponent(slug)}/guestbook`),
  createPublic: (slug, data) => apiRequest(`/public/invitations/${encodeURIComponent(slug)}/guestbook`, { method: 'POST', body: JSON.stringify(data) }),
  listOwner: (token, invitationId) => apiRequest(`/invitations/${invitationId}/guestbook`, { token }),
  createTickets: (token, invitationId, recipients, bulkUpload = false) => apiRequest(`/invitations/${invitationId}/tickets`, {
    token,
    method: 'POST',
    body: JSON.stringify({ recipients, bulk_upload: bulkUpload }),
  }),
  listTickets: (token, invitationId) => apiRequest(`/invitations/${invitationId}/tickets`, { token }),
  updateTicketDelivery: (token, invitationId, ticketId, status) => apiRequest(
    `/invitations/${invitationId}/tickets/${ticketId}`,
    { token, method: 'PATCH', body: JSON.stringify({ status }) },
  ),
  checkInTicketManually: (token, invitationId, ticketId) => apiRequest(
    `/invitations/${invitationId}/tickets/${ticketId}/check-in`,
    { token, method: 'POST' },
  ),
  whatsappCloudStatus: (token) => apiRequest('/whatsapp/cloud-status', { token }),
  sendBulkWhatsApp: (token, invitationId, ticketId) => apiRequest(
    `/invitations/${invitationId}/tickets/${ticketId}/send-whatsapp`,
    { token, method: 'POST' },
  ),
  checkInTicket: (token, invitationId, ticketToken) => apiRequest(`/invitations/${invitationId}/check-in`, {
    token,
    method: 'POST',
    body: JSON.stringify({ ticket_token: ticketToken }),
  }),
  getTicket: (ticketToken) => apiRequest(`/public/invitation-tickets/${encodeURIComponent(ticketToken)}`),
  moderate: (token, invitationId, entryId, status) => apiRequest(`/invitations/${invitationId}/guestbook/${entryId}`, { token, method: 'PATCH', body: JSON.stringify({ status }) }),
  remove: (token, invitationId, entryId) => apiRequest(`/invitations/${invitationId}/guestbook/${entryId}`, { token, method: 'DELETE' }),
};

export const paymentsApi = {
  create: (token, invitationId, paymentMethodId, planId) => apiRequest(`/invitations/${invitationId}/payments`, {
    token,
    method: 'POST',
    body: JSON.stringify({ payment_method_id: paymentMethodId, ...(planId ? { plan_id: planId } : {}) }),
  }),
  get: (token, id) => apiRequest(`/payments/${id}`, { token }),
  syncMidtrans: (token, orderId) => apiRequest(`/payments/midtrans/sync/${encodeURIComponent(orderId)}`, {
    token,
    method: 'POST',
  }),
  submitTransferReference: (token, id, transferReference) => apiRequest(`/payments/${id}/proof`, {
    token,
    method: 'POST',
    body: JSON.stringify({ transfer_reference: transferReference }),
  }),
};

export const adminApi = {
  login: (data) => apiRequest('/admin/login', { method: 'POST', body: JSON.stringify(data) }),
  requestPasswordReset: (data) => apiRequest('/admin/password-reset/request', { method: 'POST', body: JSON.stringify(data) }),
  confirmPasswordReset: (data) => apiRequest('/admin/password-reset/confirm', { method: 'POST', body: JSON.stringify(data) }),
  billingConfig: (token) => apiRequest('/admin/billing/config', { token }),
  updateBillingConfig: (token, data) => apiRequest('/admin/billing/config', { token, method: 'PUT', body: JSON.stringify(data) }),
  seoConfig: (token, site) => apiRequest(`/admin/seo/${encodeURIComponent(site)}`, { token }),
  updateSeoConfig: (token, site, data) => apiRequest(`/admin/seo/${encodeURIComponent(site)}`, {
    token,
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  demoAccounts: (token) => apiRequest('/admin/demo-accounts', { token }),
  createDemoAccount: (token, data) => apiRequest('/admin/demo-accounts', { token, method: 'POST', body: JSON.stringify(data) }),
  affiliateAccounts: (token) => apiRequest('/admin/affiliate-accounts', { token }),
  updateAffiliateAccount: (token, id, data) => apiRequest(`/admin/affiliate-accounts/${id}`, { token, method: 'PATCH', body: JSON.stringify(data) }),
  resellerOrders: (token) => apiRequest('/admin/reseller/orders', { token }),
  resellerCommissions: (token) => apiRequest('/admin/reseller/commissions', { token }),
  payResellerCommission: (token, id, payoutReference) => apiRequest(`/admin/reseller/commissions/${id}/payout`, {
    token,
    method: 'POST',
    body: JSON.stringify({ payout_reference: payoutReference }),
  }),
  auditLogs: (token) => apiRequest('/admin/audit-logs', { token }),
  invitations: (token) => apiRequest('/admin/invitations', { token }),
  updateInvitation: (token, id, data) => apiRequest(`/admin/invitations/${id}`, { token, method: 'PATCH', body: JSON.stringify(data) }),
  updateActivation: (token, id, data) => apiRequest(`/admin/invitations/${id}/activation`, { token, method: 'PATCH', body: JSON.stringify(data) }),
  payments: (token) => apiRequest('/admin/payments', { token }),
  approvePayment: (token, id) => apiRequest(`/admin/payments/${id}/approve`, { token, method: 'POST' }),
};

export const siteContactApi = {
  get: (site) => apiRequest(`/public/site-contact/${encodeURIComponent(site)}`),
  update: (token, site, contact) => apiRequest(`/admin/site-contact/${encodeURIComponent(site)}`, {
    token,
    method: 'PUT',
    body: JSON.stringify(contact),
  }),
};

export const portalAdsApi = {
  publicConfig: () => apiRequest('/public/portal-ads'),
  adminConfig: (token) => apiRequest('/admin/portal-ads', { token }),
  updateConfig: (token, ads) => apiRequest('/admin/portal-ads', {
    token,
    method: 'PUT',
    body: JSON.stringify(ads),
  }),
};

export const seoApi = {
  publicConfig: (site) => apiRequest(`/public/seo/${encodeURIComponent(site)}`),
};

export const statusApi = {
  get: () => apiRequest('/'),
  create: (clientName) => apiRequest('/status', {
    method: 'POST',
    body: JSON.stringify({ client_name: clientName }),
  }),
  list: () => apiRequest('/status'),
};
