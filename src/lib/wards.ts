export type Crop =
  | "Maize"
  | "Beans"
  | "Coffee"
  | "Tea"
  | "Irish Potato"
  | "Sorghum"
  | "Green Grams";

export const CROPS: Crop[] = [
  "Maize",
  "Beans",
  "Coffee",
  "Tea",
  "Irish Potato",
  "Sorghum",
  "Green Grams",
];

export interface Ward {
  /** Stable slug used in URLs and API payloads. */
  id: string;
  county: string;
  ward: string;
  latitude: number;
  longitude: number;
  /**
   * Underwriting risk multiplier used in the demo premium formula.
   * Values reflect relative rainfall reliability across Kenya's Phase 1 counties.
   */
  riskMultiplier: number;
  climateNote: string;
  crops: Crop[];
}

export interface County {
  id: string;
  name: string;
  code: string;
  tagline: string;
  wards: Ward[];
}

const NAKURU_WARDS: Ward[] = [
  {
    id: "nakuru-town-east",
    county: "Nakuru",
    ward: "Nakuru Town East",
    latitude: -0.3031,
    longitude: 36.08,
    riskMultiplier: 0.94,
    climateNote: "Rift Valley highlands with two rainy seasons; moderate drought exposure.",
    crops: ["Maize", "Beans", "Irish Potato"],
  },
  {
    id: "naivasha",
    county: "Nakuru",
    ward: "Naivasha",
    latitude: -0.7167,
    longitude: 36.4333,
    riskMultiplier: 1.02,
    climateNote: "Semi-arid lakeside ward; erratic short rains raise drought exposure.",
    crops: ["Maize", "Beans", "Sorghum"],
  },
  {
    id: "gilgil",
    county: "Nakuru",
    ward: "Gilgil",
    latitude: -0.4917,
    longitude: 36.3167,
    riskMultiplier: 1.0,
    climateNote: "Rift Valley ward where the short rains can fail or arrive late.",
    crops: ["Maize", "Beans", "Sorghum"],
  },
  {
    id: "njoro",
    county: "Nakuru",
    ward: "Njoro",
    latitude: -0.3333,
    longitude: 35.95,
    riskMultiplier: 0.91,
    climateNote: "Cooler highland farming belt with comparatively reliable rainfall.",
    crops: ["Maize", "Irish Potato", "Beans"],
  },
];

const KIAMBU_WARDS: Ward[] = [
  {
    id: "kiambu-town",
    county: "Kiambu",
    ward: "Kiambu Town",
    latitude: -1.1714,
    longitude: 36.8356,
    riskMultiplier: 0.82,
    climateNote: "Cool, high-rainfall zone with a dependable bimodal pattern.",
    crops: ["Coffee", "Tea", "Maize"],
  },
  {
    id: "thika-town",
    county: "Kiambu",
    ward: "Thika Town",
    latitude: -1.0333,
    longitude: 37.0667,
    riskMultiplier: 0.9,
    climateNote: "Transitional horticultural zone; moderate dry-spell risk.",
    crops: ["Maize", "Beans", "Coffee"],
  },
  {
    id: "limuru",
    county: "Kiambu",
    ward: "Limuru",
    latitude: -1.1114,
    longitude: 36.6428,
    riskMultiplier: 0.8,
    climateNote: "Highland tea and dairy zone with reliable rainfall.",
    crops: ["Tea", "Irish Potato", "Maize"],
  },
  {
    id: "kikuyu",
    county: "Kiambu",
    ward: "Kikuyu",
    latitude: -1.245,
    longitude: 36.6636,
    riskMultiplier: 0.84,
    climateNote: "Highland farming ward; lower historical drought frequency.",
    crops: ["Maize", "Beans", "Coffee"],
  },
];

const UASIN_GISHU_WARDS: Ward[] = [
  {
    id: "eldoret-north",
    county: "Uasin Gishu",
    ward: "Eldoret North",
    latitude: 0.5167,
    longitude: 35.2833,
    riskMultiplier: 0.86,
    climateNote: "Highland breadbasket ward with fairly dependable long rains.",
    crops: ["Maize", "Irish Potato"],
  },
  {
    id: "kapseret",
    county: "Uasin Gishu",
    ward: "Kapseret",
    latitude: 0.4667,
    longitude: 35.2833,
    riskMultiplier: 0.89,
    climateNote: "Maize and bean belt; occasional dry spells around flowering.",
    crops: ["Maize", "Beans"],
  },
  {
    id: "turbo",
    county: "Uasin Gishu",
    ward: "Turbo",
    latitude: 0.6333,
    longitude: 35.05,
    riskMultiplier: 0.9,
    climateNote: "Western highlands with moderately reliable rainfall.",
    crops: ["Maize", "Beans"],
  },
  {
    id: "moiben",
    county: "Uasin Gishu",
    ward: "Moiben",
    latitude: 0.7667,
    longitude: 35.35,
    riskMultiplier: 0.96,
    climateNote: "Drier northern edge of the county; higher short-rain variability.",
    crops: ["Maize", "Sorghum", "Beans"],
  },
];

