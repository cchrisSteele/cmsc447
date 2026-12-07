import { useEffect, useState, type FormEvent } from "react";
import ArcGISMap from "../components/ArcGISMap";
import {
  FACILITY_LAYERS,
  type FacilityLayerId,
  type FacilityPin,
  type PinLocation,
} from "../types/facilities";
import type {
  ConstructionZoneColor,
  ConstructionZone,
  ConstructionZoneInput,
  ConstructionZoneStatus,
  GeoJSONPolygon,
} from "../types/constructionZones";
import {
  CONSTRUCTION_ZONE_COLORS,
  DEFAULT_CONSTRUCTION_ZONE_COLOR,
} from "../types/constructionZones";
import {
  deleteConstructionZone,
  listConstructionZones,
  saveConstructionZone,
} from "../services/constructionZones";
import "./FacilitiesDashboard.css";

const PIN_STORAGE_KEY = "umbc-facilities-pins-v1";

function isFacilityPin(value: unknown): value is FacilityPin {
  if (typeof value !== "object" || value === null) return false;

  const pin = value as Partial<FacilityPin>;
  return (
    typeof pin.id === "string" &&
    typeof pin.name === "string" &&
    typeof pin.description === "string" &&
    typeof pin.latitude === "number" &&
    Number.isFinite(pin.latitude) &&
    pin.latitude >= -90 &&
    pin.latitude <= 90 &&
    typeof pin.longitude === "number" &&
    Number.isFinite(pin.longitude) &&
    pin.longitude >= -180 &&
    pin.longitude <= 180 &&
    FACILITY_LAYERS.some((layer) => layer.id === pin.layerId)
  );
}

function loadPins(): FacilityPin[] {
  try {
    const saved = localStorage.getItem(PIN_STORAGE_KEY);
    if (!saved) return [];

    const parsed: unknown = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter(isFacilityPin) : [];
  } catch {
    return [];
  }
}

type FacilitiesDashboardProps = {
  isFacilitiesManager: boolean;
};

