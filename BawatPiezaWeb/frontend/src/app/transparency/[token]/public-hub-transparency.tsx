"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, Footprints, Gauge, Zap } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { formatGenerationWh } from "@/lib/generation-metrics";

const DAY_OPTIONS = [7, 14, 30, 90] as const;

type DailyMetric = {
  date: string;
  generationWh: number;
  piezoWh: number;
  dynamoWh: number;
  estimatedFootsteps: number;
};

type PublicMetrics = {
  generatedWh: number;
  piezoWh: number;
  dynamoWh: number;
  estimatedFootsteps: number;
  voltageV: number;
  latestReadingAt: string | null;
  daily: DailyMetric[];
};

type PageState =
  | { status: "loading" }
  | { status: "ready"; data: PublicMetrics }
  | { status: "invalid" }
  | { status: "error" };

function readNumber(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function parseMetrics(value: unknown): PublicMetrics | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const dailyRows = Array.isArray(record.daily) ? record.daily : [];
  const daily = dailyRows.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.date !== "string") return [];
    return [{
      date: row.date,
      generationWh: readNumber(row.generation_wh),
      piezoWh: readNumber(row.piezo_wh),
      dynamoWh: readNumber(row.dynamo_wh),
      estimatedFootsteps: readNumber(row.estimated_footsteps),
    }];
  });

  return {
    generatedWh: readNumber(record.generated_wh),
    piezoWh: readNumber(record.piezo_wh),
    dynamoWh: readNumber(record.dynamo_wh),
    estimatedFootsteps: readNumber(record.estimated_footsteps),
    voltageV: readNumber(record.voltage_v),
    latestReadingAt:
      typeof record.latest_reading_at === "string"
        ? record.latest_reading_at
        : null,
    daily,
  };
}

