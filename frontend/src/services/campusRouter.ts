
// Accessible walking directions for UMBC.
//
// Campus paths are line features (from an ArcGIS feature layer or a GeoJSON file).
// Each path can have these fields (any capitalization):
//   name    text     "Academic Row", "Library Pond Path" ... shown in the directions
//   stairs  0 / 1    1 = has steps
//   ramp    0 / 1    1 = ADA ramp
//   slope   number   running slope in percent (e.g. 3.5)
//   closed  0 / 1    1 = closed (construction, etc.) — always avoided
//   kind    text     optional: "indoor" (accessible route through a building) or "bridge"
//
// Lines connect wherever they share a vertex, so turn snapping on when you draw them.

export type LonLat = [number, number];

export type PathProps = {
  name: string;
  stairs: boolean;
  ramp: boolean;
  slope: number;
  closed: boolean;
  kind: "route" | "indoor" | "bridge";
};

export type PathSegment = {
  coords: LonLat[];
  props: PathProps;
};

export type RouteOptions = {
  stepFree: boolean; // never use stairs
  avoidSteep: boolean; // no slopes over 5% (ADA ramps up to 8.33% are allowed)
};

export type RouteStep = {
  text: string;
  distance: number; // meters
  kind: "start" | "walk" | "stairs" | "ramp" | "indoor" | "bridge" | "arrive";
};

export type RouteResult = {
  coords: LonLat[]; // full route line, start to end
  distance: number; // meters
  minutes: number;
  steps: RouteStep[];
};

export const MAX_SLOPE = 5;
export const MAX_RAMP_SLOPE = 8.33;
const MAX_SNAP_METERS = 200;
const WALK_SPEED = 1.34; // m/s, typical walking pace
const WHEELCHAIR_SPEED = 1.0; // m/s, used when step-free is on

type Edge = { to: number; length: number; props: PathProps };

// ---------- small geo helpers ----------

export function distanceMeters(a: LonLat, b: LonLat): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLon = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function bearing(a: LonLat, b: LonLat): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b[0] - a[0])) * Math.cos(toRad(b[1]));
  const x =
    Math.cos(toRad(a[1])) * Math.sin(toRad(b[1])) -
    Math.sin(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.cos(toRad(b[0] - a[0]));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function compass(deg: number): string {
  const dirs = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  return dirs[Math.round(deg / 45) % 8];
}

function turnWord(fromDeg: number, toDeg: number): string {
  const diff = ((toDeg - fromDeg + 540) % 360) - 180; // -180..180
  if (diff > 135 || diff < -135) return "Make a U-turn onto";
  if (diff > 30) return "Turn right onto";
  if (diff < -30) return "Turn left onto";
  return "Continue onto";
}

export function formatDistance(meters: number): string {
  const feet = meters * 3.28084;
  if (feet < 1000) return `${Math.max(10, Math.round(feet / 10) * 10)} ft`;
  return `${(meters / 1609.34).toFixed(2)} mi`;
}

// ---------- reading path data ----------

function toBool(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") return ["1", "true", "yes", "y"].includes(value.trim().toLowerCase());
  return false;
}

export function normalizeProps(raw: Record<string, unknown> | null | undefined): PathProps {
  const lower: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw ?? {})) lower[key.toLowerCase()] = value;
  const slope = Number(lower.slope);
  const kind = String(lower.kind ?? "").toLowerCase();
  return {
    name: typeof lower.name === "string" && lower.name.trim() ? lower.name.trim() : "",
    stairs: toBool(lower.stairs),
    ramp: toBool(lower.ramp),
    slope: Number.isFinite(slope) ? Math.abs(slope) : 0,
    closed: toBool(lower.closed),
    kind: kind === "indoor" || kind === "bridge" ? kind : "route",
  };
}

type GeoJSONFeature = {
  geometry: { type: string; coordinates: unknown } | null;
  properties: Record<string, unknown> | null;
};

