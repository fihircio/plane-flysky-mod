import { WeatherPresetId } from './types';

export interface WeatherPreset {
  id: WeatherPresetId;
  label: string;
  skyColor: string;
  fogColor: string;
  fogDensity: number;
  sunColor: string;
  sunIntensity: number;
  sunOffset: { x: number; y: number; z: number };
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  exposure: number;
  cloudColor: string;
  cloudOpacity: number;
  thermalMultiplier: number;
}

export const WEATHER_ORDER: WeatherPresetId[] = ['clear', 'overcast', 'golden'];

export const WEATHER_PRESETS: Record<WeatherPresetId, WeatherPreset> = {
  clear: {
    id: 'clear',
    label: 'Clear Skies',
    skyColor: '#7AC5F0',
    fogColor: '#9AD4F2',
    fogDensity: 0.00072,
    sunColor: '#FFF5E0',
    sunIntensity: 2.05,
    sunOffset: { x: 120, y: 210, z: 100 },
    hemiSkyColor: '#9CE0FF',
    hemiGroundColor: '#5C8244',
    hemiIntensity: 0.85,
    exposure: 1.08,
    cloudColor: '#FFFFFF',
    cloudOpacity: 0.72,
    thermalMultiplier: 1.0,
  },
  overcast: {
    id: 'overcast',
    label: 'Light Overcast',
    skyColor: '#B4CAD8',
    fogColor: '#C5D6E0',
    fogDensity: 0.00105,
    sunColor: '#E2E8F0',
    sunIntensity: 1.12,
    sunOffset: { x: 90, y: 225, z: 75 },
    hemiSkyColor: '#DAE6EE',
    hemiGroundColor: '#617756',
    hemiIntensity: 1.08,
    exposure: 1.0,
    cloudColor: '#E2E8F0',
    cloudOpacity: 0.92,
    thermalMultiplier: 0.42,
  },
  golden: {
    id: 'golden',
    label: 'Golden Hour',
    skyColor: '#E89B6C',
    fogColor: '#F3B882',
    fogDensity: 0.00088,
    sunColor: '#FF9B42',
    sunIntensity: 1.95,
    sunOffset: { x: -240, y: 46, z: -165 },
    hemiSkyColor: '#F7BA8A',
    hemiGroundColor: '#4B5B3B',
    hemiIntensity: 0.76,
    exposure: 1.12,
    cloudColor: '#FDE6C4',
    cloudOpacity: 0.80,
    thermalMultiplier: 0.65,
  },
};

export function getWeatherPreset(id: WeatherPresetId): WeatherPreset {
  return WEATHER_PRESETS[id] ?? WEATHER_PRESETS.clear;
}

export function cycleWeatherPreset(current: WeatherPresetId): WeatherPresetId {
  const idx = WEATHER_ORDER.indexOf(current);
  return WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
}
