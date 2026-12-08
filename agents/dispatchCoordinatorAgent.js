import { generateStructuredCoordination } from "./geminiClient.js";
import { runWeatherHazardAgent } from "./weatherHazardAgent.js";
import { runSupplyDiscoveryAgent } from "./supplyDiscoveryAgent.js";
import { runFleetRouteAgent } from "./fleetRouteAgent.js";
import { validateDispatchResult } from "./schemas.js";

function buildDeterministicCoordination({ hazard, supply, fleet, bottlenecks, options }) {
  const resolutions = bottlenecks.map((b) => `${b.type}: ${b.resolution}`);
  if (resolutions.length === 0) {
    resolutions.push("All corridors and warehouse reserves operated within nominal dispatch margins.");
  }

  const focusNote = options.focusZoneId
    ? ` Prioritized operator-flagged sector ${options.focusZoneId}.`
    : "";

  return {
    executiveSummary: `Swarm dispatched ${fleet.routeAssignments.length} convoy route(s) under ${hazard.sectorRiskLevel.toUpperCase()} risk (${hazard.blockedCorridors.length} blocked corridor(s), ${fleet.reroutedCount} detour(s) activated).${focusNote}`,
    bottleneckResolutions: resolutions,
    priorityAction:
      supply.shortfalls.length > 0
        ? `Escalate regional resupply for ${supply.shortfalls[0].item} at ${supply.shortfalls[0].zoneName}.`
        : "Maintain continuous telemetry monitoring across active relief corridors."
  };
}

/**
 * Agent 4: Autonomous Dispatch Coordinator Agent
 * Orchestrates Agents 1 -> 2 -> 3, resolves bottlenecks, confirms relief orders,
 * updates live operational state, and emits a step-by-step agent reasoning log.
 */
