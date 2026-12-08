// src/apis/stations/entities/station.entity.ts
import { Column, CreateDateColumn, Entity, OneToMany, PrimaryGeneratedColumn } from 'typeorm';
import { Charger } from './station.Entities.charger.entities';

@Entity({ schema: 'OPS', name: 'stations' })
export class Station {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'owner_id', type: 'int' })
  ownerId: number;

  @Column({ type: 'nvarchar', length: 150 })
  name: string;

  @Column({ type: 'nvarchar', length: 300 })
  address: string;

  @Column({ type: 'decimal', precision: 10, scale: 7 })
  latitude: number;

  @Column({ type: 'decimal', precision: 10, scale: 7 })
  longitude: number;

  @Column({ name: 'operating_hours', type: 'nvarchar', length: 100, default: '24/7' })
  operatingHours: string;

  @Column({ name: 'is_active', type: 'bit', default: true })
  isActive: boolean;

  @OneToMany(() => Charger, (charger) => charger.station)
  chargers: Charger[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}