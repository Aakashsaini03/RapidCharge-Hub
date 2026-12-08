import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class LatLngDto {
  @Type(() => Number)
  @IsLatitude()
  lat: number;

  @Type(() => Number)
  @IsLongitude()
  lng: number;
}

export class NearbyDto extends LatLngDto {
  @IsString()
  @IsNotEmpty()
  keywords: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(500)
  @Max(10000)
  radius?: number;
}

export class SearchDto {
  @IsString()
  @IsNotEmpty()
  query: string;
}

export class StationDto extends LatLngDto {
  @IsString()
  @IsNotEmpty()
  id: string;
}

export class RankDto {
  @ValidateNested()
  @Type(() => LatLngDto)
  origin: LatLngDto;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @ValidateNested({ each: true })
  @Type(() => StationDto)
  stations: StationDto[];
}