function FacilitiesDashboard({ isFacilitiesManager }: FacilitiesDashboardProps) {
  const [selectedLayers, setSelectedLayers] = useState<FacilityLayerId[]>(
    FACILITY_LAYERS.map((layer) => layer.id)
  );
  const [pins, setPins] = useState<FacilityPin[]>(loadPins);
  const [isPlacingPin, setIsPlacingPin] = useState(false);
  const [draftLocation, setDraftLocation] = useState<PinLocation | null>(null);
  const [pinName, setPinName] = useState("");
  const [pinDescription, setPinDescription] = useState("");
  const [pinLayer, setPinLayer] = useState<FacilityLayerId>("buildings");
  const [constructionZones, setConstructionZones] = useState<ConstructionZone[]>([]);
  const [zonesLoading, setZonesLoading] = useState(true);
  const [zoneError, setZoneError] = useState("");
  const [zoneMessage, setZoneMessage] = useState("");
  const [zoneBusy, setZoneBusy] = useState(false);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [constructionTool, setConstructionTool] = useState<"none" | "create" | "edit">("none");
  const [zoneGeometry, setZoneGeometry] = useState<GeoJSONPolygon | null>(null);
  const [zoneName, setZoneName] = useState("");
  const [zoneDescription, setZoneDescription] = useState("");
  const [zoneColor, setZoneColor] = useState<ConstructionZoneColor>(DEFAULT_CONSTRUCTION_ZONE_COLOR);
  const [zoneStatus, setZoneStatus] = useState<ConstructionZoneStatus>("active");
  const [zoneStartDate, setZoneStartDate] = useState("");
  const [zoneEndDate, setZoneEndDate] = useState("");

  useEffect(() => {
    let active = true;
    listConstructionZones()
      .then((zones) => {
        if (active) setConstructionZones(zones);
      })
      .catch((error: unknown) => {
        if (active) setZoneError(error instanceof Error ? error.message : "Unable to load construction zones.");
      })
      .finally(() => {
        if (active) setZonesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(pins));
    } catch {
      // Pins still work during this visit if browser storage is unavailable.
    }
  }, [pins]);

  const toggleLayer = (id: FacilityLayerId) => {
    setSelectedLayers((previous) =>
      previous.includes(id)
        ? previous.filter((layerId) => layerId !== id)
        : [...previous, id]
    );
  };

  const startPlacingPin = () => {
    setDraftLocation(null);
    setIsPlacingPin(true);
  };

  const cancelPin = () => {
    setIsPlacingPin(false);
    setDraftLocation(null);
    setPinName("");
    setPinDescription("");
  };

  const savePin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draftLocation || !pinName.trim() || !pinDescription.trim()) return;

    const newPin: FacilityPin = {
      id: typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      ...draftLocation,
      layerId: pinLayer,
      name: pinName.trim(),
      description: pinDescription.trim(),
    };

    setPins((previous) => [...previous, newPin]);
    // Always show the newly-created pin, even if its layer was hidden.
    setSelectedLayers((previous) =>
      previous.includes(pinLayer) ? previous : [...previous, pinLayer]
    );
    cancelPin();
  };

  const deletePin = (id: string) => {
    setPins((previous) => previous.filter((pin) => pin.id !== id));
  };

  const resetZoneForm = () => {
    setConstructionTool("none");
    setSelectedZoneId(null);
    setZoneGeometry(null);
    setZoneName("");
    setZoneDescription("");
    setZoneColor(DEFAULT_CONSTRUCTION_ZONE_COLOR);
    setZoneStatus("active");
    setZoneStartDate("");
    setZoneEndDate("");
    setZoneError("");
    setZoneMessage("");
  };

  const startDrawingZone = () => {
    resetZoneForm();
    setSelectedLayers((previous) =>
      previous.includes("construction") ? previous : [...previous, "construction"],
    );
    setConstructionTool("create");
  };

  const selectZoneForEditing = (zone: ConstructionZone) => {
    setSelectedZoneId(zone.zone_id);
    setZoneGeometry(zone.geometry);
    setZoneName(zone.name);
    setZoneDescription(zone.description);
    setZoneColor(zone.color);
    setZoneStatus(zone.status);
    setZoneStartDate(zone.start_date ?? "");
    setZoneEndDate(zone.end_date ?? "");
    setSelectedLayers((previous) =>
      previous.includes("construction") ? previous : [...previous, "construction"],
    );
    setConstructionTool("none");
    setZoneError("");
    setZoneMessage("");
  };

  const saveZone = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!zoneGeometry) {
      setZoneError("Draw or edit the construction-zone polygon before saving.");
      return;
    }

    const input: ConstructionZoneInput = {
      name: zoneName.trim(),
      description: zoneDescription.trim(),
      geometry: zoneGeometry,
      status: zoneStatus,
      start_date: zoneStartDate || null,
      end_date: zoneEndDate || null,
    };
    setZoneBusy(true);
    setZoneError("");
    setZoneMessage("");
    try {
      const savedZone = {
        ...(await saveConstructionZone(input, selectedZoneId ?? undefined)),
        color: zoneColor,
      };
      setConstructionZones((current) =>
        selectedZoneId
          ? current.map((zone) => zone.zone_id === savedZone.zone_id ? savedZone : zone)
          : [savedZone, ...current],
      );
      resetZoneForm();
      setZoneMessage(selectedZoneId ? "Construction zone updated." : "Construction zone saved.");
    } catch (error) {
      setZoneError(error instanceof Error ? error.message : "Unable to save construction zone.");
    } finally {
      setZoneBusy(false);
    }
  };

  const removeZone = async (zone: ConstructionZone) => {
    if (!window.confirm(`Delete "${zone.name}"? This cannot be undone.`)) return;
    setZoneBusy(true);
    setZoneError("");
    setZoneMessage("");
    try {
      await deleteConstructionZone(zone.zone_id);
      setConstructionZones((current) => current.filter((item) => item.zone_id !== zone.zone_id));
      if (selectedZoneId === zone.zone_id) resetZoneForm();
      setZoneMessage("Construction zone deleted.");
    } catch (error) {
      setZoneError(error instanceof Error ? error.message : "Unable to delete construction zone.");
    } finally {
      setZoneBusy(false);
    }
  };

  return (
    <div className="facilities-dashboard">
      <header className="facilities-header">
        <div className="facilities-brand">
          <strong>UMBC</strong>
          <span>Facilities Management</span>
        </div>
        <a href="/" className="facilities-exit">
          Back to Public Map
        </a>
      </header>

      <div className="facilities-body">
        <aside className="facilities-sidebar">
          <h2>Facilities Map</h2>
          <p>Explore campus locations and add your own map pins.</p>

          <section className="facilities-section" aria-labelledby="facility-layers-heading">
            <h3 id="facility-layers-heading">Map Layers</h3>
            {FACILITY_LAYERS.map((layer) => (
              <label className="facility-layer" key={layer.id}>
                <input
                  type="checkbox"
                  checked={selectedLayers.includes(layer.id)}
                  onChange={() => toggleLayer(layer.id)}
                />
                <span className="facility-layer-icon" aria-hidden="true">
                  {layer.icon}
                </span>
                <span>{layer.label}</span>
              </label>
            ))}
          </section>

          <section className="facilities-section" aria-labelledby="facility-pin-heading">
            <h3 id="facility-pin-heading">Map Pins</h3>
            {!draftLocation && (
              <>
                <button
                  type="button"
                  className={isPlacingPin ? "facility-secondary-button" : "facility-primary-button"}
                  onClick={isPlacingPin ? cancelPin : startPlacingPin}
                >
                  {isPlacingPin ? "Cancel Pin Placement" : "+ Add a Pin"}
                </button>
                <p className="facilities-helper" role="status">
                  {isPlacingPin
                    ? "📍 Click a location on the map to choose where the pin goes."
                    : "Choose Add a Pin, click the map, then enter a name and description."}
                </p>
              </>
            )}

            {draftLocation && (
              <form className="facility-pin-form" onSubmit={savePin}>
                <div className="facility-location-picked" role="status">
                  <strong>✓ Location selected</strong>
                  <span>
                    {draftLocation.latitude.toFixed(5)}, {draftLocation.longitude.toFixed(5)}
                  </span>
                  <button type="button" onClick={startPlacingPin}>
                    Choose another location
                  </button>
                </div>

                <label htmlFor="facility-pin-name">Pin Name</label>
                <input
                  id="facility-pin-name"
                  value={pinName}
                  onChange={(event) => setPinName(event.target.value)}
                  placeholder="e.g. Library entrance"
                  maxLength={80}
                  required
                  autoFocus
                />

                <label htmlFor="facility-pin-description">Description</label>
                <textarea
                  id="facility-pin-description"
                  value={pinDescription}
                  onChange={(event) => setPinDescription(event.target.value)}
                  rows={3}
                  placeholder="Enter details about this place"
                  maxLength={500}
                  required
                />

                <label htmlFor="facility-pin-layer">Map Layer</label>
                <select
                  id="facility-pin-layer"
                  value={pinLayer}
                  onChange={(event) => setPinLayer(event.target.value as FacilityLayerId)}
                >
                  {FACILITY_LAYERS.map((layer) => (
                    <option key={layer.id} value={layer.id}>
                      {layer.label}
                    </option>
                  ))}
                </select>

                <div className="facility-form-actions">
                  <button type="submit" className="facility-primary-button">
                    Save Pin
                  </button>
                  <button type="button" className="facility-secondary-button" onClick={cancelPin}>
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </section>

          {pins.length > 0 && (
            <section className="facilities-section" aria-labelledby="saved-pins-heading">
              <h3 id="saved-pins-heading">Saved Pins ({pins.length})</h3>
              <div className="facility-saved-pins">
                {pins.map((pin) => (
                  <article className="facility-saved-pin" key={pin.id}>
                    <div className="facility-saved-pin-header">
                      <strong>{pin.name}</strong>
                      <button
                        type="button"
                        onClick={() => deletePin(pin.id)}
                        aria-label={`Delete ${pin.name}`}
                        title="Delete pin"
                      >
                        Remove
                      </button>
                    </div>
                    <span className="facility-pin-category">
                      {FACILITY_LAYERS.find((layer) => layer.id === pin.layerId)?.label}
                    </span>
                    <p>{pin.description}</p>
                  </article>
                ))}
              </div>
            </section>
          )}

          <section className="facilities-section" aria-labelledby="construction-zone-heading">
            <h3 id="construction-zone-heading">Construction Zones</h3>
            {isFacilitiesManager ? (
              <>
                <label htmlFor="construction-zone-color">Zone Color</label>
                <div className="facility-zone-color-control">
                  <select
                    id="construction-zone-color"
                    value={zoneColor}
                    onChange={(event) => setZoneColor(event.target.value as ConstructionZoneColor)}
                  >
                    <option value="red">Red</option>
                    <option value="yellow">Yellow</option>
                    <option value="green">Green</option>
                  </select>
                </div>
                <button
                  type="button"
                  className={constructionTool === "create" && !zoneGeometry ? "facility-secondary-button" : "facility-primary-button"}
                  onClick={constructionTool === "create" && !zoneGeometry ? resetZoneForm : startDrawingZone}
                  disabled={zoneBusy}
                >
                  {constructionTool === "create" && !zoneGeometry ? "Cancel Drawing" : "+ Draw a Construction Zone"}
                </button>
                <p className="facilities-helper" role="status">
                  {constructionTool === "create" && !zoneGeometry
                    ? "Click to add polygon vertices, then double-click to finish the shape."
                    : "Draw a polygon to add a zone, or select a saved zone below to edit it."}
                </p>

                {zoneError && <p className="facility-zone-error" role="alert">{zoneError}</p>}
                {zoneMessage && <p className="facility-zone-message" role="status">{zoneMessage}</p>}

                {zoneGeometry && (
                  <form className="facility-pin-form facility-zone-form" onSubmit={saveZone}>
                    <label htmlFor="construction-zone-name">Zone Name</label>
                    <input
                      id="construction-zone-name"
                      value={zoneName}
                      onChange={(event) => setZoneName(event.target.value)}
                      maxLength={100}
                      required
                    />
                    <label htmlFor="construction-zone-description">Description</label>
                    <textarea
                      id="construction-zone-description"
                      value={zoneDescription}
                      onChange={(event) => setZoneDescription(event.target.value)}
                      rows={3}
                      maxLength={2000}
                      required
                    />
                    <label htmlFor="construction-zone-status">Status</label>
                    <select
                      id="construction-zone-status"
                      value={zoneStatus}
                      onChange={(event) => setZoneStatus(event.target.value as ConstructionZoneStatus)}
                    >
                      <option value="planned">Planned</option>
                      <option value="active">Active</option>
                      <option value="completed">Completed</option>
                    </select>
                    <label htmlFor="construction-zone-start-date">Start Date</label>
                    <input
                      id="construction-zone-start-date"
                      type="date"
                      value={zoneStartDate}
                      onChange={(event) => setZoneStartDate(event.target.value)}
                    />
                    <label htmlFor="construction-zone-end-date">End Date</label>
                    <input
                      id="construction-zone-end-date"
                      type="date"
                      value={zoneEndDate}
                      onChange={(event) => setZoneEndDate(event.target.value)}
                    />
                    {selectedZoneId && (
                      <button
                        type="button"
                        className="facility-secondary-button"
                        onClick={() => setConstructionTool(constructionTool === "edit" ? "none" : "edit")}
                        disabled={zoneBusy}
                      >
                        {constructionTool === "edit" ? "Stop Editing Polygon" : "Edit Polygon on Map"}
                      </button>
                    )}
                    <div className="facility-form-actions">
                      <button type="submit" className="facility-primary-button" disabled={zoneBusy}>
                        {zoneBusy ? "Saving..." : selectedZoneId ? "Save Changes" : "Save Zone"}
                      </button>
                      <button type="button" className="facility-secondary-button" onClick={resetZoneForm} disabled={zoneBusy}>
                        Cancel
                      </button>
                    </div>
                  </form>
                )}

                <div className="facility-saved-pins facility-saved-zones">
                  {zonesLoading && <p className="facilities-helper">Loading saved zones...</p>}
                  {!zonesLoading && constructionZones.length === 0 && (
                    <p className="facilities-helper">No construction zones have been saved.</p>
                  )}
                  {constructionZones.map((zone) => (
                    <article
                      className={`facility-saved-pin facility-saved-zone${selectedZoneId === zone.zone_id ? " is-selected" : ""}`}
                      key={zone.zone_id}
                    >
                      <div className="facility-saved-pin-header">
                        <span className="facility-zone-title">
                          <span className="facility-zone-swatch" style={{ backgroundColor: CONSTRUCTION_ZONE_COLORS[zone.color] }} aria-hidden="true" />
                          <strong>{zone.name}</strong>
                        </span>
                        <span className={`facility-zone-status status-${zone.status}`}>{zone.status}</span>
                      </div>
                      <p>{zone.description}</p>
                      <div className="facility-zone-actions">
                        <button type="button" onClick={() => selectZoneForEditing(zone)} disabled={zoneBusy}>
                          Edit
                        </button>
                        <button type="button" onClick={() => void removeZone(zone)} disabled={zoneBusy}>
                          Delete
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </>
            ) : (
              <p className="facilities-helper">Construction-zone editing is limited to authorized Facilities Management users.</p>
            )}
          </section>

          <p className="facilities-storage-note">
            Pins are stored in this browser only, not sent to a shared database.
          </p>
        </aside>

        <main className={`facilities-map-container${isPlacingPin ? " is-placing-pin" : ""}`}>
          <ArcGISMap
            selectedLayers={selectedLayers}
            pins={pins}
            constructionZones={constructionZones}
            constructionTool={constructionTool}
            constructionZoneColor={zoneColor}
            selectedConstructionZoneId={selectedZoneId}
            canManageConstructionZones={isFacilitiesManager}
            onConstructionGeometryComplete={(geometry) => {
              setZoneGeometry(geometry);
              setConstructionTool("none");
            }}
            onConstructionError={setZoneError}
            draftLocation={draftLocation}
            isPlacingPin={isPlacingPin}
            onPickLocation={(location) => {
              setDraftLocation(location);
              setIsPlacingPin(false);
            }}
          />
          <div className="facilities-map-label" role="status">
            {isPlacingPin ? "📍 Click to place a pin" : "Facilities Map"}
            <span>
              {isPlacingPin
                ? "Select a point anywhere on the map"
                : `${pins.length} saved ${pins.length === 1 ? "pin" : "pins"}`}
            </span>
          </div>
        </main>
      </div>
    </div>
  );
}

export default FacilitiesDashboard;
