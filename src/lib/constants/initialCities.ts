import { CategoryId, City } from "@/types";

export const INITIAL_CITIES: City[] = [
  { id: 1, name: "Guwahati", state: "Assam", lat: 26.20624167049662, lon: 91.72925728895483, slug: "guwahati" },
  { id: 2, name: "Bangalore", state: "Karnataka", lat: 12.9716, lon: 77.5946, slug: "bangalore" },
  { id: 3, name: "Mumbai", state: "Maharashtra", lat: 19.0760, lon: 72.8777, slug: "mumbai" },
  { id: 4, name: "Delhi NCR", state: "Delhi", lat: 28.6139, lon: 77.2090, slug: "delhi-ncr" },
  { id: 5, name: "Kolkata", state: "West Bengal", lat: 22.5726, lon: 88.3639, slug: "kolkata" },
  { id: 6, name: "Hyderabad", state: "Telangana", lat: 17.3850, lon: 78.4867, slug: "hyderabad" },
  { id: 7, name: "Pune", state: "Maharashtra", lat: 18.5204, lon: 73.8567, slug: "pune" },
  { id: 8, name: "Jaipur", state: "Rajasthan", lat: 26.9124, lon: 75.7873, slug: "jaipur" },
  { id: 9, name: "Chennai", state: "Tamil Nadu", lat: 13.0827, lon: 80.2707, slug: "chennai" },
  { id: 10, name: "Ahmedabad", state: "Gujarat", lat: 23.0225, lon: 72.5714, slug: "ahmedabad" },
  { id: 11, name: "Shillong", state: "Meghalaya", lat: 25.5788, lon: 91.8933, slug: "shillong" },
  { id: 12, name: "Kochi", state: "Kerala", lat: 9.9312, lon: 76.2673, slug: "kochi" },
  { id: 13, name: "Chandigarh", state: "Punjab/Haryana", lat: 30.7333, lon: 76.7794, slug: "chandigarh" },
  { id: 14, name: "Lucknow", state: "Uttar Pradesh", lat: 26.8467, lon: 80.9462, slug: "lucknow" },
  { id: 15, name: "Goa", state: "Goa", lat: 15.2993, lon: 74.1240, slug: "goa" },
  { id: 16, name: "Indore", state: "Madhya Pradesh", lat: 22.7196, lon: 75.8577, slug: "indore" },
  { id: 17, name: "Varanasi", state: "Uttar Pradesh", lat: 25.3176, lon: 82.9739, slug: "varanasi" },
];

const CITY_ALIASES: Record<string, string> = {
  bengaluru: "bangalore",
  delhi: "delhi-ncr",
  "new delhi": "delhi-ncr",
  ncr: "delhi-ncr",
  gurugram: "delhi-ncr",
  noida: "delhi-ncr",
  bombay: "mumbai",
  calcutta: "kolkata",
  gauhati: "guwahati",
  ghy: "guwahati",
};

export function findCityByHint(hint?: string | null): City | undefined {
  if (!hint) return undefined;
  const normalized = hint.trim().toLowerCase();
  if (!normalized) return undefined;

  const aliasedSlug = CITY_ALIASES[normalized];
  if (aliasedSlug) {
    return INITIAL_CITIES.find((c) => c.slug === aliasedSlug);
  }

  return INITIAL_CITIES.find(
    (c) =>
      c.name.toLowerCase() === normalized ||
      c.slug === normalized ||
      normalized.includes(c.name.toLowerCase())
  );
}

