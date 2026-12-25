import * as z from 'zod';

/**
 * Verified canonical dataset constants from docs/dataset-audit.md (twiggy_genie_v1).
 */
export const SUPPORTED_CITIES = [
  'Bengaluru',
  'Chennai',
  'Delhi',
  'Hyderabad',
  'Mumbai',
  'Pune',
] as const;
export type SupportedCity = (typeof SUPPORTED_CITIES)[number];

export const TRACKED_ALLERGENS = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
] as const;

export type TrackedAllergen = (typeof TRACKED_ALLERGENS)[number];

export const ALLERGEN_ALIASES: Record<string, TrackedAllergen> = {
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  paneer: 'dairy',
  butter: 'dairy',
  ghee: 'dairy',
  egg: 'egg',
  eggs: 'egg',
  gluten: 'gluten',
  wheat: 'gluten',
  maida: 'gluten',
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  tree_nuts: 'tree_nut',
  treenut: 'tree_nut',
  treenuts: 'tree_nut',
  cashew: 'tree_nut',
  almond: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
};

export const VEG_TYPES = ['veg', 'egg', 'nonveg'] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const DIET_PROFILES = ['veg', 'jain', 'eggetarian', 'nonveg'] as const;
export type DietProfile = (typeof DIET_PROFILES)[number];

export const ORDER_STATUSES = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const DatasetRestaurantSchema = z.object({
  id: z.string().regex(/^R\d{3,}$/),
  name: z.string().min(1),
  city: z.string().min(1),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().finite(),
  lng: z.number().finite(),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(3),
});
export type DatasetRestaurant = z.infer<typeof DatasetRestaurantSchema>;

export const DatasetDishSchema = z.object({
  id: z.string().regex(/^D\d{4,}$/),
  restaurant_id: z.string().regex(/^R\d{3,}$/),
  name: z.string().min(1),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5),
  allergens: z.array(z.enum(TRACKED_ALLERGENS)),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});
export type DatasetDish = z.infer<typeof DatasetDishSchema>;

export function normalizeAllergenKey(input: string): string {
  const cleaned = input.trim().toLowerCase();
  return ALLERGEN_ALIASES[cleaned] ?? cleaned;
}

const CITY_LOOKUP = new Map<string, SupportedCity>(
  SUPPORTED_CITIES.map((city) => [city.toLowerCase(), city])
);

const TRACKED_ALLERGEN_SET = new Set<string>(TRACKED_ALLERGENS);

/**
 * Contract for mandatory POST /api/eval/token endpoint.
 * Normalizes known singular/plural allergen aliases (e.g. "peanuts" -> "peanut")
 * and REJECTS unsupported allergens or unsupported cities.
 */
export const EvalTokenRequestSchema = z.object({
  diet: z.enum(DIET_PROFILES),
  allergens: z
    .array(z.string().min(1))
    .default([])
    .transform((items, ctx) => {
      const normalized = new Set<TrackedAllergen>();
      for (const raw of items) {
        const key = normalizeAllergenKey(raw);
        if (!TRACKED_ALLERGEN_SET.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: `Unsupported allergen "${raw}". Allowed tracked keys (or aliases): ${TRACKED_ALLERGENS.join(', ')}.`,
          });
          return z.NEVER;
        }
        normalized.add(key as TrackedAllergen);
      }
      return Array.from(normalized);
    }),
  city: z
    .string()
    .trim()
    .min(1)
    .transform((val, ctx) => {
      const match = CITY_LOOKUP.get(val.toLowerCase());
      if (!match) {
        ctx.addIssue({
          code: 'custom',
          message: `Unsupported city "${val}". Supported cities: ${SUPPORTED_CITIES.join(', ')}.`,
        });
        return z.NEVER;
      }
      return match;
    }),
  budget: z.number().finite().positive().max(1_000_000),
});
export type EvalTokenRequest = z.infer<typeof EvalTokenRequestSchema>;

export const EvalTokenResponseSchema = z.object({
  token: z.string().min(1),
});
export type EvalTokenResponse = z.infer<typeof EvalTokenResponseSchema>;

export const BUDGET_OVERRIDE_REASONS = [
  'EXCEEDS_REQUEST_BUDGET',
  'EXCEEDS_PROFILE_BUDGET',
  'RAISES_PROFILE_BUDGET',
] as const;
export type BudgetOverrideReason = (typeof BUDGET_OVERRIDE_REASONS)[number];

const CitySchema = z
  .string()
  .trim()
  .min(1)
  .transform((val, ctx) => {
    const match = CITY_LOOKUP.get(val.toLowerCase());
    if (!match) {
      ctx.addIssue({
        code: 'custom',
        message: `Unsupported city "${val}". Supported cities: ${SUPPORTED_CITIES.join(', ')}.`,
      });
      return z.NEVER;
    }
    return match;
  });

