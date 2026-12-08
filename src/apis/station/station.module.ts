import { Module } from '@nestjs/common';
import { StationService } from './station.service';
import { StationController } from './station.controller';
import { MapplsModule } from 'src/core/mappls/mappls.module';
import { Charger } from './station.Entities/station.Entities.charger.entities';
import { Station } from './station.Entities/station.Entities.station.entity';
import { TypeOrmModule } from '@nestjs/typeorm';


@Module({
  imports: [
    TypeOrmModule.forFeature([Station, Charger]),
    MapplsModule,
  ],
  providers: [StationService],
  controllers: [StationController]
})
export class StationModule {}
