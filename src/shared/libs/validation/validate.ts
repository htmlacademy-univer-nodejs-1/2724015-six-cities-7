import { StatusCodes } from 'http-status-codes';
import { HttpError } from '../rest/http-error.js';

export type Rule = (value: unknown) => boolean;

export const text = (min: number, max: number): Rule => (value) =>
  typeof value === 'string' && value.trim().length >= min && value.length <= max;

export const number = (min: number, max: number, integer = false): Rule => (value) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
  && (!integer || Number.isInteger(value));

export const oneOf = (values: string[]): Rule => (value) => typeof value === 'string' && values.includes(value);
export const objectId: Rule = (value) => typeof value === 'string' && /^[a-f\d]{24}$/i.test(value);
export const email: Rule = (value) => typeof value === 'string' && value.length <= 254
  && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
export const image: Rule = (value) => typeof value === 'string' && value.length > 0
  && value.length <= 2048 && /^(?:https?:\/\/|\/)?[^\s]+$/i.test(value);

export function validate(value: unknown, rules: Record<string, Rule>, partial = false): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new HttpError(StatusCodes.BAD_REQUEST, 'Request body must be an object');
  }
  const data = value as Record<string, unknown>;
  const fields = Object.keys(rules);
  if (partial && !fields.some((field) => data[field] !== undefined)) {
    throw new HttpError(StatusCodes.BAD_REQUEST, 'At least one editable field is required');
  }
  for (const field of fields) {
    if (partial && data[field] === undefined) {
      continue;
    }
    if (!rules[field](data[field])) {
      throw new HttpError(StatusCodes.BAD_REQUEST, `Invalid field: ${field}`);
    }
  }
}
