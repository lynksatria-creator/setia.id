import { z } from 'zod';

export const otpRequestSchema = z.object({ email: z.email() });
export const otpVerifySchema = z.object({ email: z.email(), code: z.string().min(4).max(8) });
export const registrationSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.email(),
  password: z.string().min(8).max(128)
});
export const passwordLoginSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(128)
});
export const studioOverlaySceneSchema = z.object({
  enabled: z.boolean().default(false),
  sources: z.array(z.discriminatedUnion('type', [
    z.object({
      id: z.uuid(),
      type: z.literal('video'),
      videoId: z.uuid(),
      enabled: z.boolean()
    }),
    z.object({
      id: z.uuid(),
      type: z.enum(['tako-alert', 'running-text']),
      enabled: z.boolean()
    })
  ])).max(20).default([]),
  animation: z.enum(['none', 'fade', 'float', 'pulse']).default('none'),
  audioEnabled: z.boolean().default(false),
  videoVolume: z.number().int().min(0).max(100).default(70),
  filters: z.object({
    brightness: z.number().int().min(50).max(150).default(100),
    contrast: z.number().int().min(50).max(150).default(100),
    saturation: z.number().int().min(0).max(200).default(100)
  }).default({ brightness: 100, contrast: 100, saturation: 100 })
});
export const settingsSchema = z.object({
  voice: z.string().min(1),
  volume: z.number().min(0).max(100),
  speechRate: z.number().min(0.5).max(2),
  incomingPaused: z.boolean(),
  overlay: z.object({
    position: z.enum(['top', 'bottom']),
    mutedVisualAlerts: z.boolean(),
    wallpaperUrl: z.union([z.url(), z.literal('')]).optional().default(''),
    publicMessage: z.string().max(500).optional().default(''),
    appearance: z.object({
      width: z.number().int().min(320).max(960).default(560),
      textSize: z.number().int().min(14).max(32).default(20),
      style: z.enum(['elegant', 'glass', 'rose', 'light', 'aurora']).default('elegant'),
      photoUrl: z.string().max(1_400_000).optional().default('').refine((value) => {
        if (!value) return true;
        if (/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return true;
        try {
          return new URL(value).protocol === 'https:';
        } catch {
          return false;
        }
      }, 'Enter an HTTPS image URL or upload a supported image.')
    }).optional().default({ width: 560, textSize: 20, style: 'elegant', photoUrl: '' })
  }),
  integration: z.object({
    enabled: z.boolean(),
    provider: z.string().trim().max(100).default('Tako.id'),
    webhookUrl: z.string().optional().default(''),
    apiUrl: z.string().max(5000).optional().default(''),
    overlayUrl: z.string().max(2000).optional().default('').refine((value) => {
      if (!value) return true;
      try {
        const url = new URL(value);
        return url.protocol === 'https:'
          && ['tako.id', 'www.tako.id'].includes(url.hostname)
          && /^\/(?:c\/[^/]+\/)?overlay\/alert\/?$/.test(url.pathname);
      } catch {
        return false;
      }
    }, 'Enter a valid HTTPS Tako alert overlay URL.'),
    webhookToken: z.string().max(500).optional().default(''),
    webhookTokenConfigured: z.boolean().optional().default(false),
    clearWebhookToken: z.boolean().optional().default(false),
    overlayTokenConfigured: z.boolean().optional().default(false),
    takoEventForwardingEnabled: z.boolean().default(true)
  }).optional(),
  alertMusic: z.object({
    notificationSound: z.enum(['classic', 'double', 'sparkle', 'soft', 'crink-bell', 'off']).optional().default('classic'),
    tracks: z.array(z.object({
      id: z.uuid(),
      name: z.string().trim().min(1).max(120),
      source: z.enum(['upload', 'youtube']),
      url: z.union([z.url(), z.literal('')]).optional(),
      contentType: z.string().max(100).optional()
    })).max(30).default([]),
    rules: z.array(z.object({
      giftName: z.string().trim().min(1).max(120),
      trackId: z.uuid()
    })).max(30).default([])
  }).optional().default({ notificationSound: 'classic', tracks: [], rules: [] }),
  studioScene: studioOverlaySceneSchema.optional().default({
    enabled: false,
    sources: [],
    animation: 'none',
    audioEnabled: false,
    videoVolume: 70,
    filters: { brightness: 100, contrast: 100, saturation: 100 }
  })
});
export const audioUploadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  contentType: z.enum(['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/wav', 'audio/ogg', 'audio/webm']),
  contentBase64: z.string().min(1).max(11_200_000)
});
export const studioVideoUploadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  contentType: z.enum(['video/mp4', 'video/webm']),
  contentBase64: z.string().min(4).max(35_000_000).refine(
    (value) => value.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(value),
    'Video content must be valid base64.'
  )
});
export const queueActionSchema = z.object({
  action: z.enum(['pause', 'resume', 'repeat', 'skip', 'mark_read'])
});
export const giftOverlayVisibilitySchema = z.object({
  visible: z.boolean()
});
export const planSelectionSchema = z.object({
  planId: z.enum(['free_trial', 'monthly', 'five_months', 'annual'])
});
export const checkoutSchema = z.object({
  subscriptionId: z.string().min(1)
});
export const giftEventSchema = z.object({
  gifterName: z.string().trim().min(1).max(120),
  giftName: z.string().trim().max(120).optional(),
  gift: z.string().trim().max(120).optional(),
  message: z.string().max(500).default(''),
  amount: z.number().int().positive(),
  formattedAmount: z.string().max(40).optional(),
  gifterPicture: z.string().url().optional(),
  timestamp: z.string().datetime().optional()
});
export const takoOverlayEventSchema = z.object({
  token: z.string().min(40).max(100),
  event: giftEventSchema.extend({ amount: z.number().int().min(0) })
});
export const takoPaymentCallbackSchema = z.object({
  event: z.literal('payment.success'),
  data: z.object({
    id: z.uuid(),
    status: z.literal('success'),
    amount: z.number().int().positive(),
    paymentMethod: z.string().trim().min(1).max(40).optional(),
    createdAt: z.string().datetime().optional(),
    relatedGiftId: z.uuid().nullable()
  })
});
export const adminExtensionSchema = z.object({
  term: z.enum(['1_month', '5_months', '1_year']),
  reason: z.string().trim().min(3).max(500)
});
export const midtransNotificationSchema = z.object({
  order_id: z.string().min(1),
  status_code: z.string().min(1),
  gross_amount: z.string().min(1),
  signature_key: z.string().min(1),
  transaction_status: z.string().min(1),
  transaction_id: z.string().optional(),
  fraud_status: z.string().optional()
});

export type OtpRequest = z.infer<typeof otpRequestSchema>;
export type OtpVerify = z.infer<typeof otpVerifySchema>;
export type Registration = z.infer<typeof registrationSchema>;
export type PasswordLogin = z.infer<typeof passwordLoginSchema>;
export type CreatorSettingsInput = z.infer<typeof settingsSchema>;
export type AudioUploadInput = z.infer<typeof audioUploadSchema>;
export type StudioVideoUploadInput = z.infer<typeof studioVideoUploadSchema>;
export type QueueAction = z.infer<typeof queueActionSchema>;
export type GiftOverlayVisibility = z.infer<typeof giftOverlayVisibilitySchema>;
export type PlanSelection = z.infer<typeof planSelectionSchema>;
export type CheckoutRequest = z.infer<typeof checkoutSchema>;
export type GiftEventInput = z.infer<typeof giftEventSchema>;
export type AdminExtensionInput = z.infer<typeof adminExtensionSchema>;
export type MidtransNotification = z.infer<typeof midtransNotificationSchema>;
