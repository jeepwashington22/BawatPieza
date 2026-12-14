"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabaseClient";
import {
  addKineticGenerationLog,
  createGenerationDayTotals,
  reconcileGenerationDay,
} from "@/lib/generation-metrics";
import type { GenerationDayTotals } from "@/lib/generation-metrics";

type GenerationData = {
  generationWh: number | null;
  piezoWh: number | null;
  dynamoWh: number | null;
  estimatedFootsteps: number | null;
  voltageV: number | null;
  hasEnergyData: boolean;
  sensorError: string | null;
};

type GenerationStatus =
  | "loading"
  | "ready"
  | "unauthenticated"
  | "no-hub"
  | "not-found"
  | "error";

type GenerationMetrics = {
  status: GenerationStatus;
  data: GenerationData | null;
  error: string | null;
};

type EnergyLog = {
  hub_id: string;
  log_date: string;
  daily_est_footsteps: number | string | null;
  daily_total_piezo_wh: number | string | null;
  daily_total_dynamo_wh: number | string | null;
};

type KineticLog = {
  hub_id: string;
  created_at: string;
  energy_j: number | string | null;
  piezo_power_mw: number | string | null;
  duration_ms: number | string | null;
};

type SensorReading = {
  avg_v: number | string | null;
};

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const manilaDateFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function readPublicNumber(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== "number" && typeof value !== "string") return 0;
  return toNumber(value) ?? 0;
}

function dateKey(date: Date): string {
  const parts = manilaDateFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error("Could not determine the Manila calendar date.");
  }
  return `${year}-${month}-${day}`;
}

function addCalendarDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function manilaDayStart(value: string): string {
  return new Date(`${value}T00:00:00+08:00`).toISOString();
}

