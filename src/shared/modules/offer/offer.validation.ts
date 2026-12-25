import { image, number, oneOf, Rule, text, validate } from '../../libs/validation/validate.js';
import { Amenity, City, HousingType } from './offer.entity.js';

const rules: Record<string, Rule> = {
  title: text(10, 100),
  description: text(20, 1024),
  date: (value) => (typeof value === 'string' || value instanceof Date) && Number.isFinite(new Date(value).getTime()),
  city: oneOf(Object.values(City)),
  previewImage: image,
  images: (value) => Array.isArray(value) && value.length === 6 && value.every(image),
  isPremium: (value) => typeof value === 'boolean',
  type: oneOf(Object.values(HousingType)),
  rooms: number(1, 8, true),
  guests: number(1, 10, true),
  price: number(100, 100000, true),
  amenities: (value) => Array.isArray(value) && value.length > 0
    && new Set(value).size === value.length && value.every(oneOf(Object.values(Amenity))),
  latitude: number(-90, 90),
  longitude: number(-180, 180),
};

export const validateOffer = (value: unknown, partial = false): void => validate(value, rules, partial);
