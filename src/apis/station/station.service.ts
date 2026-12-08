// src/apis/stations/stations.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Station } from './station.Entities/station.Entities.station.entity';
import { MapplsService } from 'src/core/mappls/mappls.service';

@Injectable()
export class StationService {
  constructor(
    @InjectRepository(Station)
    private readonly stationRepo: Repository<Station>,
    private readonly mapplsService: MapplsService,
  ) {}

//   async getNearestStations(lat: number, lng: number, radiusKm = 5) {
//     const { entities, raw } = await this.stationRepo
//       .createQueryBuilder('s')
//       .leftJoinAndSelect('s.chargers', 'c', 'c.is_online = 1')
//       .where('s.is_active = 1')
//       .addSelect(
//         `(6371 * acos(
//           cos(radians(:lat)) * cos(radians(s.latitude)) *
//           cos(radians(s.longitude) - radians(:lng)) +
//           sin(radians(:lat)) * sin(radians(s.latitude))
//         ))`,
//         'distanceKm',
//       )
//       .orderBy('distanceKm', 'ASC')
//       .setParameters({ lat, lng, radiusKm })
//       .getRawAndEntities();

//     const bookableStations = entities.map((st, idx) => ({
//       id: st.id,
//       source: 'RAPIDCHARGE',
//       name: st.name,
//       address: st.address,
//       latitude: Number(st.latitude),
//       longitude: Number(st.longitude),
//       operatingHours: st.operatingHours,
//       availableChargers: (st.chargers || []).filter((c) => c.status === 'AVAILABLE').length,
//       isBookable: true,
//     }));

//     const externalStations = await this.mapplsService.findNearbyEvStations(
//       lat,
//       lng,
//       radiusKm * 1000,
//     );

//     return { bookableStations, externalStations };
//   }

  async getStationDetails(stationId: number, driverLat: number, driverLng: number) {
    const station = await this.stationRepo.findOne({
  where: { id: stationId, isActive: true },
  relations: {
    chargers: true,
  },
});

    if (!station) {
      throw new NotFoundException('Charging station not found.');
    }

    const ranked = await this.mapplsService.rankByDriving(
      { lat: driverLat, lng: driverLng },
      [
        {
          id: String(station.id),
          lat: Number(station.latitude),
          lng: Number(station.longitude),
        },
      ],
    );

    return {
      station: {
        id: station.id,
        name: station.name,
        address: station.address,
        latitude: Number(station.latitude),
        longitude: Number(station.longitude),
        operatingHours: station.operatingHours,
      },
      etaMinutes: ranked[0]?.durationMinutes ?? null,
      drivingDistanceKm: ranked[0]?.distanceKm ?? null,
      chargers: (station.chargers || []).map((c) => ({
        ...c,
        isBookable: c.isOnline && c.status === 'AVAILABLE',
      })),
    };
  }
}