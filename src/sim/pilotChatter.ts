import { GliderTelemetry, PilotChatterMessage, PilotChatterType, PlayerId } from './types';

export const CHATTER_PHRASES: Record<PilotChatterType, string[]> = {
  battery_low: [
    'Battery low',
    'Battery low, twenty percent remaining',
    'Low battery, prepare for landing',
  ],
  battery_critical: [
    'Battery critical, land now!',
    'Battery critical, voltage cut imminent!',
  ],
  thermal_hit: [
    'Thermal hit',
    'Thermal hit! Centering the lift core',
    'Good thermal, steady climb!',
  ],
  nice_landing: [
    'Nice landing',
    'Nice landing, right on the runway!',
    'Smooth touchdown, three-pointer!',
  ],
  ridge_lift: [
    'Ridge lift solid, riding the slope',
    'Working the ridge, clean dynamic lift',
  ],
  sink_sink: [
    'Heavy sink, speed up!',
    'Sink rate, push nose down!',
  ],
  stall_warning: [
    'Stall warning, relax elevator!',
    'AoA high, recover airspeed!',
  ],
  altitude_high: [
    'Altitude one hundred meters, great sightline!',
    'Two hundred meters, high altitude soaring!',
  ],
  dogfight_hit: [
    'Good hit, bandit smoking!',
    'Direct hit on target!',
  ],
  dogfight_splash: [
    'Splash one bandit, target down!',
    'Fox two kill confirmed!',
  ],
  crash_warning: [
    'Airframe down, cut throttle!',
    'Hard touchdown, check airframe!',
  ],
};

export const CHATTER_PRIORITIES: Record<PilotChatterType, number> = {
  battery_critical: 3,
  crash_warning: 3,
  stall_warning: 3,
  battery_low: 2,
  nice_landing: 2,
  dogfight_splash: 2,
  dogfight_hit: 1,
  thermal_hit: 1,
  ridge_lift: 1,
  sink_sink: 1,
  altitude_high: 1,
};

const CATEGORY_COOLDOWNS: Record<PilotChatterType, number> = {
  battery_low: 9999, // once per battery charge cycle
  battery_critical: 9999,
  thermal_hit: 22.0,
  nice_landing: 9999, // once per landing, resets on takeoff
  ridge_lift: 28.0,
  sink_sink: 16.0,
  stall_warning: 10.0,
  altitude_high: 9999, // once per milestone crossing
  dogfight_hit: 5.5,
  dogfight_splash: 4.0,
  crash_warning: 12.0,
};

const GLOBAL_CHATTER_SPACING_SEC = 3.2;

interface PlayerTrackerState {
  prevBatteryPct: number;
  prevAltitudeM: number;
  prevScore: number;
  prevKills: number;
  prevLandedSafely: boolean;
  prevCrashed: boolean;
  prevAglM: number;
  airborneTimeSec: number;
  sinkTimerSec: number;
  hit100m: boolean;
  hit200m: boolean;
  warnedLowBattery: boolean;
  warnedCritBattery: boolean;
  landedAck: boolean;
  categoryTimers: Record<PilotChatterType, number>;
}

function createDefaultTracker(): PlayerTrackerState {
  return {
    prevBatteryPct: 100,
    prevAltitudeM: 0,
    prevScore: 0,
    prevKills: 0,
    prevLandedSafely: false,
    prevCrashed: false,
    prevAglM: 0,
    airborneTimeSec: 0,
    sinkTimerSec: 0,
    hit100m: false,
    hit200m: false,
    warnedLowBattery: false,
    warnedCritBattery: false,
    landedAck: false,
    categoryTimers: {
      battery_low: 0,
      battery_critical: 0,
      thermal_hit: 0,
      nice_landing: 0,
      ridge_lift: 0,
      sink_sink: 0,
      stall_warning: 0,
      altitude_high: 0,
      dogfight_hit: 0,
      dogfight_splash: 0,
      crash_warning: 0,
    },
  };
}

export class PilotChatterDetector {
  private p1Tracker = createDefaultTracker();
  private p2Tracker = createDefaultTracker();
  private globalCooldownSec = 0;
  private messageCounter = 0;