export function useGenerationMetrics(
  days: number,
  deploymentSlug?: string,
): GenerationMetrics {
  const [result, setResult] = useState<GenerationMetrics>({
    status: "loading",
    data: null,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
    if (deploymentSlug) {
      const update = (next: GenerationMetrics) => {
        if (!cancelled) setResult(next);
      };

      update({ status: "loading", data: null, error: null });
      void (async () => {
        try {
          const { data, error } = await supabase.rpc(
            "get_public_hub_generation_metrics_by_slug",
            { p_deployment_slug: deploymentSlug, p_days: days },
          );
          if (error) throw error;
          if (data === null) {
            update({ status: "not-found", data: null, error: null });
            return;
          }
          if (typeof data !== "object" || Array.isArray(data)) {
            throw new Error("The public hub returned an invalid metrics response.");
          }

          const record = data as Record<string, unknown>;
          update({
            status: "ready",
            error: null,
            data: {
              generationWh: readPublicNumber(record, "generated_wh"),
              piezoWh: readPublicNumber(record, "piezo_wh"),
              dynamoWh: readPublicNumber(record, "dynamo_wh"),
              estimatedFootsteps: readPublicNumber(record, "estimated_footsteps"),
              voltageV: readPublicNumber(record, "voltage_v"),
              hasEnergyData:
                Array.isArray(record.daily) && record.daily.length > 0,
              sensorError: null,
            },
          });
        } catch (error) {
          console.error("[generation] failed to load public hub metrics", error);
          update({
            status: "error",
            data: null,
            error: "Generation data could not be loaded. Please try again.",
          });
        }
      })();

      return () => {
        cancelled = true;
      };
    }

    let requestId = 0;
    const load = async (authSession?: Session | null) => {
      const currentRequestId = ++requestId;
      const update = (next: GenerationMetrics) => {
        if (!cancelled && currentRequestId === requestId) setResult(next);
      };

      update({ status: "loading", data: null, error: null });

      try {
        let session = authSession;
        if (authSession === undefined) {
          const { data: sessionData, error: sessionError } =
            await supabase.auth.getSession();
          if (sessionError) throw sessionError;
          session = sessionData.session;
        }
        if (!session) {
          update({ status: "unauthenticated", data: null, error: null });
          return;
        }

        const { data: pairings, error: pairingError } = await supabase
          .from("device_pairings")
          .select("hub_id")
          .limit(100);
        if (pairingError) throw pairingError;

        const hubIds = [
          ...new Set(
            (pairings ?? [])
              .map((pairing) => pairing.hub_id)
              .filter((hubId): hubId is string => Boolean(hubId)),
          ),
        ];

        if (hubIds.length === 0) {
          update({ status: "no-hub", data: null, error: null });
          return;
        }

        const endDate = dateKey(new Date());
        const startDate = addCalendarDays(endDate, -(days - 1));

        const [energyResult, sensorResult] = await Promise.all([
          supabase
            .from("system_energy_logs")
            .select("hub_id,log_date,daily_est_footsteps,daily_total_piezo_wh,daily_total_dynamo_wh")
            .in("hub_id", hubIds)
            .gte("log_date", startDate)
            .lte("log_date", endDate),
          supabase
            .from("kinetic_logs")
            .select("avg_v")
            .in("hub_id", hubIds)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle(),
        ]);

        if (energyResult.error) throw energyResult.error;
        if (sensorResult.error) {
          console.error(
            "[generation] failed to load the latest sensor reading",
            sensorResult.error,
          );
        }

        const energyLogs = (energyResult.data ?? []) as EnergyLog[];
        const latestReading = sensorResult.data as SensorReading | null;
        const totalsByHubDay = new Map<string, GenerationDayTotals>();
        const getTotals = (hubId: string, logDate: string) => {
          const key = `${hubId}\u0000${logDate}`;
          let totals = totalsByHubDay.get(key);
          if (!totals) {
            totals = createGenerationDayTotals();
            totalsByHubDay.set(key, totals);
          }
          return totals;
        };

        for (const row of energyLogs) {
          const totals = getTotals(row.hub_id, row.log_date);
          totals.rollupPiezoWh += toNumber(row.daily_total_piezo_wh) ?? 0;
          totals.rollupDynamoWh += toNumber(row.daily_total_dynamo_wh) ?? 0;
          totals.rollupFootsteps += toNumber(row.daily_est_footsteps) ?? 0;
        }

        const kineticStart = manilaDayStart(startDate);
        const kineticEnd = manilaDayStart(addCalendarDays(endDate, 1));
        const pageSize = 1000;
        let offset = 0;
        while (true) {
          const { data: kineticPage, error: kineticError } = await supabase
            .from("kinetic_logs")
            .select("hub_id,created_at,energy_j,piezo_power_mw,duration_ms")
            .in("hub_id", hubIds)
            .gte("created_at", kineticStart)
            .lt("created_at", kineticEnd)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(offset, offset + pageSize - 1);
          if (kineticError) throw kineticError;

          const kineticLogs = (kineticPage ?? []) as KineticLog[];
          for (const row of kineticLogs) {
            const logDate = dateKey(new Date(row.created_at));
            const totals = getTotals(row.hub_id, logDate);
            addKineticGenerationLog(totals, row);
          }

          if (kineticLogs.length < pageSize) break;
          offset += pageSize;
        }

        let piezoWh = 0;
        let dynamoWh = 0;
        let estimatedFootsteps = 0;
        for (const totals of totalsByHubDay.values()) {
          const daily = reconcileGenerationDay(totals);
          piezoWh += daily.piezoWh;
          dynamoWh += daily.dynamoWh;
          estimatedFootsteps += daily.footsteps;
        }
        const generationWh = piezoWh + dynamoWh;
        const hasEnergyData = totalsByHubDay.size > 0;

        update({
          status: "ready",
          error: null,
          data: {
            generationWh: hasEnergyData ? generationWh : null,
            piezoWh: hasEnergyData ? piezoWh : null,
            dynamoWh: hasEnergyData ? dynamoWh : null,
            estimatedFootsteps: hasEnergyData ? estimatedFootsteps : null,
            voltageV: sensorResult.error
              ? null
              : toNumber(latestReading?.avg_v),
            hasEnergyData,
            sensorError: sensorResult.error
              ? "Latest sensor readings are unavailable."
              : null,
          },
        });
      } catch (error) {
        console.error("[generation] failed to load database metrics", error);
        update({
          status: "error",
          data: null,
          error: "Generation data could not be loaded. Please try again.",
        });
      }
    };

    void load();
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event !== "INITIAL_SESSION") void load(session);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [days, deploymentSlug]);

  return result;
}