export function segmentsFromGeoJSON(data: { features?: GeoJSONFeature[] }): PathSegment[] {
  const segments: PathSegment[] = [];
  for (const feature of data.features ?? []) {
    const geometry = feature.geometry;
    if (!geometry) continue;
    const props = normalizeProps(feature.properties);
    const lines =
      geometry.type === "LineString"
        ? [geometry.coordinates as LonLat[]]
        : geometry.type === "MultiLineString"
          ? (geometry.coordinates as LonLat[][])
          : [];
    for (const line of lines) {
      if (line.length >= 2) segments.push({ coords: line.map((c) => [c[0], c[1]]), props });
    }
  }
  return segments;
}

// ---------- the graph ----------

export class CampusGraph {
  private nodes: LonLat[] = [];
  private index = new Map<string, number>();
  private adj: Edge[][] = [];
  private mainNetwork = new Set<number>();
  readonly segments: PathSegment[];

  constructor(segments: PathSegment[]) {
    this.segments = segments;
    for (const segment of segments) {
      for (let i = 0; i < segment.coords.length - 1; i++) {
        const a = this.nodeId(segment.coords[i]);
        const b = this.nodeId(segment.coords[i + 1]);
        if (a === b) continue;
        const length = distanceMeters(this.nodes[a], this.nodes[b]);
        this.adj[a].push({ to: b, length, props: segment.props });
        this.adj[b].push({ to: a, length, props: segment.props });
      }
    }
    this.findMainNetwork();
  }

  // Start/end points snap only to the biggest connected network, so a stray
  // disconnected stub can't cause "no route found".
  private findMainNetwork() {
    const seen = new Int32Array(this.nodes.length).fill(-1);
    let bestSize = 0;
    let bestId = -1;
    for (let startId = 0; startId < this.nodes.length; startId++) {
      if (seen[startId] !== -1) continue;
      const stack = [startId];
      seen[startId] = startId;
      let size = 0;
      while (stack.length) {
        const id = stack.pop()!;
        size++;
        for (const edge of this.adj[id]) {
          if (seen[edge.to] === -1) {
            seen[edge.to] = startId;
            stack.push(edge.to);
          }
        }
      }
      if (size > bestSize) {
        bestSize = size;
        bestId = startId;
      }
    }
    for (let id = 0; id < this.nodes.length; id++) if (seen[id] === bestId) this.mainNetwork.add(id);
  }

  get nodeCount(): number {
    return this.nodes.length;
  }

  // Vertices within ~10 cm are treated as the same point, so snapped lines connect.
  private nodeId(coord: LonLat): number {
    const key = `${coord[0].toFixed(6)},${coord[1].toFixed(6)}`;
    let id = this.index.get(key);
    if (id === undefined) {
      id = this.nodes.length;
      this.nodes.push([coord[0], coord[1]]);
      this.adj.push([]);
      this.index.set(key, id);
    }
    return id;
  }

  private allowed(props: PathProps, options: RouteOptions): boolean {
    if (props.closed) return false;
    if (options.stepFree && props.stairs) return false;
    if (options.avoidSteep) {
      const limit = props.ramp ? MAX_RAMP_SLOPE : MAX_SLOPE;
      if (props.slope > limit) return false;
    }
    return true;
  }

  // Closest spot on any usable path line (not just the closest vertex), so a
  // trip starts on the path you're actually standing next to.
  private nearestSpot(point: LonLat, options: RouteOptions): Spot | null {
    const kx = 111320 * Math.cos((point[1] * Math.PI) / 180);
    const ky = 110574;
    const local = (c: LonLat): [number, number] => [(c[0] - point[0]) * kx, (c[1] - point[1]) * ky];
    let best: Spot | null = null;
    for (const a of this.mainNetwork) {
      for (const edge of this.adj[a]) {
        const b = edge.to;
        if (b < a || !this.allowed(edge.props, options)) continue; // each edge once
        const [ax, ay] = local(this.nodes[a]);
        const [bx, by] = local(this.nodes[b]);
        const dx = bx - ax, dy = by - ay;
        const len2 = dx * dx + dy * dy || 1e-9;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
        const px = ax + t * dx, py = ay + t * dy;
        const dist = Math.hypot(px, py);
        if (!best || dist < best.dist) {
          best = {
            a, b, t, dist, length: edge.length, props: edge.props,
            point: [point[0] + px / kx, point[1] + py / ky],
          };
        }
      }
    }
    return best;
  }

