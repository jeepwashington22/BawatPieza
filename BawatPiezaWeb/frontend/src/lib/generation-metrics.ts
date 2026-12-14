type NullableMetric = number | string | null;

export type GenerationDayTotals = {
  rollupPiezoWh: number;
  rollupDynamoWh: number;
  rollupFootsteps: number;
  eventPiezoWh: number;
  eventDynamoWh: number;
  eventFootsteps: number;
};

export type KineticGenerationLog = {
  energy_j: NullableMetric;
  piezo_power_mw: NullableMetric;
  duration_ms: NullableMetric;
};

function toFiniteNumber(value: NullableMetric): number | null {
  if (value === null) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function createGenerationDayTotals(): GenerationDayTotals {
  return {
    rollupPiezoWh: 0,
    rollupDynamoWh: 0,
    rollupFootsteps: 0,
    eventPiezoWh: 0,
    eventDynamoWh: 0,
    eventFootsteps: 0,
  };
}

export function addKineticGenerationLog(
  totals: GenerationDayTotals,
  log: KineticGenerationLog,
): void {
  totals.eventFootsteps += 1;

  const energyJ = toFiniteNumber(log.energy_j);
  if (energyJ !== null && energyJ > 0 && energyJ <= 6) {
    totals.eventDynamoWh += energyJ / 3600;
  }

  const piezoPowerMw = toFiniteNumber(log.piezo_power_mw);
  const durationMs = toFiniteNumber(log.duration_ms);
  if (
    piezoPowerMw !== null &&
    piezoPowerMw >= 0.3 &&
    piezoPowerMw <= 2 &&
    durationMs !== null &&
    durationMs > 0
  ) {
    totals.eventPiezoWh += (piezoPowerMw * durationMs) / 3_600_000_000;
  }
}

export function reconcileGenerationDay(totals: GenerationDayTotals) {
  return {
    piezoWh: Math.max(totals.rollupPiezoWh, totals.eventPiezoWh),
    dynamoWh: Math.max(totals.rollupDynamoWh, totals.eventDynamoWh),
    footsteps: Math.max(totals.rollupFootsteps, totals.eventFootsteps),
  };
}

export function formatGenerationWh(value: number | null | undefined): string {
  return (value ?? 0).toLocaleString("en-US", {
    minimumFractionDigits: 6,
    maximumFractionDigits: 12,
  });
}
