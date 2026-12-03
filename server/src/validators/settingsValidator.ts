import { z } from 'zod';

const hhmmRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const optionalClearableText = (maxLength: number) =>
  z
    .string()
    .trim()
    .max(maxLength, `Cannot exceed ${maxLength} characters`)
    .optional();

const optionalClearableEmail = z
  .string()
  .trim()
  .max(120, 'Email cannot exceed 120 characters')
  .toLowerCase()
  .refine(
    (val) => val === '' || z.string().email().safeParse(val).success,
    'Enter a valid email address'
  )
  .optional();

export const updateDairySettingsBodySchema = z
  .object({
    dairyName: z
      .string()
      .trim()
      .min(2, 'Dairy name must be at least 2 characters')
      .max(120, 'Dairy name cannot exceed 120 characters')
      .optional(),
    registrationNumber: optionalClearableText(60),
    phone: optionalClearableText(25),
    email: optionalClearableEmail,
    address: optionalClearableText(300),
    timezone: z
      .string()
      .trim()
      .min(2, 'Timezone is required')
      .max(60, 'Timezone cannot exceed 60 characters')
      .refine(isValidTimeZone, 'Invalid IANA timezone (e.g. Asia/Kolkata)')
      .optional(),
    morningSessionLabel: z
      .string()
      .trim()
      .min(2, 'Morning session label must be at least 2 characters')
      .max(40, 'Morning session label cannot exceed 40 characters')
      .optional(),
    morningCutoffTime: z
      .string()
      .trim()
      .regex(hhmmRegex, 'Morning cutoff time must be in 24-hour HH:MM format')
      .optional(),
    eveningSessionLabel: z
      .string()
      .trim()
      .min(2, 'Evening session label must be at least 2 characters')
      .max(40, 'Evening session label cannot exceed 40 characters')
      .optional(),
    eveningCutoffTime: z
      .string()
      .trim()
      .regex(hhmmRegex, 'Evening cutoff time must be in 24-hour HH:MM format')
      .optional(),
  })
  .superRefine((data, ctx) => {
    const hasUpdatableField =
      data.dairyName !== undefined ||
      data.registrationNumber !== undefined ||
      data.phone !== undefined ||
      data.email !== undefined ||
      data.address !== undefined ||
      data.timezone !== undefined ||
      data.morningSessionLabel !== undefined ||
      data.morningCutoffTime !== undefined ||
      data.eveningSessionLabel !== undefined ||
      data.eveningCutoffTime !== undefined;

    if (!hasUpdatableField) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide at least one dairy profile or session cutoff field to update',
      });
    }

    if (
      data.morningCutoffTime !== undefined &&
      data.eveningCutoffTime !== undefined &&
      data.morningCutoffTime >= data.eveningCutoffTime
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['morningCutoffTime'],
        message: 'Morning cutoff time must be earlier than evening cutoff time',
      });
    }
  });

export type UpdateDairySettingsBody = z.infer<typeof updateDairySettingsBodySchema>;
