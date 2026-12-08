import {
  BadGatewayException,
  Inject,
  Injectable,
  Logger,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { firstValueFrom } from 'rxjs';
import { AxiosError } from 'axios';
import type { Cache } from 'cache-manager';
import { HttpService } from '@nestjs/axios';
import { LatLngDto, StationDto } from './mappls.dto/mappl.dto';
import { MAPPLS_SEARCH_PRESETS } from '../constant/app.constant';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface Station extends LatLng {
  id: string;
}

export interface ExternalEvStation {
  id: string;
  source: 'MAPPLS';
  name: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  distanceKm: number;
  isBookable: false;
  eloc: string;
}
export interface RankedStation extends StationDto {
  distanceKm: number;
  durationMinutes: number;
}

const ADVANCED_BASE = 'https://apis.mappls.com/advancedmaps/v1';

@Injectable()
export class MapplsService implements OnModuleInit {
  private readonly logger = new Logger(MapplsService.name);
  private restKey = '';

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,
  ) {}

  onModuleInit(): void {
    this.restKey = this.configService.getOrThrow<string>('MAPPLS_REST_KEY')?.trim();
    console.log('MAPPLS_REST_KEY:', this.restKey ? 'SET' : 'NOT SET');
    if (!this.restKey) {
      this.logger.warn(
        'MAPPLS_REST_KEY is not set. External Mappls calls will fall back to local Haversine calculations.',
      );
    }
  }

  /** Converts driver GPS coordinates into a human-readable street address & eLoc. */
  async reverseGeocode({ lat, lng }: LatLngDto) {
    const cacheKey = `mappls:revgeo:${lat.toFixed(4)}:${lng.toFixed(4)}`;
    const cached = await this.cacheManager.get(cacheKey);
    if (cached) return cached;

   if (!this.restKey) return null;

    const url = `https://apis.mappls.com/advancedmaps/v1/${this.restKey}/rev_geocode`;
    try {
      const { data } = await firstValueFrom(
        this.httpService.get(url, { params: { lat, lng } }),
      );
      const result = data?.results?.[0] || null;
      if (result) {
        await this.cacheManager.set(cacheKey, result, 86400 * 1000); // 24 hrs
      }
      return result;
    } catch (err) {
      this.logAxiosError('reverseGeocode', err);
      return null;
    }
  }


/**
   * 2. Text Search / Autosuggest for EV stations or addresses
   */

  async textSearch(query: string) {
    if (!this.restKey) return [];

    const cacheKey = `mappls:text:${query.toLowerCase().trim()}`;
    const cached = await this.cacheManager.get<any[]>(cacheKey);
    if (cached) return cached;

    const url = `https://apis.mappls.com/advancedmaps/v1/${this.restKey}/places/textsearch/json`;
    try {
      const { data } = await firstValueFrom(
        this.httpService.get(url, { params: { query } }),
      );
      const results = data?.suggestedLocations ?? [];
      await this.cacheManager.set(cacheKey, results, 300 * 1000);
      return results;
    } catch (err) {
      this.logAxiosError('textSearch', err);
      return [];
    }
  }

  /** Finds public EV charging stations within radius (default 5,000 meters). */
  /**
   * 3. Nearby EV Charging Stations within radiusMeters (default 5000m = 5 km)
   */
  // Add these properties inside MapplsService
private readonly TOKEN_CACHE_KEY = 'mappls:oauth:token';
private inFlightToken: Promise<string | null> | null = null;

private async getAccessToken(): Promise<string | null> {
  const cached = await this.cacheManager.get<string>(this.TOKEN_CACHE_KEY);
  if (cached) return cached;

  if (this.inFlightToken) return this.inFlightToken;

  this.inFlightToken = (async () => {
    const clientId = this.configService.get<string>('MAPPLS_CLIENT_ID')?.trim();
    //console.log('MAPPLS_CLIENT_ID:', clientId );
    const clientSecret = this.configService.get<string>('MAPPLS_CLIENT_SECRET')?.trim();
    // console.log('MAPPLS_CLIENT_SECRET:', clientSecret );

    if (!clientId || !clientSecret) {
      this.logger.warn('MAPPLS_CLIENT_ID or MAPPLS_CLIENT_SECRET missing.');
      return null;
    }

    try {
      const body = new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      });

      const { data } = await firstValueFrom(
        this.httpService.post(
          'https://outpost.mappls.com/api/security/oauth/token',
          body.toString(),
          { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
        ),
      );

      if (data?.access_token) {
        const ttlMs = Math.max(((data.expires_in ?? 86400) - 300) * 1000, 60_000);
        await this.cacheManager.set(this.TOKEN_CACHE_KEY, data.access_token, ttlMs);
        return data.access_token;
      }
      return null;
    } catch (err) {
      this.logAxiosError('getAccessToken', err);
      return null;
    } finally {
      this.inFlightToken = null;
    }
  })();

  return this.inFlightToken;
}

