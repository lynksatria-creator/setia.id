import { z } from 'zod';

export const otpRequestSchema = z.object({ email: z.email() });
export const otpVerifySchema = z.object({ email: z.email(), code: z.string().min(4).max(8) });
export const settingsSchema = z.object({
  voice: z.string().min(1),
  volume: z.number().min(0).max(100),
  speechRate: z.number().min(0.5).max(2),
  incomingPaused: z.boolean(),
  overlay: z.object({
    position: z.enum(['top', 'bottom']),
    mutedVisualAlerts: z.boolean(),
    wallpaperUrl: z.union([z.url(), z.literal('')]).optional().default(''),
    publicMessage: z.string().max(500).optional().default('')
  }),
  integration: z.object({
    enabled: z.boolean(),
    provider: z.string().trim().max(100).default('Tako.id'),
    webhookUrl: z.string().optional().default(''),
    apiUrl: z.string().max(5000).optional().default(''),
    apiKey: z.string().max(500).optional().default('')
  }).optional()
});
export const queueActionSchema = z.object({
  action: z.enum(['pause', 'resume', 'repeat', 'skip', 'mark_read'])
});
export const planSelectionSchema = z.object({
  planId: z.enum(['free_trial', 'monthly', 'five_months', 'annual'])
});
export const checkoutSchema = z.object({
  subscriptionId: z.string().min(1)
});
export const giftEventSchema = z.object({
  gifterName: z.string().trim().min(1).max(120),
  message: z.string().max(500).default(''),
  amount: z.number().int().positive(),
  formattedAmount: z.string().max(40).optional(),
  gifterPicture: z.string().url().optional(),
  timestamp: z.string().datetime().optional()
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
export type CreatorSettingsInput = z.infer<typeof settingsSchema>;
export type QueueAction = z.infer<typeof queueActionSchema>;
export type PlanSelection = z.infer<typeof planSelectionSchema>;
export type CheckoutRequest = z.infer<typeof checkoutSchema>;
export type GiftEventInput = z.infer<typeof giftEventSchema>;
export type AdminExtensionInput = z.infer<typeof adminExtensionSchema>;
export type MidtransNotification = z.infer<typeof midtransNotificationSchema>;
