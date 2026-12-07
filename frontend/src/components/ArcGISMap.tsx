
import { useCallback, useEffect, useRef } from "react";
import Graphic from "@arcgis/core/Graphic";
import Point from "@arcgis/core/geometry/Point";
import Extent from "@arcgis/core/geometry/Extent";
import { geographicToWebMercator } from "@arcgis/core/geometry/support/webMercatorUtils";
import * as centroidOperator from "@arcgis/core/geometry/operators/centroidOperator.js";
import GraphicsLayer from "@arcgis/core/layers/GraphicsLayer";
import GroupLayer from "@arcgis/core/layers/GroupLayer";
import FeatureLayer from "@arcgis/core/layers/FeatureLayer";
import PictureMarkerSymbol from "@arcgis/core/symbols/PictureMarkerSymbol";
import SimpleMarkerSymbol from "@arcgis/core/symbols/SimpleMarkerSymbol";
import type Map from "@arcgis/core/Map";
import type MapView from "@arcgis/core/views/MapView";
import type Layer from "@arcgis/core/layers/Layer";
import {
  FACILITY_LAYERS,
  type FacilityLayerId,
  type FacilityPin,
  type PinLocation,
} from "../types/facilities";
import "./ArcGISMap.css";

type ArcGISMapProps = {
  selectedLayers?: FacilityLayerId[];
  pins?: FacilityPin[];
  draftLocation?: PinLocation | null;
  isPlacingPin?: boolean;
  onPickLocation?: (location: PinLocation) => void;
};

type MapElement = HTMLElement & {
  ready: boolean;
  map: Map;
  view: MapView;
  viewOnReady: () => Promise<void>;
};

type PublishedLayer = {
  layer: Layer;
  category: FacilityLayerId;
};

type PinLayers = Record<FacilityLayerId, GraphicsLayer> & {
  preview: GraphicsLayer;
};

const PIN_COLORS: Record<FacilityLayerId, string> = {
  construction: "#e87924",
  buildings: "#f5b800",
  parking: "#3478c0",
};

const UMBC_BUILDINGS_URL =
  "https://services1.arcgis.com/FLgshDLgxaIsVNWq/ArcGIS/rest/services/ChrisColeman_UMBC_WFL1/FeatureServer/5";

const UMBC_EXTENT = new Extent({
  xmin: -76.717,
  ymin: 39.2505,
  xmax: -76.7065,
  ymax: 39.2595,
  spatialReference: { wkid: 4326 },
});

// -------------------------------------------------------
// FACILITIES PIN SYMBOLS
// -------------------------------------------------------

