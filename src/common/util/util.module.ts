import { Module } from '@nestjs/common';
import { UtilsService } from './util.service';
import { ConfigModule } from '@nestjs/config';
import { CacheModule } from '@nestjs/cache-manager';
import { User } from 'src/apis/users/entities/users.entity';
import { TypeOrmModule } from '@nestjs/typeorm';

@Module({
 imports: [
    TypeOrmModule.forFeature([User]), // <-- Provides UserRepository to UtilsService
    CacheModule.register(),
    ConfigModule,
  ],
 providers: [UtilsService],
  exports: [UtilsService],
})
export class UtilsModule {}
