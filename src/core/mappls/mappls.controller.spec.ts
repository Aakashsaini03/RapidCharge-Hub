import { Test, TestingModule } from '@nestjs/testing';
import { MapplsController } from './mapple.controller';

describe('MapplsController', () => {
  let controller: MapplsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [MapplsController],
    }).compile();

    controller = module.get<MapplsController>(MapplsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
