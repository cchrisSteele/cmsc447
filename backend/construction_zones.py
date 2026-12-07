import math
from datetime import date


ALLOWED_STATUSES = {"planned", "active", "completed"}
MAX_NAME_LENGTH = 100
MAX_DESCRIPTION_LENGTH = 2000
MAX_POLYGON_VERTICES = 2000


class ZoneValidationError(ValueError):
    pass


def _orientation(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _on_segment(a, b, point):
    return (
        min(a[0], b[0]) <= point[0] <= max(a[0], b[0])
        and min(a[1], b[1]) <= point[1] <= max(a[1], b[1])
        and abs(_orientation(a, b, point)) <= 1e-12
    )


def _segments_intersect(a, b, c, d):
    ab_c = _orientation(a, b, c)
    ab_d = _orientation(a, b, d)
    cd_a = _orientation(c, d, a)
    cd_b = _orientation(c, d, b)

    if ((ab_c > 0 and ab_d < 0) or (ab_c < 0 and ab_d > 0)) and (
        (cd_a > 0 and cd_b < 0) or (cd_a < 0 and cd_b > 0)
    ):
        return True

    return (
        (abs(ab_c) <= 1e-12 and _on_segment(a, b, c))
        or (abs(ab_d) <= 1e-12 and _on_segment(a, b, d))
        or (abs(cd_a) <= 1e-12 and _on_segment(c, d, a))
        or (abs(cd_b) <= 1e-12 and _on_segment(c, d, b))
    )


def _validate_ring(raw_ring, ring_index):
    if not isinstance(raw_ring, list) or len(raw_ring) < 4:
        raise ZoneValidationError(f"Ring {ring_index + 1} needs at least four positions")

    ring = []
    for position in raw_ring:
        if (
            not isinstance(position, list)
            or len(position) != 2
            or any(isinstance(value, bool) or not isinstance(value, (int, float)) for value in position)
        ):
            raise ZoneValidationError("Polygon positions must be [longitude, latitude] pairs")

        longitude, latitude = position
        if (
            (isinstance(longitude, float) and not math.isfinite(longitude))
            or (isinstance(latitude, float) and not math.isfinite(latitude))
            or not -180 <= longitude <= 180
            or not -90 <= latitude <= 90
        ):
            raise ZoneValidationError("Polygon coordinates must be finite geographic coordinates")
        ring.append((longitude, latitude))

    if ring[0] != ring[-1]:
        raise ZoneValidationError(f"Ring {ring_index + 1} must be closed")
    if len(set(ring[:-1])) < 3:
        raise ZoneValidationError(f"Ring {ring_index + 1} must have at least three distinct positions")

    area = sum(
        ring[index][0] * ring[index + 1][1] - ring[index + 1][0] * ring[index][1]
        for index in range(len(ring) - 1)
    )
    if abs(area) <= 1e-12:
        raise ZoneValidationError(f"Ring {ring_index + 1} must enclose an area")

    edge_count = len(ring) - 1
    for first in range(edge_count):
        for second in range(first + 1, edge_count):
            if second == first + 1 or (first == 0 and second == edge_count - 1):
                continue
            if _segments_intersect(
                ring[first], ring[first + 1], ring[second], ring[second + 1]
            ):
                raise ZoneValidationError(f"Ring {ring_index + 1} cannot cross itself")
    return ring


def _point_in_ring(point, ring):
    inside = False
    x, y = point
    for index in range(len(ring) - 1):
        first = ring[index]
        second = ring[index + 1]
        if _on_segment(first, second, point):
            return True
        if (first[1] > y) != (second[1] > y):
            crossing_x = (second[0] - first[0]) * (y - first[1]) / (second[1] - first[1]) + first[0]
            if x < crossing_x:
                inside = not inside
    return inside


def _validate_polygon_geometry(geometry):
    if not isinstance(geometry, dict) or geometry.get("type") != "Polygon":
        raise ZoneValidationError("Geometry must be a GeoJSON Polygon")

    coordinates = geometry.get("coordinates")
    if not isinstance(coordinates, list) or not coordinates:
        raise ZoneValidationError("Polygon coordinates must contain an outer ring")
    vertex_count = sum(len(ring) if isinstance(ring, list) else 0 for ring in coordinates)
    if vertex_count > MAX_POLYGON_VERTICES:
        raise ZoneValidationError(f"Polygon cannot exceed {MAX_POLYGON_VERTICES} positions")

    rings = [_validate_ring(ring, index) for index, ring in enumerate(coordinates)]
    outer = rings[0]
    for hole_index, hole in enumerate(rings[1:], start=1):
        if not _point_in_ring(hole[0], outer):
            raise ZoneValidationError(f"Interior ring {hole_index + 1} must be inside the outer ring")
        for index in range(len(hole) - 1):
            for outer_index in range(len(outer) - 1):
                if _segments_intersect(
                    hole[index], hole[index + 1],
                    outer[outer_index], outer[outer_index + 1],
                ):
                    raise ZoneValidationError(f"Interior ring {hole_index + 1} cannot cross the outer ring")
        for previous_hole in rings[1:hole_index + 1]:
            if (
                _point_in_ring(hole[0], previous_hole)
                or _point_in_ring(previous_hole[0], hole)
            ):
                raise ZoneValidationError("Interior rings cannot overlap")
            for index in range(len(hole) - 1):
                for previous_edge in range(len(previous_hole) - 1):
                    if _segments_intersect(
                        hole[index],
                        hole[index + 1],
                        previous_hole[previous_edge],
                        previous_hole[previous_edge + 1],
                    ):
                        raise ZoneValidationError("Interior rings cannot overlap")
    return {
        "type": "Polygon",
        "coordinates": [[[longitude, latitude] for longitude, latitude in ring] for ring in rings],
    }


def _optional_date(value, field_name):
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ZoneValidationError(f"{field_name} must be an ISO date")
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as error:
        raise ZoneValidationError(f"{field_name} must be an ISO date") from error


def validate_zone_payload(payload):
    if not isinstance(payload, dict):
        raise ZoneValidationError("JSON object required")

    name = payload.get("name")
    description = payload.get("description")
    if not isinstance(name, str) or not name.strip() or len(name.strip()) > MAX_NAME_LENGTH:
        raise ZoneValidationError(f"Name is required and must be at most {MAX_NAME_LENGTH} characters")
    if (
        not isinstance(description, str)
        or not description.strip()
        or len(description.strip()) > MAX_DESCRIPTION_LENGTH
    ):
        raise ZoneValidationError(
            f"Description is required and must be at most {MAX_DESCRIPTION_LENGTH} characters"
        )

    status = payload.get("status", "active")
    if not isinstance(status, str) or status not in ALLOWED_STATUSES:
        raise ZoneValidationError("Status must be planned, active, or completed")
    start_date = _optional_date(payload.get("start_date"), "start_date")
    end_date = _optional_date(payload.get("end_date"), "end_date")
    if start_date and end_date and end_date < start_date:
        raise ZoneValidationError("end_date cannot be before start_date")

    return {
        "name": name.strip(),
        "description": description.strip(),
        "geometry_json": _validate_polygon_geometry(payload.get("geometry")),
        "status": status,
        "start_date": start_date,
        "end_date": end_date,
    }
