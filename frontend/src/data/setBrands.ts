import BRANDS from "./setBrands.json";

export interface SetBrand {
  artCard: string;
  logo?: SetBrandLogo;
}

interface SetBrandLogo {
  aspect: number;
  centerX: number;
  centerY: number;
  scale?: number;
}

export const setBrand = (code: string): SetBrand | undefined => BRAND_BY_CODE[code];

export const setLogoPath = (code: string) => `/set-logos/${code.toLowerCase()}.webp`;

export const logoBalance = (logo: SetBrandLogo, mostGrowth: number) =>
  Math.min(Math.sqrt(TYPICAL_LOGO_ASPECT / logo.aspect), mostGrowth);

export const logoCentering = (logo: SetBrandLogo) => `translate(${-logo.centerX * 100}%, ${-logo.centerY * 100}%)`;

const TYPICAL_LOGO_ASPECT = 3;
const BRAND_BY_CODE: Record<string, SetBrand> = BRANDS;
