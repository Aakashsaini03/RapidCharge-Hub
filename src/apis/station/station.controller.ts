// src/apis/stations/stations.controller.ts
import { BadRequestException, Controller, Get, Param, ParseIntPipe, Query } from '@nestjs/common';
import { StationService } from './station.service';

@Controller('stations')
export class StationController {
  constructor(private readonly stationsService: StationService) {}

//   @Get('nearest')
//   getNearest(
//     @Query('lat') lat: string,
//     @Query('lng') lng: string,
//     @Query('radiusKm') radiusKm = '5',
//   ) {
//     const parsedLat = Number(lat);
//     const parsedLng = Number(lng);
//     if (Number.isNaN(parsedLat) || Number.isNaN(parsedLng)) {
//       throw new BadRequestException('Valid lat and lng query parameters are required.');
//     }
//     return this.stationsService.getNearestStations(parsedLat, parsedLng, Number(radiusKm) || 5);
//   }

  @Get(':id/details')
  getDetails(
    @Param('id', ParseIntPipe) id: number,
    @Query('driverLat') driverLat: string,
    @Query('driverLng') driverLng: string,
  ) {
    return this.stationsService.getStationDetails(id, Number(driverLat), Number(driverLng));
  }
}
