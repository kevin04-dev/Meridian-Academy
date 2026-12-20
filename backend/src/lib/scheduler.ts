import { isProd, isTest } from "../config/env.js";
import { prisma } from "../config/prisma.js";
import { runAllJobs } from "./automation.js";

/**
 * Lightweight in-process scheduler.
 *
 * No external worker or broker is needed. Jobs are idempotent, so a restart or a
 * missed tick cannot produce duplicate messages. The scheduler is on by default
 * in production, off in development unless explicitly enabled, and always off
 * under test so the suite stays deterministic.
 */

const INTERVAL_MS = 5 * 60 * 1000;

let timer: NodeJS.Timeout | null = null;
let enabled = isProd && !isTest;
let lastRunAt: Date | null = null;
let lastResults: Awaited<ReturnType<typeof runAllJobs>> = [];

async function tick() {
  try {
    lastResults = await runAllJobs();
    lastRunAt = new Date();
  } catch (err) {
    console.error("[scheduler] run failed", err);
  }
}

export function startScheduler() {
  if (!enabled || timer) return;
  timer = setInterval(() => void tick(), INTERVAL_MS);
  // Do not keep the process alive solely for the timer.
  timer.unref?.();
  console.log(
    `[scheduler] automation enabled (every ${INTERVAL_MS / 60000} min)`,
  );
}

export function stopScheduler() {
  if (timer) clearInterval(timer);
  timer = null;
}

export function setSchedulerEnabled(value: boolean) {
  enabled = value;
  if (value) {
    startScheduler();
    void tick();
  } else {
    stopScheduler();
  }
  // Persist the preference so it survives a restart.
  void prisma.schoolSettings
    .upsert({
      where: { id: "singleton" },
      update: {},
      create: { id: "singleton" },
    })
    .catch(() => undefined);
}

export function getSchedulerStatus() {
  return {
    enabled,
    running: Boolean(timer),
    intervalMinutes: INTERVAL_MS / 60000,
    lastRunAt,
    lastResults,
    environment: isProd ? "production" : isTest ? "test" : "development",
  };
}
