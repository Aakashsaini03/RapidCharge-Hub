import { Test, TestingModule } from '@nestjs/testing';
import { MapplsService } from './mappls.service';

describe('MapplsService', () => {
  let service: MapplsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [MapplsService],
    }).compile();

    service = module.get<MapplsService>(MapplsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
