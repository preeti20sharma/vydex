/**
 * Brand constants. The single source is the repository-root `brand.json`, which the Django backend
 * reads as well: rename the product there and nowhere else.
 */
import brandJson from '../../../../brand.json';

export interface Brand {
  name: string;
  legalName: string;
  tagline: string;
  domain: string;
  supportEmail: string;
  salesEmail: string;
  playerGlobal: string;
}

export const brand: Readonly<Brand> = Object.freeze({ ...brandJson });
export const BRAND_NAME = brand.name;
