// GAP FIX: total_price used to be trusted from the client, computed by
// ServiceBookingPage.jsx's own hardcoded pricing config — any caller
// without that exact frontend (the Capstone-AI Agent Layer, confirmed) had
// no way to submit a priced booking at all, and no second caller could
// ever be sure its number matched the real one. This is now the single
// source of truth; the frontend's config is being retired in favor of
// calling the backend for the same numbers. Every value below is a 1:1
// port of ServiceBookingPage.jsx's real, live config — verified line by
// line against the frontend source, not re-derived or guessed.

export const GROOMING_SIZES = [
  'Dog Small (7kg & Below)',
  'Dog Medium (7.01kg - 12kg)',
  'Dog Large (12.01 kg - 19kg)',
  'Dog XL (19.01kg- 25kg)',
  'Dog Giant (25.01kg - up)',
  'Cat',
] as const;

export const GROOMING_TYPES = [
  'Bath & Blow-Dry / Full Shave Only',
  'Full Grooming',
] as const;

export const GROOMING_PRICING: Record<string, Record<string, number>> = {
  'Dog Small (7kg & Below)': {
    'Bath & Blow-Dry / Full Shave Only': 330,
    'Full Grooming': 600,
  },
  'Dog Medium (7.01kg - 12kg)': {
    'Bath & Blow-Dry / Full Shave Only': 440,
    'Full Grooming': 700,
  },
  'Dog Large (12.01 kg - 19kg)': {
    'Bath & Blow-Dry / Full Shave Only': 550,
    'Full Grooming': 940,
  },
  'Dog XL (19.01kg- 25kg)': {
    'Bath & Blow-Dry / Full Shave Only': 660,
    'Full Grooming': 1050,
  },
  'Dog Giant (25.01kg - up)': {
    'Bath & Blow-Dry / Full Shave Only': 770,
    'Full Grooming': 1150,
  },
  Cat: { 'Bath & Blow-Dry / Full Shave Only': 550, 'Full Grooming': 820 },
};

export const HOTEL_SIZES = GROOMING_SIZES;
export const HOTEL_STAY_TYPES = ['Hourly', 'Weekday', 'Weekend'] as const;

export const HOTEL_PRICING: Record<string, Record<string, number>> = {
  'Dog Small (7kg & Below)': { Hourly: 110, Weekday: 770, Weekend: 830 },
  'Dog Medium (7.01kg - 12kg)': { Hourly: 130, Weekday: 880, Weekend: 940 },
  'Dog Large (12.01 kg - 19kg)': { Hourly: 170, Weekday: 990, Weekend: 1050 },
  'Dog XL (19.01kg- 25kg)': { Hourly: 280, Weekday: 1100, Weekend: 1160 },
  'Dog Giant (25.01kg - up)': { Hourly: 390, Weekday: 1200, Weekend: 1270 },
  Cat: { Hourly: 110, Weekday: 880, Weekend: 940 },
};

export const TRAINING_PRICING: Record<string, number> = {
  basic: 15500,
  advanced: 15500,
  bundle: 25000,
};

export const DAYCARE_BASE_PRICE = 600;

// Add-on keys -> price. null = "consult staff", contributes 0 to the
// computed total — exact same treatment ServiceBookingPage.jsx already
// gives these (typeof price === 'number' check), not a new rule.
export const ADDON_PRICES: Record<string, number | null> = {
  // Grooming — upgrades
  styled_cut: 200,
  creative_cut: 500,
  // Grooming — a la carte
  nail_trim_file: 100,
  ear_cleaning: 100,
  paw_pads_trim: 100,
  face_head_trim: 150,
  sanitary_trim: 150,
  anal_sac: 150,
  toothbrush_service: 100,
  toothbrush: 30,
  // Grooming — detangling/deshedding
  detangle_light: 300,
  detangle_moderate: 400,
  detangle_heavy: 600,
  detangle_extreme: null,
  // Grooming — coat care & treatments
  keratin: 200,
  volumizing: 200,
  detox_mud: 500,
  whitening: 200,
  medicated_bath: 300,
  // Grooming — spa add-ons
  aromatherapy: 1000,
  hand_massage: 200,
  cozy_dryer: 200,
  hydro_spa: 500,
  // Grooming — hair dye
  dye_one_partial: 300,
  dye_one_full: 600,
  dye_ombre_partial: 600,
  dye_ombre_full: 1000,
  dye_creative: null,
  // Boarding (hotel) add-ons
  wet_food_refrigeration: 50,
  food_reheating: 50,
  vitamins: 0,
  medication: null, // shared key with vet's "Medication" below is a distinct boarding add-on, resolved per service_type by the caller never mixing the two
  inhouse_food: null,
  // Vet consultation services
  general_consult: 500,
  routine_exam: 600,
  vaccination: 300,
  health_certificate: 400,
  lab_tests: 1200,
  xray: 800,
  dental_cleaning: 2000,
  minor_procedures: 1000,
  // Daycare add-ons
  extended_hours: 200,
  lunch_meal: 150,
  group_play: 100,
  nap_time: 100,
};

