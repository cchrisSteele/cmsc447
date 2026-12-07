import { useEffect, useRef, useState } from "react";
import Graphic from "@arcgis/core/Graphic";
import Point from "@arcgis/core/geometry/Point";
import Polyline from "@arcgis/core/geometry/Polyline";
import Extent from "@arcgis/core/geometry/Extent";
import { geographicToWebMercator } from "@arcgis/core/geometry/support/webMercatorUtils";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import SimpleLineSymbol from "@arcgis/core/symbols/SimpleLineSymbol";
import SimpleMarkerSymbol from "@arcgis/core/symbols/SimpleMarkerSymbol";
import type Map from "@arcgis/core/Map";
import type MapView from "@arcgis/core/views/MapView";
import {
  CampusGraph,
  formatDistance,
  normalizeProps,
  segmentsFromGeoJSON,
  type LonLat,
  type PathSegment,
  type RouteOptions,
  type RouteResult,
} from "../services/campusRouter";
import "./ExploreMap.css";

type MapElement = HTMLElement & {
  map: Map;
  view: MapView;
  viewOnReady: () => Promise<void>;
};

// ---- Where the campus paths come from ----
// By default: /public/campus-paths.geojson, the accessible routes extracted from
// UMBC's 2025 Accessible Routes Map. If you upload that file to ArcGIS Online as a
// "Campus Paths" layer, paste the layer URL here (ends in /FeatureServer/0) and the
// map will use the live layer instead.
const PATHS_LAYER_URL = "";
const SAMPLE_PATHS_FILE = "/campus-paths.geojson";

// Locked to UMBC campus only: Hilltop Circle loop, Walker Ave apartments, and the stadium.
const EXPLORE_EXTENT = new Extent({
  xmin: -76.717,
  ymin: 39.2505,
  xmax: -76.7065,
  ymax: 39.2595,
  spatialReference: { wkid: 4326 },
});

type Place = { lonLat: LonLat; label: string };
type PickMode = "none" | "start" | "end";

async function loadPathSegments(): Promise<PathSegment[]> {
  if (PATHS_LAYER_URL) {
    const layer = new FeatureLayer({ url: PATHS_LAYER_URL });
    const result = await layer.queryFeatures({
      where: "1=1",
      outFields: ["*"],
      returnGeometry: true,
      outSpatialReference: { wkid: 4326 },
    });
    const segments: PathSegment[] = [];
    for (const feature of result.features) {
      const line = feature.geometry as Polyline | null;
      if (!line?.paths) continue;
      const props = normalizeProps(feature.attributes);
      for (const path of line.paths) {
        if (path.length >= 2) segments.push({ coords: path.map((p) => [p[0], p[1]] as LonLat), props });
      }
    }
    return segments;
  }
  const response = await fetch(SAMPLE_PATHS_FILE);
  if (!response.ok) throw new Error(`Couldn't load ${SAMPLE_PATHS_FILE}`);
  return segmentsFromGeoJSON(await response.json());
}

function markerSymbol(color: string) {
  return new SimpleMarkerSymbol({ color, size: 16, outline: { color: "#ffffff", width: 3 } });
}

function ExploreMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<MapView | null>(null);
  const layersRef = useRef<{
    network: GraphicsLayer;
    route: GraphicsLayer;
    markers: GraphicsLayer;
    location: GraphicsLayer;
  } | null>(null);
  const userLocationRef = useRef<LonLat | null>(null);

  const [graph, setGraph] = useState<CampusGraph | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pickMode, setPickMode] = useState<PickMode>("none");
  const [start, setStart] = useState<Place | null>(null);
  const [end, setEnd] = useState<Place | null>(null);
  const [options, setOptions] = useState<RouteOptions>({ stepFree: false, avoidSteep: false });
  const [result, setResult] = useState<RouteResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [showPaths, setShowPaths] = useState(false);
  const [hasLocation, setHasLocation] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);

  // Map click handler reads the latest pick mode through a ref.
  const pickModeRef = useRef<PickMode>("none");
  useEffect(() => {
    pickModeRef.current = pickMode;
  }, [pickMode]);

  // ---- Load the campus path network once ----
  useEffect(() => {
    let cancelled = false;
    loadPathSegments()
      .then((segments) => {
        if (!cancelled) setGraph(new CampusGraph(segments));
      })
      .catch((error: unknown) => {
        console.error(error);
        if (!cancelled) setLoadError("Campus paths couldn't be loaded, so directions are unavailable.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- Map setup: lock to campus, add layers, live GPS, click-to-pick ----
  useEffect(() => {
    const mapElement = containerRef.current?.querySelector("arcgis-map") as MapElement | null;
    if (!mapElement) return;

    let disposed = false;
    let watchId: number | null = null;
    const layers = {
      network: new GraphicsLayer({ title: "Campus Paths", listMode: "hide" }),
      route: new GraphicsLayer({ title: "Route", listMode: "hide" }),
      markers: new GraphicsLayer({ title: "Start and End", listMode: "hide" }),
      location: new GraphicsLayer({ title: "My Location", listMode: "hide" }),
    };

    const handleClick = (event: Event) => {
      const mode = pickModeRef.current;
      if (mode === "none") return;
      const point = (event as CustomEvent<{ mapPoint?: Point }>).detail?.mapPoint;
      const lat = point?.latitude;
      const lon = point?.longitude;
      if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
      event.preventDefault(); // don't open popups while picking
      const place: Place = { lonLat: [lon, lat], label: "Point on map" };
      if (mode === "start") setStart(place);
      else setEnd(place);
      setPickMode("none");
      setResult(null);
      setMessage(null);
    };
    mapElement.addEventListener("arcgisViewClick", handleClick);

    void mapElement.viewOnReady().then(() => {
      if (disposed || !mapElement.view) return;
      const view = mapElement.view;
      viewRef.current = view;

      view.constraints.geometry = geographicToWebMercator(EXPLORE_EXTENT) as Extent;
      view.constraints.rotationEnabled = false;
      view
        .goTo(EXPLORE_EXTENT, { animate: false })
        .then(() => {
          if (!disposed) view.constraints.minScale = view.scale;
        })
        .catch(() => {});

      mapElement.map.addMany([layers.network, layers.route, layers.markers, layers.location]);
      layersRef.current = layers;

      // Live GPS: the browser asks "Allow location?" here.
      if ("geolocation" in navigator) {
        watchId = navigator.geolocation.watchPosition(
          (position) => {
            if (disposed) return;
            const { latitude, longitude, accuracy } = position.coords;
            userLocationRef.current = [longitude, latitude];
            setHasLocation(true);
            layers.location.removeAll();
            layers.location.add(
              new Graphic({
                geometry: new Point({ latitude, longitude }),
                symbol: new SimpleMarkerSymbol({
                  color: "#1a73e8",
                  size: 14,
                  outline: { color: "#ffffff", width: 3 },
                }),
                attributes: { accuracy: Math.round(accuracy) },
                popupTemplate: { title: "You are here", content: "Accurate to about {accuracy} m" },
              })
            );
          },
          (error) => console.warn("Location unavailable:", error.message),
          { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
        );
      }
    }).catch((error: unknown) => {
      if (!disposed) console.error("Unable to set up the Explore map:", error);
    });

    return () => {
      disposed = true;
      mapElement.removeEventListener("arcgisViewClick", handleClick);
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
      mapElement.map?.removeMany([layers.network, layers.route, layers.markers, layers.location]);
      layersRef.current = null;
      viewRef.current = null;
    };
  }, []);

  // ---- Draw start / end markers ----
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.markers.removeAll();
    if (start) {
      layers.markers.add(
        new Graphic({
          geometry: new Point({ longitude: start.lonLat[0], latitude: start.lonLat[1] }),
          symbol: markerSymbol("#2e7d32"),
        })
      );
    }
    if (end) {
      layers.markers.add(
        new Graphic({
          geometry: new Point({ longitude: end.lonLat[0], latitude: end.lonLat[1] }),
          symbol: markerSymbol("#c62828"),
        })
      );
    }
  }, [start, end]);

  // ---- Draw the route line ----
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.route.removeAll();
    if (!result) return;

    const geometry = new Polyline({ paths: [result.coords], spatialReference: { wkid: 4326 } });
    layers.route.addMany([
      new Graphic({ geometry, symbol: new SimpleLineSymbol({ color: "#1b1b1b", width: 9 }) }),
      new Graphic({ geometry, symbol: new SimpleLineSymbol({ color: "#f5b800", width: 5 }) }),
    ]);
    const extent = geometry.extent;
    if (extent) void viewRef.current?.goTo(extent.clone().expand(1.4)).catch(() => {});
  }, [result]);

  // ---- Optional: show the path network, colored by type ----
  useEffect(() => {
    const layers = layersRef.current;
    if (!layers) return;
    layers.network.removeAll();
    if (!showPaths || !graph) return;

    for (const segment of graph.segments) {
      const { stairs, ramp, closed, slope, name, kind } = segment.props;
      const color = closed
        ? "#757575"
        : stairs
          ? "#d32f2f"
          : kind === "indoor"
            ? "#ff9800"
            : kind === "bridge"
              ? "#00c853"
              : ramp
                ? "#2e7d32"
                : slope > 5
                  ? "#ef6c00"
                  : "#4fc3f7";
      layers.network.add(
        new Graphic({
          geometry: new Polyline({ paths: [segment.coords], spatialReference: { wkid: 4326 } }),
          symbol: new SimpleLineSymbol({ color, width: 3, style: closed || kind === "indoor" ? "dash" : "solid" }),
          attributes: { name: name || "Unnamed path", slope },
          popupTemplate: { title: "{name}", content: "Slope: {slope}%" },
        })
      );
    }
  }, [showPaths, graph]);

  // ---- Actions ----
  const useMyLocation = () => {
    const here = userLocationRef.current;
    if (!here) {
      setMessage("Location isn't available. Allow location access in your browser, or pick a start on the map.");
      return;
    }
    setStart({ lonLat: here, label: "My location" });
    setResult(null);
    setMessage(null);
  };

  const getDirections = () => {
    if (!graph) return;
    if (!start || !end) {
      setMessage("Set both a start and a destination first.");
      return;
    }
    const route = graph.route(start.lonLat, end.lonLat, options);
    if ("error" in route) {
      setResult(null);
      setMessage(route.error);
    } else {
      setResult(route);
      setMessage(null);
    }
  };

  const clearAll = () => {
    setStart(null);
    setEnd(null);
    setResult(null);
    setMessage(null);
    setPickMode("none");
  };

  const toggleOption = (key: keyof RouteOptions) => {
    setOptions((current) => ({ ...current, [key]: !current[key] }));
    setResult(null);
  };

  return (
    <div className="explore-page">
      <div
        ref={containerRef}
        className={`explore-map${pickMode !== "none" ? " is-picking" : ""}`}
      >
        <arcgis-map item-id="13b1e7a70fdf45c6a1295591fd2497b7">
          <arcgis-zoom slot="top-left" />
        </arcgis-map>
      </div>

      <aside className={`directions-panel${panelOpen ? "" : " is-collapsed"}`} aria-label="Accessible directions">
        <div className="directions-header">
          <h2>Directions</h2>
          <button
            type="button"
            className="directions-toggle"
            onClick={() => setPanelOpen((open) => !open)}
            aria-expanded={panelOpen}
          >
            {panelOpen ? "Hide" : "Show"}
          </button>
        </div>

        {panelOpen && (
          <div className="directions-body">
            {loadError && <p className="directions-error">{loadError}</p>}

            <div className="directions-place">
              <span className="place-dot is-start" aria-hidden="true" />
              <div className="place-info">
                <span className="place-label">Start</span>
                <span className="place-value">{start ? start.label : "Not set"}</span>
              </div>
            </div>
            <div className="directions-buttons">
              <button type="button" onClick={useMyLocation} disabled={!hasLocation}>
                Use my location
              </button>
              <button
                type="button"
                className={pickMode === "start" ? "is-active" : ""}
                aria-pressed={pickMode === "start"}
                onClick={() => setPickMode(pickMode === "start" ? "none" : "start")}
              >
                Pick on map
              </button>
            </div>

            <div className="directions-place">
              <span className="place-dot is-end" aria-hidden="true" />
              <div className="place-info">
                <span className="place-label">Destination</span>
                <span className="place-value">{end ? end.label : "Not set"}</span>
              </div>
            </div>
            <div className="directions-buttons">
              <button
                type="button"
                className={pickMode === "end" ? "is-active" : ""}
                aria-pressed={pickMode === "end"}
                onClick={() => setPickMode(pickMode === "end" ? "none" : "end")}
              >
                Pick on map
              </button>
            </div>

            {pickMode !== "none" && (
              <p className="directions-hint" role="status">
                Click the map to set your {pickMode === "start" ? "start" : "destination"}.
              </p>
            )}

            <fieldset className="directions-options">
              <legend>Route options</legend>
              <label>
                <input type="checkbox" checked={options.stepFree} onChange={() => toggleOption("stepFree")} />
                Step-free (no stairs)
              </label>
              <label>
                <input type="checkbox" checked={options.avoidSteep} onChange={() => toggleOption("avoidSteep")} />
                Avoid steep slopes (over 5%)
              </label>
              <p className="directions-note">Closed paths are avoided. Construction and parking zones do not affect route selection.</p>
              <p className="directions-note">
                Routes follow UMBC&apos;s 2025 Accessible Routes Map. Positions are approximate.
              </p>
            </fieldset>

            <div className="directions-actions">
              <button
                type="button"
                className="primary"
                onClick={getDirections}
                disabled={!graph}
              >
                {graph ? "Get directions" : loadError ? "Directions unavailable" : "Loading paths…"}
              </button>
              <button type="button" onClick={clearAll}>
                Clear
              </button>
            </div>

            <div aria-live="polite">
              {message && <p className="directions-error">{message}</p>}
              {result && (
                <div className="directions-result">
                  <p className="result-summary">
                    <strong>{formatDistance(result.distance)}</strong> · about {result.minutes} min
                    {options.stepFree ? " (step-free)" : ""}
                  </p>
                  <ol className="result-steps">
                    {result.steps.map((step, i) => (
                      <li key={i} className={`step-${step.kind}`}>
                        <span>{step.text}</span>
                        {step.distance > 0 && <span className="step-distance">{formatDistance(step.distance)}</span>}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>

            <label className="directions-showpaths">
              <input type="checkbox" checked={showPaths} onChange={() => setShowPaths((s) => !s)} />
              Show path network
            </label>
            {showPaths && (
              <ul className="paths-legend">
                <li><span style={{ background: "#4fc3f7" }} /> Accessible route</li>
                <li><span style={{ background: "#ff9800" }} /> Through a building</li>
                <li><span style={{ background: "#00c853" }} /> Pedestrian bridge</li>
                <li><span style={{ background: "#2e7d32" }} /> Ramp</li>
                <li><span style={{ background: "#d32f2f" }} /> Stairs</li>
                <li><span style={{ background: "#ef6c00" }} /> Steep (over 5%)</li>
                <li><span style={{ background: "#757575" }} /> Closed</li>
              </ul>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}

export default ExploreMap;