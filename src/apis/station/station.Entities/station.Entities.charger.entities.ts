// src/apis/stations/entities/charger.entity.ts
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Station } from './station.Entities.station.entity';

@Entity({ schema: 'OPS', name: 'chargers' })
export class Charger {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'station_id', type: 'int' })
  stationId: number;

  @ManyToOne(() => Station, (station) => station.chargers, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'station_id' })
  station: Station;

  @Column({ name: 'connector_type', type: 'nvarchar', length: 50 })
  connectorType: string; // e.g., 'CCS2', 'Type-2'

  @Column({ name: 'power_kw', type: 'decimal', precision: 6, scale: 2 })
  powerKw: number;

  @Column({ name: 'rate_per_kwh', type: 'decimal', precision: 8, scale: 2 })
  ratePerKwh: number;

  @Column({ type: 'nvarchar', length: 30, default: 'AVAILABLE' })
  status: string; // 'AVAILABLE' | 'OCCUPIED' | 'FAULTED'

  @Column({ name: 'is_online', type: 'bit', default: true })
  isOnline: boolean;
}