export async function runDispatchCoordinatorAgent(
  worldState,
  options = {},
  { fetchFn, geminiClientOverride } = {}
) {
  const cycleNumber = (worldState.cycleCount || 0) + 1;
  const cycleId = `CYCLE-${String(cycleNumber).padStart(4, "0")}`;
  const reasoningLog = [];

  const pushLog = (fromAgent, toAgent, stage, message, payloadSummary = null) => {
    reasoningLog.push({
      id: `${cycleId}-LOG-${reasoningLog.length + 1}`,
      timestamp: new Date().toISOString(),
      cycleId,
      fromAgent,
      toAgent,
      stage,
      message,
      payloadSummary
    });
  };

  // Step 1: Weather & Hazard Monitor Agent
  const hazard = await runWeatherHazardAgent(worldState, { fetchFn });
  pushLog(
    "Weather & Hazard Monitor",
    "Regional Supply Discovery",
    "HAZARD_HANDOFF",
    `${hazard.agentNotes} Weather: ${hazard.weatherSummary.condition} (${hazard.weatherSummary.precipitationMm} mm/h, wind ${hazard.weatherSummary.windKmh} km/h).`,
    {
      sectorRiskLevel: hazard.sectorRiskLevel,
      blockedCount: hazard.blockedCorridors.length,
      hazardousCount: hazard.hazardousCorridors.length
    }
  );

  // Step 2: Regional Supply Discovery Agent
  const supply = runSupplyDiscoveryAgent(worldState, hazard, options);
  pushLog(
    "Regional Supply Discovery",
    "Fleet & Safe Route",
    "SUPPLY_HANDOFF",
    supply.agentNotes,
    {
      allocationsCount: supply.allocations.length,
      shortfallsCount: supply.shortfalls.length
    }
  );

  // Step 3: Fleet & Safe Route Agent
  const fleet = runFleetRouteAgent(worldState, hazard, supply);
  pushLog(
    "Fleet & Safe Route",
    "Autonomous Dispatch Coordinator",
    "FLEET_HANDOFF",
    fleet.agentNotes,
    {
      assignedVehicles: fleet.routeAssignments.length,
      reroutedCount: fleet.reroutedCount,
      unreachableCount: fleet.unreachableZones.length
    }
  );

  // Identify bottlenecks resolved across handoffs
  const bottlenecks = [];
  if (fleet.reroutedCount > 0) {
    bottlenecks.push({
      type: "CORRIDOR_DETOUR",
      detail: `${fleet.reroutedCount} convoy route(s) encountered blocked/flooded primary links.`,
      resolution: "Rerouted convoys onto elevated bypass viaducts via Dijkstra safe-pathing."
    });
  }
  if (supply.shortfalls.length > 0) {
    const first = supply.shortfalls[0];
    bottlenecks.push({
      type: "SUPPLY_SHORTFALL",
      detail: `${supply.shortfalls.length} item shortfall(s) detected (e.g., ${first.unmetQuantity} ${first.item} at ${first.zoneId}).`,
      resolution: "Split fulfillment across secondary depots and flagged urgent regional replenishment."
    });
  }
  if (fleet.routeAssignments.some((r) => r.loadSplit)) {
    bottlenecks.push({
      type: "PAYLOAD_CAP",
      detail: "Allocation weight exceeded single-vehicle payload capacity.",
      resolution: "Capped trip payload to vehicle maxPayloadKg and queued remaining units."
    });
  }
  if (fleet.unreachableZones.length > 0) {
    bottlenecks.push({
      type: "ISOLATED_CORRIDOR",
      detail: `${fleet.unreachableZones.length} route link(s) blocked from all surface corridors.`,
      resolution: "Flagged zone for helicopter/airdrop contingency or debris clearance priority."
    });
  }

  // Step 4: Gemini 2.5 Flash synthesis (with deterministic fallback)
  const coordinationPrompt = [
    "You are the Autonomous Dispatch Coordinator Agent for an emergency logistics swarm.",
    "Synthesize a concise tactical summary from these verified agent handoffs.",
    "Return ONLY valid JSON with keys: executiveSummary (string), bottleneckResolutions (string[]), priorityAction (string).",
    JSON.stringify({
      cycleId,
      sectorRiskLevel: hazard.sectorRiskLevel,
      blockedCorridors: hazard.blockedCorridors.map((c) => c.corridorId),
      allocations: supply.allocations.length,
      shortfalls: supply.shortfalls,
      routeAssignments: fleet.routeAssignments.map((r) => ({
        vehicleId: r.vehicleId,
        targetZoneId: r.targetZoneId,
        etaMinutes: r.etaMinutes,
        rerouted: r.rerouted
      })),
      bottlenecks,
      operatorNotes: options.notes || ""
    })
  ].join("\n");

  const aiResponse = await generateStructuredCoordination({
    prompt: coordinationPrompt,
    clientOverride: geminiClientOverride,
    fallbackFactory: () =>
      buildDeterministicCoordination({ hazard, supply, fleet, bottlenecks, options })
  });

  const executiveSummary =
    typeof aiResponse.data?.executiveSummary === "string" && aiResponse.data.executiveSummary.trim()
      ? aiResponse.data.executiveSummary.trim()
      : buildDeterministicCoordination({ hazard, supply, fleet, bottlenecks, options })
          .executiveSummary;

  const bottleneckNotes = Array.isArray(aiResponse.data?.bottleneckResolutions)
    ? aiResponse.data.bottleneckResolutions.map((s) => String(s))
    : bottlenecks.map((b) => b.resolution);

  // Confirm orders and commit state updates
  const confirmedOrders = [];
  const warehouseById = new Map(worldState.warehouses.map((w) => [w.id, w]));
  const zoneById = new Map(worldState.zones.map((z) => [z.id, z]));
  const vehicleById = new Map(worldState.fleet.map((v) => [v.id, v]));

  for (let i = 0; i < fleet.routeAssignments.length; i += 1) {
    const route = fleet.routeAssignments[i];
    const wh = warehouseById.get(route.pickupWarehouseId);
    const zone = zoneById.get(route.targetZoneId);
    const vehicle = vehicleById.get(route.vehicleId);

    if (wh && zone && vehicle) {
      for (const [item, qty] of Object.entries(route.cargo)) {
        const deliverable = Math.min(qty, wh.inventory[item] || 0);
        if (deliverable > 0) {
          wh.inventory[item] -= deliverable;
          zone.demand[item] = Math.max(0, (zone.demand[item] || 0) - deliverable);
        }
      }

      vehicle.status = route.rerouted ? "rerouted_en_route" : "dispatched";
      vehicle.currentNode = route.targetZoneId;
      vehicle.gps = { lat: zone.lat, lon: zone.lon };
      vehicle.fuelPct = Math.max(15, Math.round(vehicle.fuelPct - route.distanceKm * 0.45));
      vehicle.assignedRoute = route.corridorIds;
    }

    confirmedOrders.push({
      orderId: `ORD-${cycleNumber}-${String(i + 1).padStart(2, "0")}`,
      vehicleId: route.vehicleId,
      callsign: route.callsign,
      fromWarehouse: route.pickupWarehouseId,
      toZone: route.targetZoneId,
      cargo: route.cargo,
      cargoWeightKg: route.cargoWeightKg,
      pathNodes: route.pathNodes,
      corridorIds: route.corridorIds,
      etaMinutes: route.etaMinutes,
      rerouted: route.rerouted,
      status: "CONFIRMED"
    });
  }

  // Update corridor statuses on worldState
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

  worldState.cycleCount = cycleNumber;
  worldState.lastWeather = hazard.weatherSummary;
  worldState.recentOrders = [...confirmedOrders, ...(worldState.recentOrders || [])].slice(0, 20);

  pushLog(
    "Autonomous Dispatch Coordinator",
    "Command Center",
    "DISPATCH_CONFIRMED",
    `${executiveSummary} [Engine: ${aiResponse.engine}]`,
    {
      confirmedOrders: confirmedOrders.length,
      aiEngine: aiResponse.engine,
      fallbackReason: aiResponse.fallbackReason
    }
  );

  worldState.agentLogs = [...[...reasoningLog].reverse(), ...(worldState.agentLogs || [])].slice(0, 60);

  const result = {
    cycleId,
    timestamp: new Date().toISOString(),
    aiEngine: aiResponse.engine,
    fallbackReason: aiResponse.fallbackReason,
    executiveSummary,
    priorityAction:
      typeof aiResponse.data?.priorityAction === "string"
        ? aiResponse.data.priorityAction
        : "Monitor corridor telemetry.",
    handoffs: {
      hazard,
      supply,
      fleet
    },
    confirmedOrders,
    bottlenecksResolved: bottleneckNotes,
    reasoningLog
  };

  return validateDispatchResult(result);
}
