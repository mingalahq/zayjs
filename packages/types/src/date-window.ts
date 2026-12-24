import { z } from "zod";

/** Adds an `endsAt` issue when both dates are present and the window ends before it starts. */
export function validateDateWindow(
  data: { startsAt?: string | null; endsAt?: string | null },
  ctx: z.RefinementCtx,
): void {
  if (
    data.startsAt &&
    data.endsAt &&
    new Date(data.endsAt).getTime() < new Date(data.startsAt).getTime()
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["endsAt"],
      message: "End date must be on or after start date",
    });
  }
}

/** Validates a merged window when a partial update changes only one of its dates. */
export const dateWindowSchema = z
  .object({
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
  })
  .superRefine(validateDateWindow);
