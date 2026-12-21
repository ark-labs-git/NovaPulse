import * as Battery from 'expo-battery';
import * as Device from 'expo-device';
import { Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { batteryPercent, type BatteryState, type Reading } from './model';

export function mapBatteryState(state: Battery.BatteryState): BatteryState {
  if (state === Battery.BatteryState.CHARGING) return 'charging';
  if (state === Battery.BatteryState.FULL) return 'full';
  if (state === Battery.BatteryState.UNPLUGGED) return 'unplugged';
  if (state === Battery.BatteryState.NOT_CHARGING) return 'notCharging';
  return 'unknown';
}

export function readStorage(): Pick<Reading, 'free' | 'total'> {
  try {
    const free = Paths.availableDiskSpace;
    const total = Paths.totalDiskSpace;
    return {
      free: Number.isFinite(free) && free >= 0 ? free : null,
      total: Number.isFinite(total) && total > 0 ? total : null
    };
  } catch {
    return { free: null, total: null };
  }
}

export async function readDevice(): Promise<Reading> {
  const [level, state, lowPower] = await Promise.allSettled([
    Battery.getBatteryLevelAsync(),
    Battery.getBatteryStateAsync(),
    Battery.isLowPowerModeEnabledAsync()
  ]);
  const os = [Device.osName || Platform.OS, Device.osVersion].filter(Boolean).join(' ');
  return {
    at: Date.now(),
    model: Device.modelName || Device.brand || null,
    os: os || null,
    memory: typeof Device.totalMemory === 'number' && Device.totalMemory > 0 ? Device.totalMemory : null,
    battery: level.status === 'fulfilled' ? batteryPercent(level.value) : null,
    batteryState: state.status === 'fulfilled' ? mapBatteryState(state.value) : 'unknown',
    lowPower: lowPower.status === 'fulfilled' ? lowPower.value : null,
    ...readStorage()
  };
}