function pinSymbol(color: string): PictureMarkerSymbol {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="48" viewBox="0 0 36 48"><path d="M18 2C9.2 2 2 9.2 2 18c0 12 16 27.5 16 27.5S34 30 34 18C34 9.2 26.8 2 18 2Z" fill="${color}" stroke="#222222" stroke-width="1.8"/><circle cx="18" cy="18" r="6.5" fill="#ffffff"/></svg>`;

  return new PictureMarkerSymbol({
    url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
    width: 27,
    height: 36,
    yoffset: 16,
  });
}

function makePinGraphic(pin: FacilityPin): Graphic {
  return new Graphic({
    geometry: new Point({
      longitude: pin.longitude,
      latitude: pin.latitude,
    }),
    symbol: pinSymbol(PIN_COLORS[pin.layerId]),
    attributes: {
      name: pin.name,
      description: pin.description,
    },
    popupTemplate: {
      title: "{name}",
      content: [
        {
          type: "fields",
          fieldInfos: [
            { fieldName: "description", label: "Description" },
          ],
        },
      ],
    },
  });
}

// -------------------------------------------------------
// PUBLISHED LAYERS
// -------------------------------------------------------

function getOperationalLayers(map: Map): Layer[] {
  const result: Layer[] = [];

  function visit(layer: Layer) {
    result.push(layer);

    if (layer instanceof GroupLayer) {
      layer.layers.forEach(visit);
    }
  }

  map.layers.forEach(visit);

  return result;
}

function publishedCategory(layer: Layer): FacilityLayerId | null {
  const title = (layer.title ?? "").toLowerCase();

  if (/construction|work zones?|road closures?/.test(title)) {
    return "construction";
  }

  if (/\bbuildings?\b|campus structures?/.test(title)) {
    return "buildings";
  }

  if (/\bparking\b/.test(title)) {
    return "parking";
  }

  return null;
}

// -------------------------------------------------------
// MAIN ARCGIS MAP COMPONENT
// -------------------------------------------------------

function ArcGISMap({
  selectedLayers,
  pins,
  draftLocation = null,
  isPlacingPin = false,
  onPickLocation,
}: ArcGISMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pinLayersRef = useRef<PinLayers | null>(null);
  const publishedLayersRef = useRef<PublishedLayer[]>([]);
  const selectedLayersRef = useRef(selectedLayers ?? []);
  const pinsRef = useRef(pins ?? []);
  const draftLocationRef = useRef(draftLocation);
  const isPlacingPinRef = useRef(isPlacingPin);
  const onPickLocationRef = useRef(onPickLocation);

  selectedLayersRef.current = selectedLayers ?? [];
  pinsRef.current = pins ?? [];
  draftLocationRef.current = draftLocation;
  isPlacingPinRef.current = isPlacingPin;
  onPickLocationRef.current = onPickLocation;

  // -------------------------------------------------------
  // MAP EXTENT
  // -------------------------------------------------------

  useEffect(() => {
    const mapElement = containerRef.current?.querySelector(
      "arcgis-map"
    ) as MapElement | null;

    if (!mapElement) return;

    let disposed = false;

    void mapElement.viewOnReady().then(() => {
      if (disposed || !mapElement.view) return;

      const view = mapElement.view;

      view.constraints.geometry = geographicToWebMercator(UMBC_EXTENT);
      view.constraints.rotationEnabled = false;

      view
        .goTo(UMBC_EXTENT, { animate: false })
        .then(() => {
          if (!disposed) {
            view.constraints.minScale = view.scale;
          }
        })
        .catch(() => {});
    }).catch((error: unknown) => {
      if (!disposed) {
        console.error("Unable to set the UMBC map extent:", error);
      }
    });

    return () => {
      disposed = true;
    };
  }, []);

  // -------------------------------------------------------
  // UMBC BUILDING MARKERS
  // -------------------------------------------------------

  useEffect(() => {
    const mapElement = containerRef.current?.querySelector(
      "arcgis-map"
    ) as MapElement | null;

    if (!mapElement) return;

    let disposed = false;
    let buildingsLayer: GraphicsLayer | null = null;

    void mapElement.viewOnReady().then(async () => {
      if (disposed || !mapElement.map) return;

      buildingsLayer = new GraphicsLayer({
        title: "UMBC Building Markers",
        visible: true,
      });

      mapElement.map.add(buildingsLayer);

      try {
        const source = new FeatureLayer({
          url: UMBC_BUILDINGS_URL,
          outFields: ["BUILD_ID"],
        });

        await source.load();

        if (disposed) return;

        const result = await source.queryFeatures({
          where: "1=1",
          outFields: ["BUILD_ID"],
          returnGeometry: true,
          outSpatialReference: { wkid: 4326 },
        });

        if (disposed || !buildingsLayer) return;

        const buildingGraphics: Graphic[] = [];

        for (const feature of result.features) {
          if (disposed) return;

          const center = centroidOperator.execute(feature.geometry);

          if (!center) continue;

          const longitude = center.x;
          const latitude = center.y;

          if (
            !Number.isFinite(longitude) ||
            !Number.isFinite(latitude)
          ) {
            continue;
          }

          buildingGraphics.push(
            new Graphic({
              geometry: new Point({
                longitude,
                latitude,
                spatialReference: { wkid: 4326 },
              }),

              symbol: new SimpleMarkerSymbol({
                style: "circle",
                color: "#f5b800",
                size: 11,
                outline: {
                  color: "#222222",
                  width: 1.5,
                },
              }),

              attributes: {
                buildingId: feature.attributes.BUILD_ID,
              },
            })
          );
        }

        if (disposed || !buildingsLayer) return;

        buildingsLayer.addMany(buildingGraphics);

        console.log(
          `Loaded ${buildingGraphics.length} UMBC building markers.`
        );
      } catch (error) {
        if (!disposed) {
          console.error(
            "Unable to load UMBC building markers:",
            error
          );
        }
      }
    }).catch((error: unknown) => {
      if (!disposed) {
        console.error(
          "Unable to initialize the building marker layer:",
          error
        );
      }
    });

    return () => {
      disposed = true;

      if (buildingsLayer) {
        mapElement.map?.remove(buildingsLayer);
        buildingsLayer = null;
      }
    };
  }, []);

  // -------------------------------------------------------
  // LIVE GPS
  // -------------------------------------------------------

  useEffect(() => {
    const mapElement = containerRef.current?.querySelector(
      "arcgis-map"
    ) as MapElement | null;

    if (!mapElement) return;

    if (!("geolocation" in navigator)) {
      console.warn("This browser doesn't support location.");
      return;
    }

    let disposed = false;
    let watchId: number | null = null;

    const locationLayer = new GraphicsLayer({
      title: "My Location",
      listMode: "hide",
    });

    void mapElement.viewOnReady().then(() => {
      if (disposed || !mapElement.map) return;

      mapElement.map.add(locationLayer);

      watchId = navigator.geolocation.watchPosition(
        (position) => {
          if (disposed) return;

          const { latitude, longitude, accuracy } = position.coords;

          locationLayer.removeAll();

          locationLayer.add(
            new Graphic({
              geometry: new Point({
                latitude,
                longitude,
              }),

              symbol: new SimpleMarkerSymbol({
                color: "#1a73e8",
                size: 14,
                outline: {
                  color: "#ffffff",
                  width: 3,
                },
              }),

              attributes: {
                accuracy: Math.round(accuracy),
              },

              popupTemplate: {
                title: "You are here",
                content: "Accurate to about {accuracy} m",
              },
            })
          );
        },
        (error) => {
          console.warn("Location unavailable:", error.message);
        },
        {
          enableHighAccuracy: true,
          maximumAge: 5000,
          timeout: 20000,
        }
      );
    }).catch(() => {});

    return () => {
      disposed = true;

      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
      }

      mapElement.map?.remove(locationLayer);
    };
  }, []);

  // -------------------------------------------------------
  // FACILITIES PIN GRAPHICS
  // -------------------------------------------------------

  const updateGraphics = useCallback(() => {
    const layers = pinLayersRef.current;

    if (!layers) return;

    for (const definition of FACILITY_LAYERS) {
      const category = definition.id;
      const layer = layers[category];

      layer.visible = selectedLayersRef.current.includes(category);
      layer.removeAll();

      layer.addMany(
        pinsRef.current
          .filter((pin) => pin.layerId === category)
          .map(makePinGraphic)
      );
    }

    const draft = draftLocationRef.current;

    layers.preview.removeAll();

    if (draft) {
      layers.preview.add(
        new Graphic({
          geometry: new Point({
            longitude: draft.longitude,
            latitude: draft.latitude,
          }),
          symbol: pinSymbol("#f5b800"),
        })
      );
    }

    for (const { layer, category } of publishedLayersRef.current) {
      layer.visible = selectedLayersRef.current.includes(category);
    }
  }, []);

  useEffect(() => {
    updateGraphics();
  }, [pins, selectedLayers, draftLocation, updateGraphics]);

  // -------------------------------------------------------
  // FACILITIES MAP INITIALIZATION AND PIN PLACEMENT
  // -------------------------------------------------------

  useEffect(() => {
    if (!selectedLayers || !pins) return;

    const mapElement = containerRef.current?.querySelector(
      "arcgis-map"
    ) as MapElement | null;

    if (!mapElement) return;

    let disposed = false;
    let activeMap: Map | null = null;

    const handleClick = (event: Event) => {
      if (!isPlacingPinRef.current) return;

      const click = event as CustomEvent<{ mapPoint?: Point }>;
      const point = click.detail?.mapPoint;

      if (
        !point ||
        !Number.isFinite(point.latitude) ||
        !Number.isFinite(point.longitude)
      ) {
        return;
      }

      event.preventDefault();

      onPickLocationRef.current?.({
        latitude: point.latitude,
        longitude: point.longitude,
      });
    };

    mapElement.addEventListener("arcgisViewClick", handleClick);

    void mapElement.viewOnReady().then(() => {
      if (disposed || !mapElement.map) return;

      activeMap = mapElement.map;

      publishedLayersRef.current = getOperationalLayers(activeMap)
        .map((layer): PublishedLayer | null => {
          const category = publishedCategory(layer);

          return category ? { layer, category } : null;
        })
        .filter(
          (entry): entry is PublishedLayer => entry !== null
        );

      const newLayers = {} as PinLayers;

      for (const definition of FACILITY_LAYERS) {
        const layer = new GraphicsLayer({
          title: `${definition.label} (Facilities Pins)`,
        });

        activeMap.add(layer);
        newLayers[definition.id] = layer;
      }

      newLayers.preview = new GraphicsLayer({
        title: "Pin Placement Preview",
      });

      activeMap.add(newLayers.preview);

      pinLayersRef.current = newLayers;

      updateGraphics();
    }).catch((error: unknown) => {
      if (!disposed) {
        console.error(
          "Unable to initialize Facilities map pins:",
          error
        );
      }
    });

    return () => {
      disposed = true;

      mapElement.removeEventListener(
        "arcgisViewClick",
        handleClick
      );

      const layers = pinLayersRef.current;

      if (layers && activeMap) {
        for (const definition of FACILITY_LAYERS) {
          activeMap.remove(layers[definition.id]);
        }

        activeMap.remove(layers.preview);
      }

      pinLayersRef.current = null;
      publishedLayersRef.current = [];
    };

    // Set up the ArcGIS view only once. State updates are handled by refs above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(selectedLayers && pins), updateGraphics]);

  return (
    <div ref={containerRef} className="arcgis-map-wrapper">
      <arcgis-map item-id="13b1e7a70fdf45c6a1295591fd2497b7">
        <arcgis-zoom slot="top-left" />
      </arcgis-map>
    </div>
  );
}

export default ArcGISMap;