  route(start: LonLat, end: LonLat, options: RouteOptions): RouteResult | { error: string } {
    if (this.nodes.length === 0) return { error: "No campus paths are loaded yet." };

    const s = this.nearestSpot(start, options);
    const e = this.nearestSpot(end, options);
    if (!s || s.dist > MAX_SNAP_METERS) return { error: "Your start is too far from a mapped campus path." };
    if (!e || e.dist > MAX_SNAP_METERS) return { error: "Your destination is too far from a mapped campus path." };

    const speed = options.stepFree ? WHEELCHAIR_SPEED : WALK_SPEED;
    const finish = (pathCoords: LonLat[], edgePath: Edge[], along: number): RouteResult => {
      const distance = s.dist + along + e.dist;
      return {
        coords: [start, ...pathCoords, end],
        distance,
        minutes: Math.max(1, Math.round(distance / speed / 60)),
        steps: buildSteps(pathCoords, edgePath, s.dist, e.dist),
      };
    };

    // Start and end on the same stretch of path: just walk along it.
    if ((s.a === e.a && s.b === e.b) || (s.a === e.b && s.b === e.a)) {
      const tE = s.a === e.a ? e.t : 1 - e.t;
      const along = Math.abs(tE - s.t) * s.length;
      const fake: Edge = { to: -1, length: along, props: s.props };
      return finish([s.point, e.point], [fake], along);
    }

    // Dijkstra from both ends of the start edge, skipping edges these options don't allow.
    const n = this.nodes.length;
    const dist = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const prevEdge: (Edge | null)[] = new Array(n).fill(null);
    const heap = new MinHeap();
    const seed = (id: number, cost: number) => {
      if (cost < dist[id]) {
        dist[id] = cost;
        heap.push(id, cost);
      }
    };
    seed(s.a, s.t * s.length);
    seed(s.b, (1 - s.t) * s.length);

    const doneA = () => dist[e.a] + e.t * e.length;
    const doneB = () => dist[e.b] + (1 - e.t) * e.length;
    while (heap.size > 0) {
      const { id, cost } = heap.pop()!;
      if (cost > dist[id]) continue;
      if (cost > Math.min(doneA(), doneB())) break; // nothing left can beat the best finish
      for (const edge of this.adj[id]) {
        if (!this.allowed(edge.props, options)) continue;
        const next = cost + edge.length;
        if (next < dist[edge.to]) {
          dist[edge.to] = next;
          prev[edge.to] = id;
          prevEdge[edge.to] = edge;
          heap.push(edge.to, next);
        }
      }
    }

    const viaA = doneA() <= doneB();
    const endNode = viaA ? e.a : e.b;
    const total = viaA ? doneA() : doneB();
    if (!Number.isFinite(total)) {
      return {
        error: options.stepFree || options.avoidSteep
          ? "No route matches these options. Try turning an option off."
          : "No route found between these points.",
      };
    }

    // Walk back from the end to rebuild the path.
    const nodePath: number[] = [];
    const edgePath: Edge[] = [];
    for (let id = endNode; id !== -1; id = prev[id]) {
      nodePath.push(id);
      if (prevEdge[id]) edgePath.push(prevEdge[id]!);
    }
    nodePath.reverse();
    edgePath.reverse();

    const firstNode = nodePath[0];
    const startPiece: Edge = { to: firstNode, length: firstNode === s.a ? s.t * s.length : (1 - s.t) * s.length, props: s.props };
    const endPiece: Edge = { to: -1, length: viaA ? e.t * e.length : (1 - e.t) * e.length, props: e.props };
    const pathCoords: LonLat[] = [s.point, ...nodePath.map((id) => this.nodes[id]), e.point];
    return finish(pathCoords, [startPiece, ...edgePath, endPiece], total);
  }
}

