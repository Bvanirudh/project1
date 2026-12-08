import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createInitialWorldState } from "../data/worldState.js";
import {
  clearWeatherCache,
  runWeatherHazardAgent
} from "../agents/weatherHazardAgent.js";
import { runSupplyDiscoveryAgent } from "../agents/supplyDiscoveryAgent.js";
import { runFleetRouteAgent } from "../agents/fleetRouteAgent.js";
import { runDispatchCoordinatorAgent } from "../agents/dispatchCoordinatorAgent.js";
import {
  SchemaValidationError,
  validateHazardAssessment,
  validateSupplyMatchPlan,
  validateFleetRoutePlan,
  validateDispatchResult
} from "../agents/schemas.js";

const mockClearWeatherFetch = async () => ({
  ok: true,
  json: async () => ({
    current: {
      time: "2026-12-08T08:00",
      temperature_2m: 23.4,
      precipitation: 0.2,
      wind_speed_10m: 12.0,
      weather_code: 1,
      visibility: 10000
    }
  })
});

const mockFailingWeatherFetch = async () => {
  throw new Error("Network offline");
};

describe("Multi-Agent Swarm Handoffs & Fallback Behavior", () => {
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    clearWeatherCache();
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    if (originalKey !== undefined) {
      process.env.GEMINI_API_KEY = originalKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  });

  it("Agent 1 produces a valid HazardAssessment and falls back safely if Open-Meteo fails", async () => {
    const state = createInitialWorldState();
    state.activeScenarios.push("flash_flood");

    const hazard = await runWeatherHazardAgent(state, { fetchFn: mockFailingWeatherFetch });
    validateHazardAssessment(hazard);

    assert.equal(hazard.weatherSummary.source, "simulation-fallback");
    assert.equal(hazard.sectorRiskLevel, "severe");
    assert.ok(hazard.blockedCorridors.length > 0, "Flash flood must block high-risk corridors");
  });

  it("Agent 2 matches warehouse stock to disaster demand and flags shortfalls", async () => {
    const state = createInitialWorldState();
    state.warehouses.forEach((w) => {
      w.inventory.medical_kits = 10;
    });
    const hazard = await runWeatherHazardAgent(state, { fetchFn: mockClearWeatherFetch });
    const supply = runSupplyDiscoveryAgent(state, hazard, {
      focusZoneId: "ZONE-ALPHA",
      priorityItem: "medical_kits"
    });

    validateSupplyMatchPlan(supply);
    assert.ok(supply.allocations.length > 0);
    assert.ok(supply.shortfalls.some((s) => s.item === "medical_kits"));
  });

  it("Agent 3 avoids blocked highway corridors and calculates safe detours", async () => {
    const state = createInitialWorldState();
    state.activeScenarios.push("highway_blockage");

    const hazard = await runWeatherHazardAgent(state, { fetchFn: mockClearWeatherFetch });
    const supply = runSupplyDiscoveryAgent(state, hazard);
    const fleet = runFleetRouteAgent(state, hazard, supply);

    validateFleetRoutePlan(fleet);
    const blockedSet = new Set(hazard.blockedCorridors.map((c) => c.corridorId));
    for (const assignment of fleet.routeAssignments) {
      for (const cid of assignment.corridorIds) {
        assert.equal(blockedSet.has(cid), false, `Assigned route used blocked corridor ${cid}`);
      }
    }
  });

  it("Agent 4 runs end-to-end deterministic fallback when GEMINI_API_KEY is missing or rate-limited", async () => {
    const stateA = createInitialWorldState();
    const resMissingKey = await runDispatchCoordinatorAgent(
      stateA,
      {},
      { fetchFn: mockClearWeatherFetch }
    );
    validateDispatchResult(resMissingKey);
    assert.equal(resMissingKey.aiEngine, "deterministic-fallback");
    assert.ok(resMissingKey.confirmedOrders.length > 0);
    assert.equal(resMissingKey.reasoningLog.length, 4);

    // Simulate 429 rate limit with a mock Gemini client
    process.env.GEMINI_API_KEY = "test-placeholder-key";
    const stateB = createInitialWorldState();
    const rateLimitedClient = {
      models: {
        generateContent: async () => {
          const err = new Error("429 Too Many Requests");
          err.status = 429;
          throw err;
        }
      }
    };
    const resRateLimited = await runDispatchCoordinatorAgent(
      stateB,
      {},
      { fetchFn: mockClearWeatherFetch, geminiClientOverride: rateLimitedClient }
    );
    validateDispatchResult(resRateLimited);
    assert.equal(resRateLimited.aiEngine, "deterministic-fallback");
    assert.match(resRateLimited.fallbackReason, /429/);
  });

  it("Agent 4 uses gemini-2.5-flash response when client succeeds", async () => {
    process.env.GEMINI_API_KEY = "test-placeholder-key";
    const state = createInitialWorldState();
    const mockGeminiClient = {
      models: {
        generateContent: async () => ({
          text: JSON.stringify({
            executiveSummary: "Gemini coordinated 4 high-priority relief convoys.",
            bottleneckResolutions: ["Bypassed low-lying bridges via Elevated SW Viaduct."],
            priorityAction: "Monitor Riverfront Ward medical reserve."
          })
        })
      }
    };

    const result = await runDispatchCoordinatorAgent(
      state,
      { focusZoneId: "ZONE-ALPHA" },
      { fetchFn: mockClearWeatherFetch, geminiClientOverride: mockGeminiClient }
    );
    validateDispatchResult(result);
    assert.equal(result.aiEngine, "gemini-2.5-flash");
    assert.match(result.executiveSummary, /Gemini coordinated/);
  });

  it("Schema validators reject malformed agent handoffs", () => {
    assert.throws(() => validateHazardAssessment({ agent: "wrong" }), SchemaValidationError);
    assert.throws(() => validateSupplyMatchPlan({ agent: "wrong" }), SchemaValidationError);
    assert.throws(() => validateFleetRoutePlan({ agent: "wrong" }), SchemaValidationError);
  });
});