const MACHAKOS_WARDS: Ward[] = [
  {
    id: "machakos-town",
    county: "Machakos",
    ward: "Machakos Town",
    latitude: -1.5177,
    longitude: 37.2652,
    riskMultiplier: 1.02,
    climateNote: "Semi-arid Eastern lowlands; late or failed rains are common.",
    crops: ["Maize", "Beans", "Sorghum"],
  },
  {
    id: "mavoko",
    county: "Machakos",
    ward: "Mavoko",
    latitude: -1.45,
    longitude: 36.98,
    riskMultiplier: 1.04,
    climateNote: "Dry transitional lowlands; high drought exposure.",
    crops: ["Maize", "Green Grams", "Sorghum"],
  },
  {
    id: "kathiani",
    county: "Machakos",
    ward: "Kathiani",
    latitude: -1.4167,
    longitude: 37.3667,
    riskMultiplier: 1.01,
    climateNote: "Hilly semi-arid ward with variable short rains.",
    crops: ["Maize", "Beans", "Green Grams"],
  },
  {
    id: "yatta",
    county: "Machakos",
    ward: "Yatta",
    latitude: -1.15,
    longitude: 37.55,
    riskMultiplier: 1.05,
    climateNote: "Arid Yatta plateau; drought-tolerant crops dominate.",
    crops: ["Sorghum", "Green Grams", "Maize"],
  },
];

const MERU_WARDS: Ward[] = [
  {
    id: "imentie-central",
    county: "Meru",
    ward: "Imenti Central",
    latitude: 0.05,
    longitude: 37.65,
    riskMultiplier: 0.86,
    climateNote: "Mount Kenya slopes with reliable coffee-belt rainfall.",
    crops: ["Coffee", "Tea", "Maize"],
  },
  {
    id: "south-imenti",
    county: "Meru",
    ward: "South Imenti",
    latitude: -0.0833,
    longitude: 37.65,
    riskMultiplier: 0.88,
    climateNote: "Highland coffee and tea zone with moderate drought risk.",
    crops: ["Coffee", "Tea", "Beans"],
  },
  {
    id: "tigania-west",
    county: "Meru",
    ward: "Tigania West",
    latitude: 0.3,
    longitude: 37.85,
    riskMultiplier: 0.98,
    climateNote: "Semi-arid upper Meru; more sensitive to rainfall timing.",
    crops: ["Maize", "Sorghum", "Green Grams"],
  },
  {
    id: "igembe-south",
    county: "Meru",
    ward: "Igembe South",
    latitude: 0.1833,
    longitude: 37.9667,
    riskMultiplier: 0.95,
    climateNote: "Miraa and coffee zone with variable rainfall.",
    crops: ["Coffee", "Maize", "Beans"],
  },
];

export const COUNTIES: County[] = [
  {
    id: "nakuru",
    name: "Nakuru",
    code: "NAK",
    tagline: "Rift Valley highlands",
    wards: NAKURU_WARDS,
  },
  {
    id: "kiambu",
    name: "Kiambu",
    code: "KIA",
    tagline: "Central highlands",
    wards: KIAMBU_WARDS,
  },
  {
    id: "uasin-gishu",
    name: "Uasin Gishu",
    code: "UAS",
    tagline: "Western breadbasket",
    wards: UASIN_GISHU_WARDS,
  },
  {
    id: "machakos",
    name: "Machakos",
    code: "MAC",
    tagline: "Eastern lowlands",
    wards: MACHAKOS_WARDS,
  },
  {
    id: "meru",
    name: "Meru",
    code: "MER",
    tagline: "Mt. Kenya slopes",
    wards: MERU_WARDS,
  },
];

export const DEFAULT_COUNTY = "Nakuru";
export const DEFAULT_WARD = "Nakuru Town East";
export const DEFAULT_CROP: Crop = "Maize";

export function listWards(): Ward[] {
  return COUNTIES.flatMap((county) => county.wards);
}

export function getCounty(countyName: string): County | undefined {
  return COUNTIES.find((county) => county.name === countyName);
}

export function findWard(countyName: string, wardName: string): Ward | undefined {
  return getCounty(countyName)?.wards.find((ward) => ward.ward === wardName);
}

export function getWardById(wardId: string): Ward | undefined {
  return listWards().find((ward) => ward.id === wardId);
}

export function countyNames(): string[] {
  return COUNTIES.map((county) => county.name);
}

export function isSupportedCountyWard(county: string, ward: string): boolean {
  return Boolean(findWard(county, ward));
}

export function isValidCrop(crop: string): crop is Crop {
  return (CROPS as string[]).includes(crop);
}
