export type GeoJSONPolygon = {
  type: "Polygon";
  coordinates: number[][][];
};

export type ConstructionZoneStatus = "planned" | "active" | "completed";

export const DEFAULT_CONSTRUCTION_ZONE_COLOR = "red";
export const CONSTRUCTION_ZONE_COLORS = {
  red: "#dc2626",
  yellow: "#eab308",
  green: "#16a34a",
} as const;
export type ConstructionZoneColor = keyof typeof CONSTRUCTION_ZONE_COLORS;

export type ConstructionZone = {
  zone_id: string;
  name: string;
  description: string;
  geometry: GeoJSONPolygon;
  color: ConstructionZoneColor;
  status: ConstructionZoneStatus;
  start_date: string | null;
  end_date: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
};

export type ConstructionZoneInput = Pick<
  ConstructionZone,
  "name" | "description" | "geometry" | "status" | "start_date" | "end_date"
>;