function formatNumber(value: number, decimals = 0): string {
  return value.toLocaleString(undefined, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export default function PublicHubTransparency({
  token,
  deploymentSlug,
  deploymentLabel,
}: {
  token?: string;
  deploymentSlug?: string;
  deploymentLabel?: string;
}) {
  const [days, setDays] = useState<number>(7);
  const [storedState, setStoredState] = useState<{
    requestKey: string;
    state: PageState;
  }>({
    requestKey: "",
    state: { status: "loading" },
  });
  const identifier = token ?? deploymentSlug ?? "";
  const requestKey = `${token ? "token" : "slug"}:${identifier}:${days}`;
  const pageState: PageState =
    storedState.requestKey === requestKey
      ? storedState.state
      : { status: "loading" };

  useEffect(() => {
    let cancelled = false;

    const loadMetrics = async () => {
      try {
        const { data, error } = token
          ? await supabase.rpc("get_public_hub_generation_metrics", {
              p_token: token,
              p_days: days,
            })
          : await supabase.rpc("get_public_hub_generation_metrics_by_slug", {
              p_deployment_slug: deploymentSlug ?? "",
              p_days: days,
            });
        if (error) throw error;
        if (cancelled) return;

        const metrics = parseMetrics(data);
        setStoredState({
          requestKey,
          state: metrics
            ? { status: "ready", data: metrics }
            : { status: "invalid" },
        });
      } catch (error) {
        console.error("[public-transparency] failed to load hub metrics", error);
        if (!cancelled) {
          setStoredState({ requestKey, state: { status: "error" } });
        }
      }
    };

    void loadMetrics();
    return () => {
      cancelled = true;
    };
  }, [days, deploymentSlug, requestKey, token]);

  return (
    <main className="min-h-screen bg-[#070d18] px-4 py-10 text-white sm:px-6 lg:px-8">
      <div className="mx-auto max-w-5xl">
        <Link
          href="/"
          className="text-sm font-semibold text-orange-300 transition hover:text-orange-200"
        >
          BawatPieza
        </Link>
        <header className="mt-8 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-orange-300">
              Public transparency
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
              {(deploymentLabel ?? deploymentSlug ?? "Hub").replace(/-/g, " ")} generation data
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-300">
              Read-only generation and estimated footstep totals shared by the
              hub owner.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-2">
            <CalendarDays className="ml-1 h-4 w-4 text-orange-300" />
            {DAY_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={days === option}
                onClick={() => setDays(option)}
                className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
                  days === option
                    ? "bg-orange-500 text-white"
                    : "text-slate-300 hover:bg-white/10"
                }`}
              >
                {option}d
              </button>
            ))}
          </div>
        </header>

        {pageState.status === "loading" ? (
          <div
            role="status"
            className="mt-8 rounded-2xl border border-white/10 bg-white/5 p-8 text-sm text-slate-300"
          >
            Loading hub data…
          </div>
        ) : pageState.status === "invalid" ? (
          <div className="mt-8 rounded-2xl border border-amber-300/20 bg-amber-300/5 p-8">
            <h2 className="font-semibold">This public link is unavailable</h2>
            <p className="mt-2 text-sm text-slate-300">
              It may be invalid or revoked by the hub owner.
            </p>
          </div>
        ) : pageState.status === "error" ? (
          <div role="alert" className="mt-8 rounded-2xl border border-red-300/20 bg-red-300/5 p-8">
            <h2 className="font-semibold">Hub data could not be loaded</h2>
            <p className="mt-2 text-sm text-slate-300">
              Check your connection and reload this page.
            </p>
          </div>
        ) : (
          <>
            <section className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <MetricCard
                icon={<Zap className="h-5 w-5" />}
                label={`Combined · ${days} days`}
                value={formatGenerationWh(pageState.data.generatedWh)}
                unit="Wh"
              />
              <MetricCard
                icon={<Zap className="h-5 w-5" />}
                label={`Piezo · ${days} days`}
                value={formatGenerationWh(pageState.data.piezoWh)}
                unit="Wh"
              />
              <MetricCard
                icon={<Zap className="h-5 w-5" />}
                label={`Dynamo · ${days} days`}
                value={formatGenerationWh(pageState.data.dynamoWh)}
                unit="Wh"
              />
              <MetricCard
                icon={<Footprints className="h-5 w-5" />}
                label={`Estimated footsteps · ${days} days`}
                value={formatNumber(pageState.data.estimatedFootsteps)}
                unit="steps"
              />
              <MetricCard
                icon={<Gauge className="h-5 w-5" />}
                label="Latest recorded voltage"
                value={formatNumber(pageState.data.voltageV, 2)}
                unit="V"
              />
            </section>

            <section className="mt-8 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
              <div className="border-b border-white/10 px-5 py-4">
                <h2 className="font-semibold">Daily generation history</h2>
                <p className="mt-1 text-xs text-slate-400">
                  Latest sensor reading:{" "}
                  {pageState.data.latestReadingAt
                    ? new Date(pageState.data.latestReadingAt).toLocaleString()
                    : "No reading recorded"}
                </p>
              </div>
              {pageState.data.daily.length === 0 ? (
                <p className="px-5 py-6 text-sm text-slate-300">
                  No logs in this period. Totals are 0.
                </p>
              ) : (
                <div className="divide-y divide-white/10">
                  {pageState.data.daily.map((row) => (
                    <div
                      key={row.date}
                      className="grid gap-2 px-5 py-4 text-sm sm:grid-cols-2 xl:grid-cols-5"
                    >
                      <span className="text-slate-300">
                        {new Date(`${row.date}T00:00:00`).toLocaleDateString()}
                      </span>
                      <span>Combined: {formatGenerationWh(row.generationWh)} Wh</span>
                      <span>Piezo: {formatGenerationWh(row.piezoWh)} Wh</span>
                      <span>Dynamo: {formatGenerationWh(row.dynamoWh)} Wh</span>
                      <span>
                        {formatNumber(row.estimatedFootsteps)} estimated steps
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
            <p className="mt-5 text-xs text-slate-500">
              This view is limited to the hub shared by this link. No account or
              hub identifier is displayed.
            </p>
          </>
        )}
      </div>
    </main>
  );
}

function MetricCard({
  icon,
  label,
  value,
  unit,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  unit: string;
}) {
  return (
    <article className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <div className="flex items-center gap-2 text-orange-300">{icon}<span className="text-xs font-bold uppercase tracking-wider text-slate-300">{label}</span></div>
      <p className="mt-5 text-3xl font-bold tabular-nums">
        {value}
        <span className="ml-2 text-sm font-medium text-slate-400">{unit}</span>
      </p>
    </article>
  );
}