type Spot = {
  a: number;
  b: number;
  t: number; // 0 at node a, 1 at node b
  dist: number; // meters from the clicked point to the path
  length: number;
  props: PathProps;
  point: LonLat;
};

// ---------- turn-by-turn ----------

const TURN_DEGREES = 40; // a bend sharper than this starts a new step
const MIN_STEP_METERS = 12; // tiny wiggles get folded into the step before

function stepKind(props: PathProps): RouteStep["kind"] {
  if (props.stairs) return "stairs";
  if (props.kind === "indoor") return "indoor";
  if (props.kind === "bridge") return "bridge";
  if (props.ramp) return "ramp";
  return "walk";
}

function turnAngle(fromDeg: number, toDeg: number): number {
  return ((toDeg - fromDeg + 540) % 360) - 180; // -180..180, positive = right
}

function buildSteps(coords: LonLat[], edges: Edge[], toPath: number, fromPath: number): RouteStep[] {
  type Group = { name: string; kind: RouteStep["kind"]; distance: number; firstBearing: number; lastBearing: number };
  const groups: Group[] = [];

  edges.forEach((edge, i) => {
    if (edge.length < 0.5) return; // zero-length pieces where a trip starts right on a junction
    const b = bearing(coords[i], coords[i + 1]);
    const kind = stepKind(edge.props);
    const last = groups[groups.length - 1];
    const sameStretch =
      last &&
      last.name === edge.props.name &&
      last.kind === kind &&
      // stairs, ramps, bridges and indoor routes stay one step even if they bend
      (kind !== "walk" || Math.abs(turnAngle(last.lastBearing, b)) < TURN_DEGREES);
    if (sameStretch || (last && edge.length < 3)) {
      last.distance += edge.length;
      last.lastBearing = b;
    } else {
      groups.push({ name: edge.props.name, kind, distance: edge.length, firstBearing: b, lastBearing: b });
    }
  });

  // Fold very short plain-walk pieces into the step before them.
  const merged: Group[] = [];
  for (const group of groups) {
    const prev = merged[merged.length - 1];
    if (prev && group.kind === "walk" && prev.kind === "walk" && group.distance < MIN_STEP_METERS) {
      prev.distance += group.distance;
      prev.lastBearing = group.lastBearing;
    } else {
      merged.push({ ...group });
    }
  }

  const steps: RouteStep[] = [];
  if (toPath > 5) {
    steps.push({ text: "Walk to the nearest accessible path", distance: toPath, kind: "start" });
  }

  merged.forEach((group, i) => {
    const on = group.name ? ` on ${group.name}` : "";
    let text: string;
    if (group.kind === "stairs") text = `Take the stairs${on}`;
    else if (group.kind === "ramp") text = `Take the ramp${on}`;
    else if (group.kind === "indoor") text = "Go through the building on its accessible indoor route";
    else if (group.kind === "bridge") text = "Cross the pedestrian bridge";
    else if (i === 0) text = `Head ${compass(group.firstBearing)}${on}`;
    else {
      const turn = turnWord(merged[i - 1].lastBearing, group.firstBearing);
      text = group.name ? `${turn} ${group.name}` : turn.replace(/ onto$/, "");
    }
    steps.push({ text, distance: group.distance, kind: group.kind });
  });

  steps.push({
    text: fromPath > 5 ? "Leave the path and arrive at your destination" : "Arrive at your destination",
    distance: fromPath > 5 ? fromPath : 0,
    kind: "arrive",
  });
  return steps;
}

// ---------- tiny priority queue for Dijkstra ----------

class MinHeap {
  private items: { id: number; cost: number }[] = [];

  get size(): number {
    return this.items.length;
  }

  push(id: number, cost: number) {
    const items = this.items;
    items.push({ id, cost });
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (items[parent].cost <= items[i].cost) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }

  pop(): { id: number; cost: number } | undefined {
    const items = this.items;
    if (items.length === 0) return undefined;
    const top = items[0];
    const last = items.pop()!;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        if (l < items.length && items[l].cost < items[smallest].cost) smallest = l;
        if (r < items.length && items[r].cost < items[smallest].cost) smallest = r;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}
