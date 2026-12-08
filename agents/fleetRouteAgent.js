import { ITEM_WEIGHT_KG } from "../data/worldState.js";
import { validateFleetRoutePlan } from "./schemas.js";

/**
 * Computes shortest path via Dijkstra between two nodes over the corridor graph.
 */
export function findShortestPath(corridors, startNode, endNode, { blockedSet, hazardMap, ignoreHazards = false }) {
  if (startNode === endNode) {
    return { pathNodes: [startNode], corridorIds: [], etaMinutes: 0, distanceKm: 0, usesHazardous: false };
  }

  const adjacency = new Map();
  for (const edge of corridors) {
    if (!ignoreHazards && blockedSet.has(edge.id)) {
      continue;
    }
    const hazard = hazardMap.get(edge.id);
    const weight =
      !ignoreHazards && hazard
        ? Math.round(edge.baseTimeMin * (hazard.delayMultiplier || 1.75))
        : edge.baseTimeMin;

    if (!adjacency.has(edge.from)) adjacency.set(edge.from, []);
    if (!adjacency.has(edge.to)) adjacency.set(edge.to, []);
    adjacency.get(edge.from).push({ to: edge.to, edge, weight, hazardous: Boolean(hazard) });
    adjacency.get(edge.to).push({ to: edge.from, edge, weight, hazardous: Boolean(hazard) });
  }

  const dist = new Map([[startNode, 0]]);
  const prev = new Map();
  const visited = new Set();
  const queue = [{ node: startNode, cost: 0 }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const current = queue.shift();
    if (visited.has(current.node)) continue;
    visited.add(current.node);

    if (current.node === endNode) break;

    const neighbors = adjacency.get(current.node) || [];
    for (const next of neighbors) {
      if (visited.has(next.to)) continue;
      const alt = current.cost + next.weight;
      if (alt < (dist.get(next.to) ?? Infinity)) {
        dist.set(next.to, alt);
        prev.set(next.to, { from: current.node, edge: next.edge, hazardous: next.hazardous });
        queue.push({ node: next.to, cost: alt });
      }
    }
  }

  if (!dist.has(endNode)) {
    return null;
  }

  const pathNodes = [];
  const corridorIds = [];
  let distanceKm = 0;
  let usesHazardous = false;
  let cursor = endNode;

  while (cursor !== startNode) {
    pathNodes.unshift(cursor);
    const step = prev.get(cursor);
    corridorIds.unshift(step.edge.id);
    distanceKm += step.edge.distanceKm;
    if (step.hazardous) usesHazardous = true;
    cursor = step.from;
  }
  pathNodes.unshift(startNode);

  return {
    pathNodes,
    corridorIds,
    etaMinutes: dist.get(endNode),
    distanceKm,
    usesHazardous
  };
}

function splitAllocationItems(items, maxPayloadKg) {
  const entries = Object.entries(items).filter(([, qty]) => qty > 0);
  const cargo = {};
  let usedWeight = 0;

  for (const [item, qty] of entries) {
    const unitWeight = ITEM_WEIGHT_KG[item];
    const maxUnits = Math.floor((maxPayloadKg - usedWeight) / unitWeight);
    const take = Math.min(qty, Math.max(0, maxUnits));
    if (take > 0) {
      cargo[item] = take;
      usedWeight += take * unitWeight;
    }
  }
  return { cargo, weightKg: usedWeight };
}

/**
 * Agent 3: Fleet & Safe Route Agent
 * Tracks vehicle GPS/fuel/payload and calculates safe alternate routes avoiding blocked/flooded corridors.
 */
