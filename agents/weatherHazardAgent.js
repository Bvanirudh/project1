import { SECTOR_CENTER } from "../data/worldState.js";
import { validateHazardAssessment } from "./schemas.js";

const DEFAULT_OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast";
const WEATHER_CACHE_TTL_MS = 120_000;

let weatherCache = {
  key: null,
  fetchedAt: 0,
  data: null
};

export function clearWeatherCache() {
  weatherCache = { key: null, fetchedAt: 0, data: null };
}

function describeWeatherCode(code) {
  if (code >= 95) return "Severe Thunderstorm";
  if (code >= 80) return "Heavy Rain Showers";
  if (code >= 61) return "Moderate to Heavy Rain";
  if (code >= 51) return "Light Drizzle";
  if (code >= 45) return "Dense Fog";
  if (code >= 1) return "Partly Cloudy";
  return "Clear Sky";
}

/**
 * Fetches live weather from Open-Meteo REST API with timeout & safe deterministic fallback.
 */
export async function fetchLiveWeather({
  lat = SECTOR_CENTER.lat,
  lon = SECTOR_CENTER.lon,
  fetchFn = globalThis.fetch
} = {}) {
  const cacheKey = `${lat.toFixed(3)},${lon.toFixed(3)}`;
  if (weatherCache.key === cacheKey && Date.now() - weatherCache.fetchedAt < WEATHER_CACHE_TTL_MS) {
    return weatherCache.data;
  }

  const baseUrl = process.env.OPEN_METEO_BASE_URL || DEFAULT_OPEN_METEO_URL;
  const url = `${baseUrl}?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(
    lon
  )}&current=temperature_2m,precipitation,rain,wind_speed_10m,weather_code,visibility`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 4000);

  try {
    if (typeof fetchFn !== "function") {
      throw new Error("Fetch API unavailable");
    }
    const res = await fetchFn(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal
    });
    if (!res.ok) {
      throw new Error(`Open-Meteo HTTP ${res.status}`);
    }
    const json = await res.json();
    const cur = json?.current || {};
    const weatherCode = Number.isFinite(Number(cur.weather_code)) ? Number(cur.weather_code) : 2;
    const summary = {
      source: "open-meteo",
      lat,
      lon,
      observedAt: cur.time || new Date().toISOString(),
      temperatureC: Number.isFinite(Number(cur.temperature_2m)) ? Number(cur.temperature_2m) : 24.5,
      precipitationMm: Number.isFinite(Number(cur.precipitation)) ? Number(cur.precipitation) : 0,
      windKmh: Number.isFinite(Number(cur.wind_speed_10m)) ? Number(cur.wind_speed_10m) : 14,
      visibilityM: Number.isFinite(Number(cur.visibility)) ? Number(cur.visibility) : 10000,
      weatherCode,
      condition: describeWeatherCode(weatherCode)
    };
    weatherCache = { key: cacheKey, fetchedAt: Date.now(), data: summary };
    return summary;
  } catch (err) {
    return {
      source: "simulation-fallback",
      lat,
      lon,
      observedAt: new Date().toISOString(),
      temperatureC: 26.2,
      precipitationMm: 2.4,
      windKmh: 18.5,
      visibilityM: 8500,
      weatherCode: 61,
      condition: "Simulated Coastal Squall",
      fallbackReason: err?.message || "Open-Meteo unreachable"
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Agent 1: Weather & Hazard Monitor Agent
 * Evaluates live/simulated weather severity and marks hazardous or blocked road corridors.
 */
export async function runWeatherHazardAgent(worldState, { fetchFn } = {}) {
  const liveWeather = await fetchLiveWeather({
    lat: worldState.sector.lat,
    lon: worldState.sector.lon,
    fetchFn
  });

  const activeScenarios = new Set(worldState.activeScenarios || []);
  const weatherSummary = { ...liveWeather };

  if (activeScenarios.has("flash_flood")) {
    weatherSummary.precipitationMm = Math.max(weatherSummary.precipitationMm, 72.5);
    weatherSummary.windKmh = Math.max(weatherSummary.windKmh, 54.0);
    weatherSummary.visibilityM = Math.min(weatherSummary.visibilityM, 1100);
    weatherSummary.condition = "Flash Flood Emergency (Scenario Override)";
    weatherSummary.scenarioOverride = true;
  }

  const hazardousCorridors = [];
  const blockedCorridors = [];

  for (const corridor of worldState.corridors) {
    let status = "open";
    let reason = null;

    if (corridor.manualBlocked) {
      status = "blocked";
      reason = "Operator manual corridor closure";
    } else if (
      activeScenarios.has("highway_blockage") &&
      (corridor.id === "CORR-HWY-1" || corridor.id === "CORR-HWY-5")
    ) {
      status = "blocked";
      reason = "Highway structural blockage & debris";
    } else if (activeScenarios.has("flash_flood")) {
      if (corridor.floodSusceptibility === "high") {
        status = "blocked";
        reason = "Flash flood inundation (>1.2m water depth)";
      } else if (corridor.floodSusceptibility === "medium") {
        status = "hazardous";
        reason = "Standing floodwater & reduced traction";
      }
    } else if (weatherSummary.precipitationMm >= 35) {
      if (corridor.floodSusceptibility === "high") {
        status = "blocked";
        reason = "Severe rainfall corridor flooding";
      } else if (corridor.floodSusceptibility === "medium") {
        status = "hazardous";
        reason = "Heavy rain runoff hazard";
      }
    } else if (weatherSummary.precipitationMm >= 12 || weatherSummary.windKmh >= 55) {
      if (corridor.floodSusceptibility === "high") {
        status = "hazardous";
        reason = "High wind / surface water advisory";
      }
    }

    if (status === "blocked") {
      blockedCorridors.push({
        corridorId: corridor.id,
        name: corridor.name,
        from: corridor.from,
        to: corridor.to,
        reason
      });
    } else if (status === "hazardous") {
      hazardousCorridors.push({
        corridorId: corridor.id,
        name: corridor.name,
        from: corridor.from,
        to: corridor.to,
        reason,
        delayMultiplier: 1.75
      });
    }
  }

  const blockedRatio = blockedCorridors.length / Math.max(1, worldState.corridors.length);
  let sectorRiskLevel = "low";
  if (activeScenarios.has("flash_flood") || blockedRatio >= 0.25 || weatherSummary.precipitationMm >= 40) {
    sectorRiskLevel = "severe";
  } else if (
    activeScenarios.size > 0 ||
    blockedCorridors.length >= 2 ||
    hazardousCorridors.length >= 3 ||
    weatherSummary.windKmh >= 45
  ) {
    sectorRiskLevel = "high";
  } else if (blockedCorridors.length > 0 || hazardousCorridors.length > 0 || weatherSummary.precipitationMm >= 8) {
    sectorRiskLevel = "moderate";
  }

  const zoneHazardScores = worldState.zones.map((zone) => {
    let score = zone.elevation === "low" ? 45 : 20;
    if (zone.severity === "critical") score += 25;
    else if (zone.severity === "high") score += 15;
    if (activeScenarios.has("flash_flood") && zone.elevation === "low") score += 25;
    if (weatherSummary.precipitationMm >= 20) score += 10;
    return {
      zoneId: zone.id,
      name: zone.name,
      hazardScore: Math.min(100, score),
      elevation: zone.elevation
    };
  });

  const handoff = {
    agent: "weather-hazard-monitor",
    timestamp: new Date().toISOString(),
    weatherSummary,
    sectorRiskLevel,
    hazardousCorridors,
    blockedCorridors,
    zoneHazardScores,
    agentNotes: `Evaluated ${worldState.corridors.length} corridors (${blockedCorridors.length} blocked, ${hazardousCorridors.length} hazardous). Sector risk: ${sectorRiskLevel.toUpperCase()}.`
  };

  return validateHazardAssessment(handoff);
}
