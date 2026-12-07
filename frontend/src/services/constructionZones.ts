import { authRequest } from "../auth";
import type {
  ConstructionZone,
  ConstructionZoneInput,
} from "../types/constructionZones";
import { DEFAULT_CONSTRUCTION_ZONE_COLOR } from "../types/constructionZones";

async function responseError(response: Response): Promise<Error> {
  const body: unknown = await response.json().catch(() => null);
  const message =
    typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string"
      ? body.message
      : `Construction-zone request failed (${response.status})`;
  return new Error(message);
}

export async function listConstructionZones(): Promise<ConstructionZone[]> {
  const response = await authRequest("construction-zones");
  if (!response.ok) throw await responseError(response);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("zones" in result) ||
    !Array.isArray(result.zones)
  ) {
    throw new Error("The construction-zone response was invalid");
  }
  return (result.zones as Omit<ConstructionZone, "color">[]).map((zone) => ({
    ...zone,
    color: DEFAULT_CONSTRUCTION_ZONE_COLOR,
  }));
}

export async function saveConstructionZone(
  input: ConstructionZoneInput,
  zoneId?: string,
): Promise<ConstructionZone> {
  const response = await authRequest(
    zoneId ? `construction-zones/${encodeURIComponent(zoneId)}` : "construction-zones",
    {
      method: zoneId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    },
  );
  if (!response.ok) throw await responseError(response);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("zone" in result) ||
    typeof result.zone !== "object" ||
    result.zone === null
  ) {
    throw new Error("The saved construction-zone response was invalid");
  }
  return {
    ...(result.zone as Omit<ConstructionZone, "color">),
    color: DEFAULT_CONSTRUCTION_ZONE_COLOR,
  };
}

export async function deleteConstructionZone(zoneId: string): Promise<void> {
  const response = await authRequest(
    `construction-zones/${encodeURIComponent(zoneId)}`,
    { method: "DELETE" },
  );
  if (!response.ok) throw await responseError(response);
}
