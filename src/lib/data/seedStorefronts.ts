import { BusinessStorefront } from "@/types";

export const SEED_STOREFRONTS: BusinessStorefront[] = [
  {
    id: "nerqiva-studio",
    slug: "nerqiva-studio",
    name: "Nerqiva Studio",
    tagline: "Ultra-Premium Digital Products & Web Infrastructure",
    description: "Guwahati-based digital engineering studio crafting high-speed, conversion-optimized 3D digital showrooms and web infrastructure for local businesses.",
    category_id: "tech-freelance",
    city_name: "Guwahati",
    state_name: "Assam",
    pincode: "781030",
    lat: 26.20624167049662,
    lon: 91.72925728895483,
    whatsapp_phone: "9864012345",
    instagram_handle: "nerqivastudio",
    website_url: "https://www.nerqivastudio.in/",
    starting_price: "Builds from ₹11,000",
    logo_url: "/brand/nerqiva-logo.png",
    is_verified: true,
    is_featured: true,
    owner_email: "nerqiva.studio@gmail.com",
    facing_bearing: 194,
    total_views: 48,
    total_leads: 12,
    portfolio: [],
    created_at: new Date(Date.now() - 3 * 86400000).toISOString(),
  },
];

export const STOREFRONTS_REGISTRY: BusinessStorefront[] = [...SEED_STOREFRONTS];

export function getStorefronts(): BusinessStorefront[] {
  return STOREFRONTS_REGISTRY;
}

export function addLocalStorefront(storefront: BusinessStorefront) {
  const existingIndex = STOREFRONTS_REGISTRY.findIndex(
    (s) => s.id === storefront.id || s.slug === storefront.slug
  );
  if (existingIndex >= 0) {
    STOREFRONTS_REGISTRY[existingIndex] = storefront;
  } else {
    STOREFRONTS_REGISTRY.unshift(storefront);
  }
}
