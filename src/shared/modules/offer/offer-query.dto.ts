import { Type } from 'class-transformer';
import { IsEnum, IsInt, Min, ValidateIf } from 'class-validator';
import { City } from './offer.entity.js';

export class OfferQueryDto {
  @ValidateIf((_object, value) => value !== undefined)
  @Type(() => Number)
  @IsInt()
  @Min(1)
  public count?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @IsEnum(City)
  public city?: City;
}

export class PremiumQueryDto {
  @IsEnum(City)
  public city!: City;
}
