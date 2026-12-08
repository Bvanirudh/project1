/**
 * Baseline regional topology, warehouse inventories, disaster zone demands,
 * road corridors, and relief fleet state for PS 02.
 */

export const SECTOR_CENTER = Object.freeze({
  lat: 29.7604,
  lon: -95.3698
});

export const ITEM_WEIGHT_KG = Object.freeze({
  medical_kits: 6,
  potable_water: 1,
  food_rations: 2,
  generators: 65
});

export function cloneState(state) {
  return structuredClone(state);
}

export function createInitialWorldState() {
  return {
    sector: {
      name: "Sector 7 — Coastal River Basin",
      lat: SECTOR_CENTER.lat,
      lon: SECTOR_CENTER.lon
    },
    cycleCount: 0,
    activeScenarios: [],
    lastWeather: null,
    recentOrders: [],
    agentLogs: [],
    warehouses: [
      {
        id: "WH-NORTH",
        name: "North Ridge Logistics Depot",
        x: 22,
        y: 16,
        elevation: "high",
        inventory: {
          medical_kits: 140,
          potable_water: 1800,
          food_rations: 900,
          generators: 24
        }
      },
      {
        id: "WH-EAST",
        name: "East Foothill Medical Depot",
        x: 80,
        y: 18,
        elevation: "high",
        inventory: {
          medical_kits: 180,
          potable_water: 1200,
          food_rations: 750,
          generators: 18
        }
      },
      {
        id: "WH-WEST",
        name: "West Valley Supply Hub",
        x: 16,
        y: 66,
        elevation: "medium",
        inventory: {
          medical_kits: 90,
          potable_water: 1500,
          food_rations: 850,
          generators: 20
        }
      }
    ],
    zones: [
      {
        id: "ZONE-ALPHA",
        name: "Alpha — Riverfront Ward",
        x: 34,
        y: 46,
        lat: 29.74,
        lon: -95.34,
        elevation: "low",
        severity: "high",
        demand: {
          medical_kits: 65,
          potable_water: 500,
          food_rations: 300,
          generators: 8
        }
      },
      {
        id: "ZONE-BRAVO",
        name: "Bravo — East Industrial",
        x: 74,
        y: 54,
        lat: 29.69,
        lon: -95.24,
        elevation: "medium",
        severity: "high",
        demand: {
          medical_kits: 55,
          potable_water: 600,
          food_rations: 350,
          generators: 10
        }
      },
      {
        id: "ZONE-CHARLIE",
        name: "Charlie — Highland Shelter",
        x: 52,
        y: 18,
        lat: 29.88,
        lon: -95.28,
        elevation: "high",
        severity: "moderate",
        demand: {
          medical_kits: 40,
          potable_water: 350,
          food_rations: 240,
          generators: 6
        }
      },
      {
        id: "ZONE-DELTA",
        name: "Delta — South Delta Clinic",
        x: 54,
        y: 80,
        lat: 29.62,
        lon: -95.31,
        elevation: "low",
        severity: "critical",
        demand: {
          medical_kits: 80,
          potable_water: 700,
          food_rations: 400,
          generators: 12
        }
      }
    ],
    junctions: [
      {
        id: "JCT-CENTRAL",
        name: "Central Viaduct Junction",
        x: 50,
        y: 48
      },
      {
        id: "JCT-SOUTH",
        name: "South Bypass Interchange",
        x: 32,
        y: 76
      }
    ],
    corridors: [
      {
        id: "CORR-HWY-1",
        name: "I-45 Riverfront Hwy",
        from: "WH-NORTH",
        to: "ZONE-ALPHA",
        distanceKm: 18,
        baseTimeMin: 18,
        floodSusceptibility: "high",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-BYP-2",
        name: "North Ridge Elevated Bypass",
        from: "WH-NORTH",
        to: "ZONE-CHARLIE",
        distanceKm: 20,
        baseTimeMin: 22,
        floodSusceptibility: "low",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-BYP-3",
        name: "Foothill Ridge Connector",
        from: "ZONE-CHARLIE",
        to: "WH-EAST",
        distanceKm: 19,
        baseTimeMin: 20,
        floodSusceptibility: "low",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-BYP-4",
        name: "Elevated Central Viaduct",
        from: "ZONE-CHARLIE",
        to: "JCT-CENTRAL",
        distanceKm: 16,
        baseTimeMin: 18,
        floodSusceptibility: "low",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-HWY-5",
        name: "East Coastal Express Hwy",
        from: "WH-EAST",
        to: "ZONE-BRAVO",
        distanceKm: 22,
        baseTimeMin: 20,
        floodSusceptibility: "high",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-BYP-6",
        name: "Midtown Elevated Arterial",
        from: "JCT-CENTRAL",
        to: "ZONE-BRAVO",
        distanceKm: 17,
        baseTimeMin: 21,
        floodSusceptibility: "low",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-BYP-7",
        name: "Westbound Overpass Link",
        from: "JCT-CENTRAL",
        to: "ZONE-ALPHA",
        distanceKm: 12,
        baseTimeMin: 15,
        floodSusceptibility: "low",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-LOW-8",
        name: "Bayou Causeway Road",
        from: "WH-WEST",
        to: "ZONE-ALPHA",
        distanceKm: 15,
        baseTimeMin: 16,
        floodSusceptibility: "high",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-BYP-9",
        name: "South Valley Ridge Rd",
        from: "WH-WEST",
        to: "JCT-SOUTH",
        distanceKm: 16,
        baseTimeMin: 19,
        floodSusceptibility: "low",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-LOW-10",
        name: "Delta Lowland Crossing",
        from: "JCT-SOUTH",
        to: "ZONE-DELTA",
        distanceKm: 14,
        baseTimeMin: 15,
        floodSusceptibility: "medium",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-BYP-11",
        name: "Highland South Viaduct",
        from: "JCT-CENTRAL",
        to: "ZONE-DELTA",
        distanceKm: 21,
        baseTimeMin: 24,
        floodSusceptibility: "low",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      },
      {
        id: "CORR-LOW-12",
        name: "Coastal Loop Causeway",
        from: "ZONE-BRAVO",
        to: "ZONE-DELTA",
        distanceKm: 20,
        baseTimeMin: 22,
        floodSusceptibility: "high",
        status: "open",
        manualBlocked: false,
        hazardReason: null
      }
    ],
    fleet: [
      {
        id: "UNIT-01",
        callsign: "RESCUE-ALPHA-1",
        currentNode: "WH-NORTH",
        gps: { lat: 29.89, lon: -95.44 },
        fuelPct: 92,
        maxPayloadKg: 4500,
        status: "ready",
        assignedRoute: []
      },
      {
        id: "UNIT-02",
        callsign: "MED-RAPID-2",
        currentNode: "WH-EAST",
        gps: { lat: 29.87, lon: -95.21 },
        fuelPct: 88,
        maxPayloadKg: 3500,
        status: "ready",
        assignedRoute: []
      },
      {
        id: "UNIT-03",
        callsign: "TANKER-WEST-3",
        currentNode: "WH-WEST",
        gps: { lat: 29.71, lon: -95.55 },
        fuelPct: 95,
        maxPayloadKg: 6000,
        status: "ready",
        assignedRoute: []
      },
      {
        id: "UNIT-04",
        callsign: "POWER-HAUL-4",
        currentNode: "WH-NORTH",
        gps: { lat: 29.88, lon: -95.43 },
        fuelPct: 84,
        maxPayloadKg: 5500,
        status: "ready",
        assignedRoute: []
      },
      {
        id: "UNIT-05",
        callsign: "AIRLIFT-GROUND-5",
        currentNode: "WH-EAST",
        gps: { lat: 29.86, lon: -95.22 },
        fuelPct: 90,
        maxPayloadKg: 4000,
        status: "ready",
        assignedRoute: []
      }
    ]
  };
}