  public reset(): void {
    this.p1Tracker = createDefaultTracker();
    this.p2Tracker = createDefaultTracker();
    this.globalCooldownSec = 0;
  }

  public update(
    dt: number,
    p1: GliderTelemetry | null,
    p2: GliderTelemetry | null
  ): PilotChatterMessage | null {
    this.globalCooldownSec = Math.max(0, this.globalCooldownSec - dt);

    // Tick category timers
    this.tickTrackerTimers(this.p1Tracker, dt);
    this.tickTrackerTimers(this.p2Tracker, dt);

    // Evaluate P1 first
    let candidate: { type: PilotChatterType; playerId: PlayerId; phrase?: string } | null = null;
    if (p1) {
      const p1Event = this.evaluateTelemetry(p1, this.p1Tracker, dt);
      if (p1Event) {
        candidate = { ...p1Event, playerId: 1 };
      }
    }

    // Evaluate P2 if no critical event on P1
    if (p2) {
      const p2Event = this.evaluateTelemetry(p2, this.p2Tracker, dt);
      if (p2Event) {
        if (!candidate || CHATTER_PRIORITIES[p2Event.type] > CHATTER_PRIORITIES[candidate.type]) {
          candidate = { ...p2Event, playerId: 2 };
        }
      }
    }

    if (!candidate) return null;

    // Check global spacing unless it's a critical emergency (priority 3)
    const priority = CHATTER_PRIORITIES[candidate.type];
    if (this.globalCooldownSec > 0 && priority < 3) {
      return null;
    }

    // Trigger phrase
    const phrase = candidate.phrase || this.pickPhrase(candidate.type);
    const callsign =
      candidate.playerId === 1
        ? (p1?.team === 'red' ? 'RED BANDIT' : 'PILOT 1')
        : (p2?.team === 'red' ? 'RED BANDIT' : 'PILOT 2');

    this.globalCooldownSec = GLOBAL_CHATTER_SPACING_SEC;
    const tracker = candidate.playerId === 1 ? this.p1Tracker : this.p2Tracker;
    tracker.categoryTimers[candidate.type] = CATEGORY_COOLDOWNS[candidate.type];

    this.messageCounter++;
    return {
      id: `chatter-${Date.now()}-${this.messageCounter}`,
      playerId: candidate.playerId,
      callsign,
      type: candidate.type,
      phrase,
      timestamp: Date.now(),
    };
  }

  private tickTrackerTimers(t: PlayerTrackerState, dt: number): void {
    (Object.keys(t.categoryTimers) as PilotChatterType[]).forEach((k) => {
      t.categoryTimers[k] = Math.max(0, t.categoryTimers[k] - dt);
    });
  }

  private pickPhrase(type: PilotChatterType): string {
    const list = CHATTER_PHRASES[type];
    if (!list || list.length === 0) return type.replace(/_/g, ' ');
    const idx = Math.floor(Math.random() * list.length);
    return list[idx];
  }