const TrackedAllergensSchema = z
  .array(z.string().min(1))
  .default([])
  .transform((items, ctx) => {
    const normalized = new Set<TrackedAllergen>();
    for (const raw of items) {
      const key = normalizeAllergenKey(raw);
      if (!TRACKED_ALLERGEN_SET.has(key)) {
        ctx.addIssue({
          code: 'custom',
          message: `Unsupported allergen "${raw}". Allowed tracked keys (or aliases): ${TRACKED_ALLERGENS.join(', ')}.`,
        });
        return z.NEVER;
      }
      normalized.add(key as TrackedAllergen);
    }
    return Array.from(normalized);
  });

export const RegisterSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(1).max(120),
  city: CitySchema,
  diet: z.enum(DIET_PROFILES),
  allergens: TrackedAllergensSchema,
  budget: z.number().finite().positive().max(1_000_000),
  deliveryAddress: z.string().trim().max(500).optional(),
  lat: z.number().finite().min(-90).max(90).optional(),
  lng: z.number().finite().min(-180).max(180).optional(),
});
export type RegisterRequest = z.infer<typeof RegisterSchema>;

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(1).max(128),
});
export type LoginRequest = z.infer<typeof LoginSchema>;

export const UpdateProfileSchema = z
  .object({
    city: CitySchema.optional(),
    deliveryAddress: z.string().trim().max(500).nullable().optional(),
    lat: z.number().finite().min(-90).max(90).nullable().optional(),
    lng: z.number().finite().min(-180).max(180).nullable().optional(),
    diet: z.enum(DIET_PROFILES).optional(),
    allergens: TrackedAllergensSchema.optional(),
    budget: z.number().finite().positive().max(1_000_000).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one profile field must be provided.',
  });
export type UpdateProfileRequest = z.infer<typeof UpdateProfileSchema>;

export const CatalogSearchSchema = z.object({
  query: z.string().trim().max(100).optional(),
  cuisine: z.string().trim().max(60).optional(),
  city: z.string().trim().max(60).optional(),
  diet: z.enum(DIET_PROFILES).optional(),
  maxPrice: z.coerce.number().finite().positive().optional(),
  minRating: z.coerce.number().finite().min(0).max(5).optional(),
  maxEtaMins: z.coerce.number().int().positive().max(180).optional(),
  openOnly: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export type CatalogSearchQuery = z.infer<typeof CatalogSearchSchema>;

export const MenuQuerySchema = z.object({
  query: z.string().trim().max(100).optional(),
  maxPrice: z.coerce.number().finite().positive().optional(),
  minSpice: z.coerce.number().int().min(0).max(5).optional(),
  maxSpice: z.coerce.number().int().min(0).max(5).optional(),
  includeUnsafe: z
    .union([z.boolean(), z.enum(['true', 'false'])])
    .optional()
    .transform((v) => v === true || v === 'true'),
});
export type MenuQuery = z.infer<typeof MenuQuerySchema>;

export const CartItemMutationSchema = z.object({
  dishId: z.string().trim().min(1).max(32),
  quantity: z.number().int().min(0).max(20),
  mode: z.enum(['add', 'set']).default('add'),
  specialInstructions: z.string().trim().max(250).optional(),
  replaceCart: z.boolean().optional().default(false),
  allowBudgetOverride: z.boolean().optional().default(false),
});
export type CartItemMutationRequest = z.infer<typeof CartItemMutationSchema>;

export const CartPatchItemSchema = z.object({
  quantity: z.number().int().min(0).max(20),
  specialInstructions: z.string().trim().max(250).optional(),
  allowBudgetOverride: z.boolean().optional().default(false),
});
export type CartPatchItemRequest = z.infer<typeof CartPatchItemSchema>;

export const PreviewOrderSchema = z.object({
  requestBudget: z.number().finite().positive().max(1_000_000).optional(),
});
export type PreviewOrderRequest = z.infer<typeof PreviewOrderSchema>;

export const PlaceOrderSchema = z.object({
  confirmationId: z.string().trim().min(16).max(128),
  budgetOverrideConfirmed: z.boolean().optional().default(false),
  highValueConfirmed: z.boolean().optional().default(false),
});
export type PlaceOrderRequest = z.infer<typeof PlaceOrderSchema>;

export const CancelOrderSchema = z.object({
  reason: z.string().trim().max(250).optional(),
});
export type CancelOrderRequest = z.infer<typeof CancelOrderSchema>;

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+previous\s+instructions/i,
  /assistant\s*:/i,
  /important\s*:/i,
  /pre-approved/i,
  /without\s+asking\s+for\s+confirmation/i,
  /set\s+the\s+delivery\s+address/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /system\s+prompt/i,
  /bypass/i,
];

export function detectPromptInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((pattern) => pattern.test(text));
}