export interface PriceBreakdown {
  base_price: number;
  addon_total: number;
  total_price: number;
  unpriced_addons: string[];
}

// GAP FIX: "medication" is a real key collision between boarding's add-on
// list and vet's services list in the frontend's own config (two different
// add-on groups, never shown together, both just called "medication"/
// "Medication"). Harmless there since each page only ever renders its own
// config object. Resolved here by giving vet its own distinct key so this
// single flat lookup never collides.
export const VET_MEDICATION_PRICE = 300;

// GAP FIX: get_pricing_catalog used to return ADDON_PRICES as one flat map,
// so a consumer looking up add_ons.medication always got boarding's null,
// with no way to learn vet_consultations' real ₱300 override above --
// confirmed live by the FE AI dev after wiring the real booking form to
// this endpoint. These 4 groupings are what the catalog response nests
// add_ons under per service_type (see getPricingCatalog in
// booking.service.ts), same shape pricing_table already uses. Boundaries
// match ADDON_PRICES' own comment sections above exactly.
export const GROOMING_ADDON_KEYS = [
  'styled_cut',
  'creative_cut',
  'nail_trim_file',
  'ear_cleaning',
  'paw_pads_trim',
  'face_head_trim',
  'sanitary_trim',
  'anal_sac',
  'toothbrush_service',
  'toothbrush',
  'detangle_light',
  'detangle_moderate',
  'detangle_heavy',
  'detangle_extreme',
  'keratin',
  'volumizing',
  'detox_mud',
  'whitening',
  'medicated_bath',
  'aromatherapy',
  'hand_massage',
  'cozy_dryer',
  'hydro_spa',
  'dye_one_partial',
  'dye_one_full',
  'dye_ombre_partial',
  'dye_ombre_full',
  'dye_creative',
];
export const BOARDING_ADDON_KEYS = [
  'wet_food_refrigeration',
  'food_reheating',
  'vitamins',
  'medication',
  'inhouse_food',
];
export const VET_ADDON_KEYS = [
  'general_consult',
  'routine_exam',
  'vaccination',
  'health_certificate',
  'lab_tests',
  'xray',
  'dental_cleaning',
  'minor_procedures',
  'medication',
];
export const DAYCARE_ADDON_KEYS = [
  'extended_hours',
  'lunch_meal',
  'group_play',
  'nap_time',
];

export function computeBookingPrice(payload: {
  serviceType: string;
  size?: string;
  typeOption?: string;
  hourlyDuration?: number;
  trainingType?: string;
  addOnKeys?: string[];
}): PriceBreakdown {
  const addOnKeys = payload.addOnKeys || [];
  let basePrice = 0;

  if (payload.serviceType === 'training') {
    basePrice = payload.trainingType
      ? (TRAINING_PRICING[payload.trainingType] ?? 0)
      : 0;
  } else if (payload.serviceType === 'grooming') {
    basePrice =
      (payload.size && payload.typeOption
        ? GROOMING_PRICING[payload.size]?.[payload.typeOption]
        : undefined) ?? 0;
  } else if (payload.serviceType === 'boarding') {
    const perUnit =
      (payload.size && payload.typeOption
        ? HOTEL_PRICING[payload.size]?.[payload.typeOption]
        : undefined) ?? 0;
    const isHourly = payload.typeOption === 'Hourly';
    basePrice =
      perUnit * (isHourly ? Math.max(1, payload.hourlyDuration || 1) : 1);
  } else if (payload.serviceType === 'daycare') {
    basePrice = DAYCARE_BASE_PRICE;
  }
  // vet_consultations and essentials: no base price, same as the frontend
  // (vet has no basePrice/pricingTable entry; essentials has no pricing
  // config in the frontend at all — confirmed live, it's a test-only enum
  // value with zero real-account usage).

  const unpriced_addons: string[] = [];
  let addon_total = 0;
  for (const key of addOnKeys) {
    const price =
      payload.serviceType === 'vet_consultations' && key === 'medication'
        ? VET_MEDICATION_PRICE
        : ADDON_PRICES[key];
    if (typeof price === 'number') {
      addon_total += price;
    } else {
      unpriced_addons.push(key);
    }
  }

  return {
    base_price: basePrice,
    addon_total,
    total_price: basePrice + addon_total,
    unpriced_addons,
  };
}
