/**
 * Structured JSON handoff schema validators for the 4-agent swarm pipeline.
 */

export class SchemaValidationError extends Error {
  constructor(schemaName, message) {
    super(`[${schemaName}] ${message}`);
    this.name = "SchemaValidationError";
  }
}

function assert(condition, schemaName, message) {
  if (!condition) {
    throw new SchemaValidationError(schemaName, message);
  }
}

function isObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/**
 * Validates Agent 1 output: HazardAssessment
 */
export function validateHazardAssessment(handoff) {
  const name = "HazardAssessment";
  assert(isObject(handoff), name, "Handoff must be an object");
  assert(handoff.agent === "weather-hazard-monitor", name, "Invalid agent identifier");
  assert(typeof handoff.timestamp === "string" && handoff.timestamp.length > 0, name, "Missing timestamp");
  assert(isObject(handoff.weatherSummary), name, "Missing weatherSummary");
  assert(typeof handoff.weatherSummary.precipitationMm === "number", name, "precipitationMm must be a number");
  assert(typeof handoff.weatherSummary.windKmh === "number", name, "windKmh must be a number");
  assert(
    ["low", "moderate", "high", "severe"].includes(handoff.sectorRiskLevel),
    name,
    "Invalid sectorRiskLevel"
  );
  assert(Array.isArray(handoff.hazardousCorridors), name, "hazardousCorridors must be an array");
  assert(Array.isArray(handoff.blockedCorridors), name, "blockedCorridors must be an array");
  assert(Array.isArray(handoff.zoneHazardScores), name, "zoneHazardScores must be an array");
  assert(typeof handoff.agentNotes === "string", name, "agentNotes must be a string");
  return handoff;
}

/**
 * Validates Agent 2 output: SupplyMatchPlan
 */
export function validateSupplyMatchPlan(handoff) {
  const name = "SupplyMatchPlan";
  assert(isObject(handoff), name, "Handoff must be an object");
  assert(handoff.agent === "regional-supply-discovery", name, "Invalid agent identifier");
  assert(typeof handoff.timestamp === "string" && handoff.timestamp.length > 0, name, "Missing timestamp");
  assert(Array.isArray(handoff.warehouseSnapshots), name, "warehouseSnapshots must be an array");
  assert(Array.isArray(handoff.allocations), name, "allocations must be an array");
  assert(Array.isArray(handoff.shortfalls), name, "shortfalls must be an array");

  for (const alloc of handoff.allocations) {
    assert(isObject(alloc), name, "Each allocation must be an object");
    assert(typeof alloc.allocationId === "string", name, "allocationId must be a string");
    assert(typeof alloc.warehouseId === "string", name, "warehouseId must be a string");
    assert(typeof alloc.zoneId === "string", name, "zoneId must be a string");
    assert(isObject(alloc.items), name, "allocation items must be an object");
    assert(typeof alloc.totalWeightKg === "number" && alloc.totalWeightKg >= 0, name, "totalWeightKg must be >= 0");
  }
  assert(typeof handoff.agentNotes === "string", name, "agentNotes must be a string");
  return handoff;
}

/**
 * Validates Agent 3 output: FleetRoutePlan
 */
export function validateFleetRoutePlan(handoff) {
  const name = "FleetRoutePlan";
  assert(isObject(handoff), name, "Handoff must be an object");
  assert(handoff.agent === "fleet-safe-route", name, "Invalid agent identifier");
  assert(typeof handoff.timestamp === "string" && handoff.timestamp.length > 0, name, "Missing timestamp");
  assert(Array.isArray(handoff.vehicleTelemetry), name, "vehicleTelemetry must be an array");
  assert(Array.isArray(handoff.routeAssignments), name, "routeAssignments must be an array");
  assert(Array.isArray(handoff.unreachableZones), name, "unreachableZones must be an array");
  assert(typeof handoff.reroutedCount === "number", name, "reroutedCount must be a number");

  for (const route of handoff.routeAssignments) {
    assert(isObject(route), name, "Each routeAssignment must be an object");
    assert(typeof route.vehicleId === "string", name, "vehicleId must be a string");
    assert(Array.isArray(route.pathNodes) && route.pathNodes.length >= 1, name, "pathNodes must be non-empty");
    assert(Array.isArray(route.corridorIds), name, "corridorIds must be an array");
    assert(typeof route.etaMinutes === "number" && route.etaMinutes >= 0, name, "etaMinutes must be >= 0");
  }
  assert(typeof handoff.agentNotes === "string", name, "agentNotes must be a string");
  return handoff;
}

/**
 * Validates Agent 4 output: DispatchCoordinationResult
 */
export function validateDispatchResult(result) {
  const name = "DispatchCoordinationResult";
  assert(isObject(result), name, "Result must be an object");
  assert(typeof result.cycleId === "string", name, "Missing cycleId");
  assert(typeof result.timestamp === "string", name, "Missing timestamp");
  assert(["gemini-2.5-flash", "deterministic-fallback"].includes(result.aiEngine), name, "Invalid aiEngine");
  assert(isObject(result.handoffs), name, "Missing handoffs object");
  validateHazardAssessment(result.handoffs.hazard);
  validateSupplyMatchPlan(result.handoffs.supply);
  validateFleetRoutePlan(result.handoffs.fleet);
  assert(Array.isArray(result.confirmedOrders), name, "confirmedOrders must be an array");
  assert(Array.isArray(result.bottlenecksResolved), name, "bottlenecksResolved must be an array");
  assert(Array.isArray(result.reasoningLog) && result.reasoningLog.length >= 4, name, "reasoningLog must include all 4 agents");
  return result;
}