  private evaluateTelemetry(
    t: GliderTelemetry,
    tracker: PlayerTrackerState,
    dt: number
  ): { type: PilotChatterType; phrase?: string } | null {
    // 1. Crash event (highest priority)
    if (t.crashed && !tracker.prevCrashed) {
      tracker.prevCrashed = true;
      tracker.airborneTimeSec = 0;
      if (tracker.categoryTimers.crash_warning <= 0) {
        return { type: 'crash_warning' };
      }
    }
    tracker.prevCrashed = t.crashed;

    // If currently crashed or inactive, don't generate airborne events
    if (t.crashed) {
      return null;
    }

    // Accumulate airborne time
    const isAirborne = t.aglM > 1.2 && !t.landedSafely;
    if (isAirborne) {
      tracker.airborneTimeSec += dt;
      tracker.landedAck = false; // reset landing acknowledge once airborne
    }

    // Reset battery warnings if battery was recharged / respawned
    if (t.batteryPct > 40 && tracker.warnedLowBattery) {
      tracker.warnedLowBattery = false;
      tracker.warnedCritBattery = false;
    }

    // 2. Critical Battery (<= 10%)
    if (t.batteryPct <= 10 && tracker.prevBatteryPct > 10 && !tracker.warnedCritBattery) {
      tracker.warnedCritBattery = true;
      tracker.prevBatteryPct = t.batteryPct;
      return { type: 'battery_critical' };
    }

    // 3. Battery Low (<= 20%)
    if (t.batteryPct <= 20 && tracker.prevBatteryPct > 20 && !tracker.warnedLowBattery) {
      tracker.warnedLowBattery = true;
      tracker.prevBatteryPct = t.batteryPct;
      return { type: 'battery_low' };
    }
    tracker.prevBatteryPct = t.batteryPct;

    // 4. Safe Runway Landing (Nice Landing!)
    if (t.landedSafely && t.onRunway && !tracker.prevLandedSafely && !tracker.landedAck) {
      tracker.prevLandedSafely = true;
      tracker.landedAck = true;
      // Only praise landing if the pilot actually completed a flight (> 6s airborne)
      if (tracker.airborneTimeSec >= 6.0 && tracker.categoryTimers.nice_landing <= 0) {
        return { type: 'nice_landing' };
      }
    }
    tracker.prevLandedSafely = t.landedSafely;

    // 5. Stall Warning (high AoA under speed)
    if (t.aoaDeg > 13.8 && t.airspeedMs > 5.0 && isAirborne) {
      if (tracker.categoryTimers.stall_warning <= 0) {
        return { type: 'stall_warning' };
      }
    }

    // 6. Dogfight Kills (Splash Bandit)
    if (t.kills > tracker.prevKills) {
      tracker.prevKills = t.kills;
      if (tracker.categoryTimers.dogfight_splash <= 0) {
        return { type: 'dogfight_splash' };
      }
    }
    tracker.prevKills = t.kills;

    // 7. Dogfight Hits
    if (t.score > tracker.prevScore && t.score - tracker.prevScore === 25) {
      tracker.prevScore = t.score;
      if (tracker.categoryTimers.dogfight_hit <= 0) {
        return { type: 'dogfight_hit' };
      }
    }
    tracker.prevScore = t.score;

    // 8. Thermal Hit
    // Occurs when entering thermal lift with strong climb rate while soaring
    if (
      isAirborne &&
      t.climbRateMs >= 1.8 &&
      (t.inThermal || (t.climbRateMs >= 2.0 && t.throttle <= 0.25))
    ) {
      if (tracker.categoryTimers.thermal_hit <= 0) {
        return { type: 'thermal_hit' };
      }
    }

    // 9. Ridge Lift
    // Strong lift along ridge face outside of thermals with low throttle
    if (
      isAirborne &&
      !t.inThermal &&
      t.climbRateMs >= 1.5 &&
      t.throttle <= 0.2 &&
      t.aglM >= 10 &&
      t.aglM <= 95
    ) {
      if (tracker.categoryTimers.ridge_lift <= 0 && tracker.categoryTimers.thermal_hit <= 8) {
        return { type: 'ridge_lift' };
      }
    }

    // 10. Heavy Sink Warning
    if (isAirborne && t.climbRateMs <= -2.4 && t.aglM > 18) {
      tracker.sinkTimerSec += dt;
      if (tracker.sinkTimerSec >= 0.9 && tracker.categoryTimers.sink_sink <= 0) {
        tracker.sinkTimerSec = 0;
        return { type: 'sink_sink' };
      }
    } else {
      tracker.sinkTimerSec = Math.max(0, tracker.sinkTimerSec - dt * 2);
    }

    // 11. Altitude Milestones (100m, 200m)
    if (t.altitudeM >= 100 && tracker.prevAltitudeM < 100 && !tracker.hit100m) {
      tracker.hit100m = true;
      tracker.prevAltitudeM = t.altitudeM;
      if (tracker.categoryTimers.altitude_high <= 0) {
        return { type: 'altitude_high', phrase: 'Altitude one hundred meters, great sightline!' };
      }
    }
    if (t.altitudeM >= 200 && tracker.prevAltitudeM < 200 && !tracker.hit200m) {
      tracker.hit200m = true;
      tracker.prevAltitudeM = t.altitudeM;
      if (tracker.categoryTimers.altitude_high <= 0) {
        return { type: 'altitude_high', phrase: 'Two hundred meters, high altitude soaring!' };
      }
    }
    tracker.prevAltitudeM = t.altitudeM;

    return null;
  }
}
