export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export const CITIES = ['Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune'] as const;
export const TRACKED_ALLERGENS = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
] as const;

export interface UserInfo {
  id: string;
  email: string;
  fullName: string;
  isEvalUser: boolean;
}

export interface UserProfile {
  city: string;
  deliveryAddress: string | null;
  lat: number | null;
  lng: number | null;
  diet: Diet;
  allergens: string[];
  budget: number;
  updatedAt?: string;
}

export interface ProfileResponse {
  user: UserInfo;
  profile: UserProfile;
  invalidatedConfirmations?: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  dataTrust: string;
  rating: number;
  openHours: string;
  isOpen: boolean;
  closedReason: string | null;
  priceBand: number;
  avgDishPrice: number;
  etaMins: number;
  distanceKm: number;
}

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  allergenStatus: 'UNKNOWN' | 'TAGGED';
  price: number;
  prepMinutes: number;
  etaMins: number;
  rating: number;
  safetyStatus: 'SAFE' | 'BLOCKED';
  blockedCode: string | null;
  blockedReason: string | null;
}

export interface MenuResponse {
  restaurant: Omit<Restaurant, 'avgDishPrice' | 'etaMins' | 'distanceKm'>;
  userRestrictions: { diet: Diet; allergens: string[]; budget: number };
  hiddenUnsafeCount: number;
  dishes: Dish[];
}

export interface CartItem {
  dishId: string;
  name: string;
  vegType: 'veg' | 'egg' | 'nonveg';
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  prepMinutes: number;
  specialInstructions: string | null;
}

export interface CartView {
  cartId: string;
  version: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    openHours: string;
    isOpen: boolean;
    etaMins: number;
  } | null;
  items: CartItem[];
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  totalAmount: number;
  budgetStatus: {
    applicableBudget: number;
    overageAmount: number;
    exceedsBudget: boolean;
    requiresHighValueAck: boolean;
    status: string;
  };
  warnings: string[];
}

export interface OrderPreview {
  confirmationId: string;
  expiresAt: string;
  cartVersion: number;
  restaurant: { id: string; name: string; city: string; cuisine: string; etaMins: number };
  items: Array<{
    dishId: string;
    name: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    vegType: string;
    spiceLevel: number;
  }>;
  breakdown: { subtotal: number; deliveryFee: number; taxes: number; totalAmount: number };
  applicableBudget: number;
  budgetOverageAmount: number;
  exceedsProfileBudget: boolean;
  budgetOverrideReason: string | null;
  requiresBudgetOverrideAck: boolean;
  requiresHighValueAck: boolean;
  warnings: string[];
}

export interface OrderSummary {
  id: string;
  orderNumber: string;
  restaurantId: string;
  restaurantName: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  subtotal: number;
  deliveryFee: number;
  taxes: number;
  totalAmount: number;
  budgetOverrideConfirmed: boolean;
  highValueConfirmed: boolean;
  estimatedEtaMins: number;
  deliveryAddress: string | null;
  canCancel: boolean;
  placedAt: string;
  cancelledAt: string | null;
  deliveredAt: string | null;
  updatedAt: string;
}

export interface OrderDetail extends OrderSummary {
  items: Array<{
    dishId: string;
    dishName: string;
    unitPrice: number;
    quantity: number;
    lineTotal: number;
    vegType: string;
    spiceLevel: number;
  }>;
  timeline: Array<{
    fromStatus: string | null;
    toStatus: string;
    reason: string;
    createdAt: string;
  }>;
}

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  isError?: boolean;
  result?: Record<string, unknown>;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolCalls: ToolTraceEntry[];
  inputTokens?: number;
  outputTokens?: number;
  model?: string | null;
  estimatedCostUsd?: number;
  createdAt: string;
}
