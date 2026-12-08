import { ITEM_WEIGHT_KG } from "../data/worldState.js";
import { ALLOWED_ITEM_TYPES } from "../utils/validation.js";
import { validateSupplyMatchPlan } from "./schemas.js";

const SEVERITY_PRIORITY = Object.freeze({
  critical: 4,
  high: 3,
  moderate: 2,
  low: 1
});

/**
 * Agent 2: Regional Supply Discovery Agent
 * Scans regional warehouse inventories and matches stock to disaster zone requests.
 */
export function runSupplyDiscoveryAgent(worldState, hazardAssessment, options = {}) {
  const blockedIds = new Set(hazardAssessment.blockedCorridors.map((c) => c.corridorId));
  const hazardScores = new Map(
    hazardAssessment.zoneHazardScores.map((z) => [z.zoneId, z.hazardScore])
  );

  // Track mutable stock copies during planning
  const remainingStock = new Map(
    worldState.warehouses.map((wh) => [wh.id, { ...wh.inventory }])
  );

  // Check how many open corridors connect each warehouse
  const warehouseConnectivity = new Map();
  for (const wh of worldState.warehouses) {
    const openLinks = worldState.corridors.filter(
      (c) => (c.from === wh.id || c.to === wh.id) && !blockedIds.has(c.id)
    ).length;
    warehouseConnectivity.set(wh.id, openLinks);
  }

  // Sort zones by urgency + operator focus override
  const sortedZones = [...worldState.zones].sort((a, b) => {
    const aFocus = options.focusZoneId === a.id ? 10 : 0;
    const bFocus = options.focusZoneId === b.id ? 10 : 0;
    const aScore =
      (SEVERITY_PRIORITY[a.severity] || 1) * 10 +
      (hazardScores.get(a.id) || 0) / 20 +
      aFocus;
    const bScore =
      (SEVERITY_PRIORITY[b.severity] || 1) * 10 +
      (hazardScores.get(b.id) || 0) / 20 +
      bFocus;
    return bScore - aScore;
  });

  const allocations = [];
  const shortfalls = [];
  let allocSeq = 1;

  for (const zone of sortedZones) {
    const itemOrder = [...ALLOWED_ITEM_TYPES];
    if (options.priorityItem && itemOrder.includes(options.priorityItem)) {
      itemOrder.sort((a, b) => (a === options.priorityItem ? -1 : b === options.priorityItem ? 1 : 0));
    }

    // Track remaining demand for this zone
    const pendingDemand = { ...zone.demand };
    const totalPending = itemOrder.reduce((acc, k) => acc + Math.max(0, pendingDemand[k] || 0), 0);
    if (totalPending === 0) continue;

    // Rank warehouses by connectivity and geographic proximity to zone
    const rankedWarehouses = [...worldState.warehouses].sort((a, b) => {
      const aConn = warehouseConnectivity.get(a.id) || 0;
      const bConn = warehouseConnectivity.get(b.id) || 0;
      if ((aConn === 0) !== (bConn === 0)) {
        return bConn - aConn;
      }
      const aDist = Math.hypot(a.x - zone.x, a.y - zone.y);
      const bDist = Math.hypot(b.x - zone.x, b.y - zone.y);
      return aDist - bDist;
    });

    for (const wh of rankedWarehouses) {
      if ((warehouseConnectivity.get(wh.id) || 0) === 0) {
        continue; // Warehouse completely cut off
      }

      const whStock = remainingStock.get(wh.id);
      const bundle = {};
      let bundleUnits = 0;
      let totalWeightKg = 0;

      for (const item of itemOrder) {
        const needed = Math.max(0, pendingDemand[item] || 0);
        const available = Math.max(0, whStock[item] || 0);
        if (needed > 0 && available > 0) {
          const take = Math.min(needed, available);
          bundle[item] = take;
          whStock[item] -= take;
          pendingDemand[item] -= take;
          bundleUnits += take;
          totalWeightKg += take * ITEM_WEIGHT_KG[item];
        }
      }

      if (bundleUnits > 0) {
        allocations.push({
          allocationId: `ALLOC-${String(allocSeq++).padStart(3, "0")}`,
          warehouseId: wh.id,
          warehouseName: wh.name,
          zoneId: zone.id,
          zoneName: zone.name,
          zoneSeverity: zone.severity,
          items: bundle,
          totalWeightKg
        });
      }
    }

    // Record any unmet demand as a shortfall
    for (const item of itemOrder) {
      if ((pendingDemand[item] || 0) > 0) {
        shortfalls.push({
          zoneId: zone.id,
          zoneName: zone.name,
          item,
          unmetQuantity: pendingDemand[item],
          reason: "Regional warehouse stock depleted or isolated"
        });
      }
    }
  }

  const warehouseSnapshots = worldState.warehouses.map((wh) => ({
    warehouseId: wh.id,
    name: wh.name,
    openCorridors: warehouseConnectivity.get(wh.id) || 0,
    availableBefore: { ...wh.inventory },
    projectedAfter: { ...remainingStock.get(wh.id) }
  }));

  const handoff = {
    agent: "regional-supply-discovery",
    timestamp: new Date().toISOString(),
    warehouseSnapshots,
    allocations,
    shortfalls,
    agentNotes: `Generated ${allocations.length} warehouse-to-zone supply allocations across ${worldState.warehouses.length} depots with ${shortfalls.length} item shortfall(s).`
  };

  return validateSupplyMatchPlan(handoff);
}