async findNearbyEvStations(
  lat: number,
  lng: number,
  radiusMeters = 5000,
keywords ='EV Charging',
): Promise<ExternalEvStation[]> {
  const clampedRadius = Math.min(Math.max(Math.round(radiusMeters), 500), 10000);
//  console.log(`Searching for nearby EV stations at (${lat}, ${lng}) within ${clampedRadius} meters...`);
const resolvedKeywords =
    MAPPLS_SEARCH_PRESETS[keywords.toUpperCase().trim()] ?? keywords.trim() ?? 'EV Charging';

  const cacheKey = `mappls:nearby:${lat.toFixed(3)}:${lng.toFixed(3)}:${clampedRadius}:${resolvedKeywords.toLowerCase()}`;

const cached = await this.cacheManager.get<ExternalEvStation[]>(cacheKey);
console.log(`Cache key for nearby stations: ${cached}`);

  if (cached && cached.length > 0) {
    this.logger.debug(`Cache hit for nearby stations: ${cached.length} items`);
    return cached;
  }

  const token = await this.getAccessToken();
  console.log(`Access token for Mappls API: ${token}`);
  if (!token) return [];

  // Changed from advancedmaps/v1/${this.restKey}/places/nearby/json
  const url = 'https://atlas.mappls.com/api/places/nearby/json';
  try {
    const { data } = await firstValueFrom(
      this.httpService.get(url, {
         timeout: 15000,
        headers: {
          Authorization: `Bearer ${token}`,
         
        },
        params: {
          keywords: resolvedKeywords,
          refLocation: `${lat},${lng}`,
          radius: clampedRadius,
          region: 'IND',
        },
      }),
    );

    const locations = data?.suggestedLocations ?? [];
    this.logger.debug(`Mappls raw locations count: ${locations.length}`);
   const mapped: ExternalEvStation[] = locations
      .filter((loc: any) => Boolean(loc.eLoc || (loc.latitude && loc.longitude)))
      .map((loc: any) => {
        const rawLat = loc.latitude ?? loc.entryLatitude;
        const rawLng = loc.longitude ?? loc.entryLongitude;
        const latNum = rawLat !== undefined && rawLat !== null ? Number(rawLat) : NaN;
        const lngNum = rawLng !== undefined && rawLng !== null ? Number(rawLng) : NaN;
      return {
          id: `mp-${loc.eLoc || `${latNum}-${lngNum}`}`,
          source: 'MAPPLS',
          name: loc.placeName?.trim() || 'EV Charging Station',
          address: loc.placeAddress?.trim() || 'Address unavailable',
          latitude: Number.isNaN(latNum) ? null : latNum,
          longitude: Number.isNaN(lngNum) ? null : lngNum,
          distanceKm: Number(((loc.distance ?? 0) / 1000).toFixed(2)),
          isBookable: false,
          eloc: loc.eLoc ?? '',
        };
      });

 if (mapped.length > 0) {
      await this.cacheManager.set(cacheKey, mapped, 300 * 1000); // Cache only non-empty results
    }
    console.log(`Found ${mapped.length} nearby EV stations from Mappls.`);
    return mapped;
    
  } catch (err) {
    this.logAxiosError('findNearbyEvStations', err);
    return [];
  }
}

  /** Ranks internal RapidCharge stations by real road driving distance & ETA. */
  async rankByDriving(origin: LatLngDto, stations: Station[]) {
    if (!stations.length) return [];

    if (!this.restKey) {
      return this.fallbackHaversineRank(origin, stations);
    }
    // Distance Matrix expects longitude,latitude pairs separated by semicolons
    const coords = [origin, ...stations].map((p) => `${p.lng},${p.lat}`).join(';');
    const destinations = stations.map((_, idx) => idx + 1).join(';');
    const url = `https://apis.mappls.com/advancedmaps/v1/${this.restKey}/distance_matrix/driving/${coords}`;

    try {
      const { data } = await firstValueFrom(
        this.httpService.get(url, {
          params: {
            sources: '0',
            destinations,
          },
        }),
      );

      const distances: (number | null)[] | undefined = data?.results?.distances?.[0];
      const durations: (number | null)[] | undefined = data?.results?.durations?.[0];

      if (!distances || !durations) {
        return this.fallbackHaversineRank(origin, stations);
      }

      return stations
        .map((station, idx) => {
          const distMeters = distances[idx] ?? 0;
          const durSeconds = durations[idx] ?? 0;
          return {
            ...station,
            distanceKm: Number((distMeters / 1000).toFixed(2)),
            durationMinutes: Math.max(1, Math.ceil(durSeconds / 60)),
          };
        })
        .sort((a, b) => a.durationMinutes - b.durationMinutes);
    } catch (err) {
      this.logAxiosError('rankByDriving', err);
      return this.fallbackHaversineRank(origin, stations);
    }
  }
  private fallbackHaversineRank(
    origin: LatLngDto,
    stations: StationDto[],
  ): RankedStation[] {
    return stations
      .map((st) => {
        const km = this.haversineKm(origin.lat, origin.lng, st.lat, st.lng);
        return {
          ...st,
          distanceKm: Number(km.toFixed(2)),
          durationMinutes: Math.max(1, Math.ceil((km / 30) * 60)),
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }


  private haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private logAxiosError(context: string, err: unknown): void {
    const error = err as AxiosError;
    this.logger.warn(
      `Mappls ${context} failed (${error.response?.status ?? 'ERR'}): ${error.message}`,
    );
  }
}
