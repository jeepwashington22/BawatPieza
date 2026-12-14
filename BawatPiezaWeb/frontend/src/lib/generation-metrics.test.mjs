import assert from "node:assert/strict";
import test from "node:test";
import {
  addKineticGenerationLog,
  createGenerationDayTotals,
  formatGenerationWh,
  reconcileGenerationDay,
} from "./generation-metrics.ts";

test("derives Piezo Wh, Dynamo Wh, and step count from kinetic logs", () => {
  const totals = createGenerationDayTotals();
  addKineticGenerationLog(totals, {
    energy_j: "3.6",
    piezo_power_mw: "1",
    duration_ms: "3600",
  });

  assert.deepEqual(reconcileGenerationDay(totals), {
    piezoWh: 0.000001,
    dynamoWh: 0.001,
    footsteps: 1,
  });
});

test("uses the larger rollup or event total instead of double-counting", () => {
  const totals = {
    ...createGenerationDayTotals(),
    rollupPiezoWh: 0.2,
    rollupDynamoWh: 0.1,
    rollupFootsteps: 12,
    eventPiezoWh: 0.3,
    eventDynamoWh: 0.05,
    eventFootsteps: 10,
  };

  assert.deepEqual(reconcileGenerationDay(totals), {
    piezoWh: 0.3,
    dynamoWh: 0.1,
    footsteps: 12,
  });
});

test("formats sub-nano-Wh generation without rounding it to zero", () => {
  assert.equal(formatGenerationWh(0.000000000083), "0.000000000083");
});
