"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabaseClient";

type GenerationData = {
  generationWh: number | null;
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
  | "error";

type GenerationMetrics = {
  status: GenerationStatus;
  data: GenerationData | null;
  error: string | null;
};

type EnergyLog = {
  daily_est_footsteps: number | string | null;
  daily_total_piezo_wh: number | string | null;
};

type SensorReading = {
  avg_v: number | string | null;
};

function toNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function useGenerationMetrics(days: number): GenerationMetrics {
  const [result, setResult] = useState<GenerationMetrics>({
    status: "loading",
    data: null,
    error: null,
  });

  useEffect(() => {
    let cancelled = false;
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

        const endDate = new Date();
        const startDate = new Date(endDate);
        startDate.setDate(startDate.getDate() - (days - 1));

        const [energyResult, sensorResult] = await Promise.all([
          supabase
            .from("system_energy_logs")
            .select("daily_est_footsteps,daily_total_piezo_wh")
            .in("hub_id", hubIds)
            .gte("log_date", dateKey(startDate))
            .lte("log_date", dateKey(endDate)),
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
        const generationWh = energyLogs.reduce(
          (total, row) => total + (toNumber(row.daily_total_piezo_wh) ?? 0),
          0,
        );
        const estimatedFootsteps = energyLogs.reduce(
          (total, row) => total + (toNumber(row.daily_est_footsteps) ?? 0),
          0,
        );

        update({
          status: "ready",
          error: null,
          data: {
            generationWh: energyLogs.length > 0 ? generationWh : null,
            estimatedFootsteps:
              energyLogs.length > 0 ? estimatedFootsteps : null,
            voltageV: sensorResult.error
              ? null
              : toNumber(latestReading?.avg_v),
            hasEnergyData: energyLogs.length > 0,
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
  }, [days]);

  return result;
}