export function extractIndiaCoordsFromMapsUrl(rawUrl?: string): { lat: number; lon: number } | null {
  if (!rawUrl) return null;
  const match = rawUrl.match(/(?:@|[?&](?:q|ll)=)(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (lat >= 6 && lat <= 38 && lon >= 68 && lon <= 98) {
    return { lat, lon };
  }
  return null;
}

export function inferCategoryFromName(name: string): CategoryId {
  const lower = name.toLowerCase();
  if (/(cafe|coffee|chai|tea|bake|bakery|kitchen|bistro|food|restaur|pizza|burger|sweet|mithai)/.test(lower)) {
    return "food-hospitality";
  }
  if (/(salon|spa|beauty|makeup|hair|nail|skin|clinic|dental|gym|fitness|yoga)/.test(lower)) {
    return "beauty-wellness";
  }
  if (/(photo|wedding|bridal|cinema|film|portrait|design|decor|event|art)/.test(lower)) {
    return "creative-weddings";
  }
  if (/(tech|soft|web|app|digital|marketing|agency|code|it|dev|consult)/.test(lower)) {
    return "tech-freelance";
  }
  if (/(repair|plumb|electr|clean|paint|carpenter|service|ac |home)/.test(lower)) {
    return "home-services";
  }
  if (/(coach|academy|tuition|class|school|institute|mentor|learn)/.test(lower)) {
    return "coaching-education";
  }
  if (/(boutique|fashion|saree|handloom|silk|craft|jewel|store|shop|wear|mart)/.test(lower)) {
    return "artisan-retail";
  }
  return "other-business";
}

export interface ExpressPlotResolution {
  businessName: string;
  cityName: string;
  stateName: string;
  lat: number;
  lon: number;
  googleMapsUrl?: string;
  categoryId: CategoryId;
}

/**
 * Parses a lightweight Express shop input ("Shop Name, City" or Google Maps URL)
 * into clean business metadata and India spatial coordinates.
 */
export function resolveExpressPlotLocation(
  rawShopInput: string,
  explicitCity?: string,
  seedKey = ""
): ExpressPlotResolution {
  const trimmed = rawShopInput.trim();
  const urlMatch = trimmed.match(/https?:\/\/\S+/i);
  const extractedUrl = urlMatch ? urlMatch[0] : undefined;

  let workingName = trimmed.replace(/https?:\/\/\S+/i, "").trim();
  const mapsCoords = extractIndiaCoordsFromMapsUrl(extractedUrl);

  // If user pasted only a Google Maps URL with /place/Name/, recover readable name
  if ((!workingName || workingName.length < 2) && extractedUrl) {
    const placeMatch = extractedUrl.match(/\/place\/([^/@]+)/i);
    if (placeMatch?.[1]) {
      workingName = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
    }
  }

  let matchedCity = findCityByHint(explicitCity);
  let customCityText = explicitCity?.trim() || "";

  // Check comma-separated city ("11th Avenue Cafe, Guwahati")
  if (workingName.includes(",")) {
    const parts = workingName.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      const lastPart = parts[parts.length - 1];
      const cityFromComma = findCityByHint(lastPart);
      if (cityFromComma || lastPart.length <= 28) {
        workingName = parts.slice(0, -1).join(", ");
        if (!matchedCity) {
          matchedCity = cityFromComma;
          customCityText = lastPart;
        }
      }
    }
  }

  // Fallback: match city word directly inside shop text
  if (!matchedCity && !customCityText) {
    matchedCity = findCityByHint(workingName);
  }

  const cityObj = matchedCity || INITIAL_CITIES[0]; // Guwahati launch city default
  const cityName = matchedCity ? matchedCity.name : customCityText || cityObj.name;
  const stateName = matchedCity ? matchedCity.state : customCityText ? "India" : cityObj.state;

  // Deterministic ~120m offset when using city center so Express plots never overlap identically
  let lat = cityObj.lat;
  let lon = cityObj.lon;
  if (mapsCoords) {
    lat = mapsCoords.lat;
    lon = mapsCoords.lon;
  } else {
    const hashStr = `${workingName}:${seedKey}`;
    let h = 0;
    for (let i = 0; i < hashStr.length; i++) {
      h = (h * 31 + hashStr.charCodeAt(i)) | 0;
    }
    const angle = ((Math.abs(h) % 360) * Math.PI) / 180;
    const radius = 0.0008 + (Math.abs(h >> 4) % 10) * 0.00012;
    lat = Number((cityObj.lat + Math.cos(angle) * radius).toFixed(6));
    lon = Number((cityObj.lon + Math.sin(angle) * radius).toFixed(6));
  }

  const cleanBusinessName = workingName.replace(/^[,.\-\s]+|[,.\-\s]+$/g, "") || "Local Business";

  return {
    businessName: cleanBusinessName.slice(0, 60),
    cityName,
    stateName,
    lat,
    lon,
    googleMapsUrl: extractedUrl,
    categoryId: inferCategoryFromName(cleanBusinessName),
  };
}
