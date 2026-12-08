/**
 * Strict input validation and sanitization utilities for API endpoints.
 */

export const ALLOWED_SCENARIOS = Object.freeze([
  "flash_flood",
  "highway_blockage",
  "medical_shortage",
  "reset"
]);

export const ALLOWED_ITEM_TYPES = Object.freeze([
  "medical_kits",
  "potable_water",
  "food_rations",
  "generators"
]);

export class ValidationError extends Error {
  constructor(message, details = []) {
    super(message);
    this.name = "ValidationError";
    this.statusCode = 400;
    this.details = details;
  }
}

export function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

/**
 * Strips potentially dangerous HTML/control characters and enforces max length.
 */
export function sanitizeText(value, maxLength = 160) {
  if (typeof value !== "string") {
    return "";
  }
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/[<>&"'`]/g, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Validates POST /api/scenario request bodies.
 */
export function validateScenarioPayload(body) {
  if (!isPlainObject(body)) {
    throw new ValidationError("Request body must be a JSON object.");
  }

  const keys = Object.keys(body);
  if (keys.length === 0) {
    throw new ValidationError("Scenario payload cannot be empty.");
  }

  if ("corridorId" in body) {
    if (typeof body.corridorId !== "string" || !/^[A-Z0-9-]{3,24}$/.test(body.corridorId)) {
      throw new ValidationError("Invalid corridorId format.");
    }
    if (typeof body.blocked !== "boolean") {
      throw new ValidationError("Field 'blocked' must be a boolean.");
    }
    return {
      mode: "corridor_toggle",
      corridorId: body.corridorId,
      blocked: body.blocked
    };
  }

  if (typeof body.scenario !== "string" || !ALLOWED_SCENARIOS.includes(body.scenario)) {
    throw new ValidationError(
      `Invalid scenario. Allowed values: ${ALLOWED_SCENARIOS.join(", ")}.`
    );
  }

  let intensity = 4;
  if ("intensity" in body) {
    if (
      typeof body.intensity !== "number" ||
      !Number.isInteger(body.intensity) ||
      body.intensity < 1 ||
      body.intensity > 5
    ) {
      throw new ValidationError("Field 'intensity' must be an integer between 1 and 5.");
    }
    intensity = body.intensity;
  }

  return {
    mode: "preset_scenario",
    scenario: body.scenario,
    intensity
  };
}

/**
 * Validates POST /api/dispatch request bodies.
 */
export function validateDispatchPayload(body) {
  if (body === undefined || body === null) {
    return { focusZoneId: null, priorityItem: null, notes: "" };
  }
  if (!isPlainObject(body)) {
    throw new ValidationError("Dispatch body must be a JSON object.");
  }

  let focusZoneId = null;
  if ("focusZoneId" in body && body.focusZoneId !== null && body.focusZoneId !== "") {
    if (
      typeof body.focusZoneId !== "string" ||
      !/^ZONE-[A-Z0-9]{2,16}$/.test(body.focusZoneId)
    ) {
      throw new ValidationError("Invalid focusZoneId format.");
    }
    focusZoneId = body.focusZoneId;
  }

  let priorityItem = null;
  if ("priorityItem" in body && body.priorityItem !== null && body.priorityItem !== "") {
    if (
      typeof body.priorityItem !== "string" ||
      !ALLOWED_ITEM_TYPES.includes(body.priorityItem)
    ) {
      throw new ValidationError(
        `Invalid priorityItem. Allowed values: ${ALLOWED_ITEM_TYPES.join(", ")}.`
      );
    }
    priorityItem = body.priorityItem;
  }

  const notes = "notes" in body ? sanitizeText(String(body.notes), 200) : "";

  return { focusZoneId, priorityItem, notes };
}

/**
 * Validates GET /api/weather query parameters.
 */
export function validateWeatherQuery(query) {
  if (!query || (!("lat" in query) && !("lon" in query))) {
    return null;
  }
  const lat = Number(query.lat);
  const lon = Number(query.lon);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new ValidationError("Query parameter 'lat' must be between -90 and 90.");
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    throw new ValidationError("Query parameter 'lon' must be between -180 and 180.");
  }
  return { lat, lon };
}
