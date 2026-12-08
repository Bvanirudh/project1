import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import express from "express";
import { createInitialWorldState, cloneState } from "./data/worldState.js";
import {
  ValidationError,
  validateScenarioPayload,
  validateDispatchPayload,
  validateWeatherQuery
} from "./utils/validation.js";
import {
  fetchLiveWeather,
  runWeatherHazardAgent,
  clearWeatherCache
} from "./agents/weatherHazardAgent.js";
import { runDispatchCoordinatorAgent } from "./agents/dispatchCoordinatorAgent.js";

// Load .env if present (supported natively in Node 20.12+/24 without external packages)
try {
  if (typeof process.loadEnvFile === "function") {
    process.loadEnvFile();
  }
} catch {
  // Missing .env file is expected in production / Cloud Run
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function buildAiModeLabel() {
  return (process.env.GEMINI_API_KEY || "").trim()
    ? "gemini-2.5-flash"
    : "deterministic-fallback";
}

function applyScenarioToState(state, scenario) {
  if (scenario === "reset") {
    clearWeatherCache();
    return createInitialWorldState();
  }

  if (!state.activeScenarios.includes(scenario)) {
    state.activeScenarios.push(scenario);
  }

  if (scenario === "medical_shortage") {
    const north = state.warehouses.find((w) => w.id === "WH-NORTH");
    const east = state.warehouses.find((w) => w.id === "WH-EAST");
    const alpha = state.zones.find((z) => z.id === "ZONE-ALPHA");
    const delta = state.zones.find((z) => z.id === "ZONE-DELTA");

    if (north) north.inventory.medical_kits = Math.min(north.inventory.medical_kits, 18);
    if (east) east.inventory.medical_kits = Math.min(east.inventory.medical_kits, 12);
    if (alpha) {
      alpha.demand.medical_kits += 75;
      alpha.severity = "critical";
    }
    if (delta) {
      delta.demand.medical_kits += 45;
      delta.severity = "critical";
    }
  }

  return state;
}

export function createApp({ initialState = null, fetchFn = globalThis.fetch, geminiClientOverride = null } = {}) {
  const app = express();
  let worldState = initialState ? cloneState(initialState) : createInitialWorldState();

  app.disable("x-powered-by");

  // Security headers
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    next();
  });

  app.use(express.json({ limit: "16kb", strict: true }));

  // Serve static frontend
  app.use(express.static(path.join(__dirname, "public"), { maxAge: "5m" }));

  // Cloud Run health check
  app.get("/health", (req, res) => {
    res.json({
      status: "ok",
      service: "ps02-emergency-logistics-swarm",
      aiMode: buildAiModeLabel(),
      uptimeSeconds: Math.round(process.uptime())
    });
  });

  // Fetch full operational state
  app.get("/api/state", (req, res) => {
    res.json({
      aiMode: buildAiModeLabel(),
      state: worldState
    });
  });

  // Fetch or refresh live Open-Meteo weather
  app.get("/api/weather", async (req, res, next) => {
    try {
      const coords = validateWeatherQuery(req.query);
      const weather = await fetchLiveWeather({
        lat: coords ? coords.lat : worldState.sector.lat,
        lon: coords ? coords.lon : worldState.sector.lon,
        fetchFn
      });
      worldState.lastWeather = weather;
      res.json({ weather });
    } catch (err) {
      next(err);
    }
  });

  // Trigger disaster scenario or toggle manual corridor blockage
  app.post("/api/scenario", async (req, res, next) => {
    try {
      const parsed = validateScenarioPayload(req.body);

      if (parsed.mode === "corridor_toggle") {
        const corridor = worldState.corridors.find((c) => c.id === parsed.corridorId);
        if (!corridor) {
          return res.status(404).json({ error: `Corridor '${parsed.corridorId}' not found.` });
        }
        corridor.manualBlocked = parsed.blocked;
        const hazard = await runWeatherHazardAgent(worldState, { fetchFn });
        syncCorridorStatuses(worldState, hazard);
        worldState.lastWeather = hazard.weatherSummary;
        worldState.agentLogs = [
          {
            id: `OP-${Date.now()}`,
            timestamp: new Date().toISOString(),
            cycleId: `CYCLE-${String(worldState.cycleCount).padStart(4, "0")}`,
            fromAgent: "Command Operator",
            toAgent: "Weather & Hazard Monitor",
            stage: "CORRIDOR_OVERRIDE",
            message: `${corridor.id} (${corridor.name}) manually marked ${
              parsed.blocked ? "BLOCKED" : "OPEN"
            }.`,
            payloadSummary: { corridorId: corridor.id, blocked: parsed.blocked }
          },
          ...worldState.agentLogs
        ].slice(0, 60);

        return res.json({
          message: `Corridor ${corridor.id} updated.`,
          aiMode: buildAiModeLabel(),
          state: worldState
        });
      }

      worldState = applyScenarioToState(worldState, parsed.scenario);

      if (parsed.scenario !== "reset") {
        const hazard = await runWeatherHazardAgent(worldState, { fetchFn });
        syncCorridorStatuses(worldState, hazard);
        worldState.lastWeather = hazard.weatherSummary;
        worldState.agentLogs = [
          {
            id: `SCEN-${Date.now()}`,
            timestamp: new Date().toISOString(),
            cycleId: `CYCLE-${String(worldState.cycleCount).padStart(4, "0")}`,
            fromAgent: "Scenario Simulator",
            toAgent: "Swarm Network",
            stage: "SCENARIO_TRIGGERED",
            message: `Scenario '${parsed.scenario}' activated (intensity ${parsed.intensity}/5). ${hazard.agentNotes}`,
            payloadSummary: {
              scenario: parsed.scenario,
              blockedCorridors: hazard.blockedCorridors.length
            }
          },
          ...worldState.agentLogs
        ].slice(0, 60);
      }

      return res.json({
        message:
          parsed.scenario === "reset"
            ? "Network state reset to nominal baseline."
            : `Scenario '${parsed.scenario}' applied.`,
        aiMode: buildAiModeLabel(),
        state: worldState
      });
    } catch (err) {
      return next(err);
    }
  });

  // Execute 4-agent autonomous swarm dispatch cycle
  app.post("/api/dispatch", async (req, res, next) => {
    try {
      const options = validateDispatchPayload(req.body);
      const dispatchResult = await runDispatchCoordinatorAgent(worldState, options, {
        fetchFn,
        geminiClientOverride
      });
      return res.json({
        aiMode: buildAiModeLabel(),
        dispatchResult,
        state: worldState
      });
    } catch (err) {
      return next(err);
    }
  });

  // 404 handler for unknown API routes
  app.use("/api", (req, res) => {
    res.status(404).json({ error: "API route not found." });
  });

  // Centralized error handler (no stack trace leaks)
  app.use((err, req, res, _next) => {
    if (err instanceof ValidationError) {
      return res.status(400).json({ error: err.message, details: err.details });
    }
    if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
      return res.status(400).json({ error: "Malformed JSON request body." });
    }
    if (err?.type === "entity.too.large") {
      return res.status(413).json({ error: "Request payload exceeds 16kb limit." });
    }
    console.error("[Server Error]", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  });

  return app;
}

function syncCorridorStatuses(worldState, hazard) {
  const blockedMap = new Map(hazard.blockedCorridors.map((c) => [c.corridorId, c.reason]));
  const hazardMap = new Map(hazard.hazardousCorridors.map((c) => [c.corridorId, c.reason]));

  for (const corridor of worldState.corridors) {
    if (blockedMap.has(corridor.id)) {
      corridor.status = "blocked";
      corridor.hazardReason = blockedMap.get(corridor.id);
    } else if (hazardMap.has(corridor.id)) {
      corridor.status = "hazardous";
      corridor.hazardReason = hazardMap.get(corridor.id);
    } else {
      corridor.status = "open";
      corridor.hazardReason = null;
    }
  }
}

// Start server only when executed directly
const isDirectRun =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  const port = Number(process.env.PORT) || 8080;
  const app = createApp();
  app.listen(port, "0.0.0.0", () => {
    console.log(
      `[PS02 Swarm] Emergency Logistics Command Center listening on port ${port} (AI: ${buildAiModeLabel()})`
    );
  });
}
