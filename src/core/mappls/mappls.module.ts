import { Module } from '@nestjs/common';
import { HttpModule } from '@nestjs/axios';
import { ConfigModule } from '@nestjs/config';
import { MapplsController } from './mapple.controller';
import { MapplsService } from './mappls.service';

@Module({
  imports: [
    ConfigModule,
    HttpModule.register({
      timeout: 5000,
      maxRedirects: 5,
    }),
  ],
  controllers: [MapplsController],
  providers: [MapplsService],
  exports: [MapplsService],
})
export class MapplsModule {}