
export enum UserRole {
  DRIVER = 'DRIVER',
  STATION_OWNER = 'OWNER',
  ADMIN = 'ADMIN',
}
export enum UserStatus {
  PENDING = 'PENDING',
  ACTIVE = 'ACTIVE',
  SUSPENDED = 'SUSPENDED',
}
export enum ApplicationSettingsEnum {
  PortalUrl = 'PortalUrl',
  ForgotPasswordExpiryTime = 'ForgotPasswordExpiryTime',
  OtpLength = 'OtpLength',
  OtpScreenSessionExpire = 'OtpScreenSessionExpire',
  SupportEmail = "SupportEmail",
  SupportPhone = "SupportPhone",
  CompanyName = "CompanyName",
}

// src/core/mappls/mappls.constants.ts
export const MAPPLS_SEARCH_PRESETS: Record<string, string> = {
  ALL_EV: 'TRNEVC;TRNSPS',        // Both EV Charging & Battery Swapping
  CHARGING: 'TRNEVC',             // Standard & Fast EV Charging Stations
  BATTERY_SWAP: 'TRNSPS',         // Battery Swapping Stations
  AMENITIES: 'FODCOF;FODRST',     // Cafes & Restaurants while charging
};