export function runFleetRouteAgent(worldState, hazardAssessment, supplyMatchPlan) {
  const blockedSet = new Set(hazardAssessment.blockedCorridors.map((c) => c.corridorId));
  const hazardMap = new Map(hazardAssessment.hazardousCorridors.map((c) => [c.corridorId, c]));

  const availableVehicles = worldState.fleet
    .filter((v) => v.fuelPct >= 20)
    .map((v) => ({ ...v, assigned: false }));

  const routeAssignments = [];
  const unreachableZones = [];
  let reroutedCount = 0;

  for (const alloc of supplyMatchPlan.allocations) {
    const safeDelivery = findShortestPath(worldState.corridors, alloc.warehouseId, alloc.zoneId, {
      blockedSet,
      hazardMap
    });

    if (!safeDelivery) {
      unreachableZones.push({
        zoneId: alloc.zoneId,
        fromWarehouseId: alloc.warehouseId,
        allocationId: alloc.allocationId,
        reason: "No passable corridor path due to blockages/flooding"
      });
      continue;
    }

    const baselineDelivery = findShortestPath(worldState.corridors, alloc.warehouseId, alloc.zoneId, {
      blockedSet,
      hazardMap,
      ignoreHazards: true
    });

    const deliveryRerouted =
      baselineDelivery !== null &&
      safeDelivery.corridorIds.join(",") !== baselineDelivery.corridorIds.join(",");

    // Pick best available vehicle (or fallback to any vehicle if all assigned)
    const candidatePool = availableVehicles.filter((v) => !v.assigned);
    const pool = candidatePool.length > 0 ? candidatePool : availableVehicles;

    let bestChoice = null;
    for (const vehicle of pool) {
      const deadhead = findShortestPath(worldState.corridors, vehicle.currentNode, alloc.warehouseId, {
        blockedSet,
        hazardMap
      });
      if (!deadhead) continue;

      const totalEta = deadhead.etaMinutes + safeDelivery.etaMinutes;
      const capacityFit = vehicle.maxPayloadKg >= alloc.totalWeightKg ? 0 : 15;
      const score = totalEta + capacityFit - vehicle.fuelPct * 0.05;

      if (!bestChoice || score < bestChoice.score) {
        bestChoice = { vehicle, deadhead, score };
      }
    }

    if (!bestChoice) {
      unreachableZones.push({
        zoneId: alloc.zoneId,
        fromWarehouseId: alloc.warehouseId,
        allocationId: alloc.allocationId,
        reason: "No fleet vehicle can safely reach pickup depot"
      });
      continue;
    }

    bestChoice.vehicle.assigned = true;
    const combinedNodes = [
      ...bestChoice.deadhead.pathNodes,
      ...safeDelivery.pathNodes.slice(1)
    ];
    const combinedCorridors = [
      ...bestChoice.deadhead.corridorIds,
      ...safeDelivery.corridorIds
    ];

    const payloadFit =
      alloc.totalWeightKg <= bestChoice.vehicle.maxPayloadKg
        ? { cargo: { ...alloc.items }, weightKg: alloc.totalWeightKg, loadSplit: false }
        : {
            ...splitAllocationItems(alloc.items, bestChoice.vehicle.maxPayloadKg),
            loadSplit: true
          };

    if (deliveryRerouted) {
      reroutedCount += 1;
    }

    routeAssignments.push({
      allocationId: alloc.allocationId,
      vehicleId: bestChoice.vehicle.id,
      callsign: bestChoice.vehicle.callsign,
      originNode: bestChoice.vehicle.currentNode,
      pickupWarehouseId: alloc.warehouseId,
      targetZoneId: alloc.zoneId,
      pathNodes: combinedNodes,
      corridorIds: combinedCorridors,
      etaMinutes: bestChoice.deadhead.etaMinutes + safeDelivery.etaMinutes,
      distanceKm: bestChoice.deadhead.distanceKm + safeDelivery.distanceKm,
      rerouted: deliveryRerouted,
      usesHazardousCorridor: bestChoice.deadhead.usesHazardous || safeDelivery.usesHazardous,
      cargo: payloadFit.cargo,
      cargoWeightKg: payloadFit.weightKg,
      loadSplit: payloadFit.loadSplit
    });
  }

  const vehicleTelemetry = worldState.fleet.map((v) => ({
    vehicleId: v.id,
    callsign: v.callsign,
    currentNode: v.currentNode,
    gps: v.gps,
    fuelPct: v.fuelPct,
    maxPayloadKg: v.maxPayloadKg,
    status: v.status
  }));

  const handoff = {
    agent: "fleet-safe-route",
    timestamp: new Date().toISOString(),
    vehicleTelemetry,
    routeAssignments,
    unreachableZones,
    reroutedCount,
    agentNotes: `Planned ${routeAssignments.length} safe route(s) (${reroutedCount} rerouted around hazards, ${unreachableZones.length} unreachable link(s)).`
  };

  return validateFleetRoutePlan(handoff);
}
