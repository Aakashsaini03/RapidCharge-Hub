import { Body, Controller, Get, Post, Query, UsePipes, ValidationPipe } from '@nestjs/common';
import { LatLngDto, NearbyDto, RankDto, SearchDto } from './mappls.dto/mappl.dto.js';
import { MapplsService } from './mappls.service';

// Add your auth guard and rate limiting here: every call uses your Mappls quota.
@Controller('maps')
@UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
export class MapplsController {
  constructor(private readonly mappls: MapplsService) {}

  @Get('reverse-geocode')
  reverseGeocode(@Body() q: LatLngDto) {
    return this.mappls.reverseGeocode(q);
  }

  @Get('search')
  search(@Query() q: SearchDto) {
    return this.mappls.textSearch(q.query);
  }

  @Get('nearby')
  nearby(@Query() q: NearbyDto) {
    return this.mappls.findNearbyEvStations(q.lat, q.lng, q.radius, q.keywords);
  }

  @Post('rank-stations')
  rank(@Body() body: RankDto) {
    return this.mappls.rankByDriving(body.origin, body.stations);
  }
}