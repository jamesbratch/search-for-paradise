import { TROPICAL } from "@/lib/map-style";
import { routeSketch, SKETCH } from "@/lib/route-sketch";
import type { Place } from "@/lib/types";
import { MapBackdrop } from "./MapBackdrop";

/**
 * A small still map of a trip: its numbered pins in order. The route is drawn on the server,
 * in the map's colours; the map itself comes in behind it once it is on screen.
 */
export function RoutePreview({ stops }: { stops: Place[] }) {
  const { dots, path, radius, center, zoom } = routeSketch(stops);
  return (
    <div className="relative overflow-hidden" style={{ background: TROPICAL.water, aspectRatio: `${SKETCH.width} / ${SKETCH.height}` }}>
      <MapBackdrop lng={center[0]} lat={center[1]} zoom={zoom} />
      <svg
        role="img"
        aria-label={`Route: ${stops.map((s) => s.name).join(", ")}`}
        viewBox={`0 0 ${SKETCH.width} ${SKETCH.height}`}
        className="absolute inset-0 size-full"
      >
        <g fill="none" strokeLinecap="round">
          <path d={path} stroke={TROPICAL.routeCasing} strokeWidth="5" />
          <path d={path} stroke={TROPICAL.route} strokeWidth="2.5" strokeDasharray="5 4.5" />
        </g>
        <g fill={TROPICAL.pin} stroke={TROPICAL.routeCasing} strokeWidth="2">
          {dots.map(({ x, y }, i) => (
            <circle key={i} cx={x} cy={y} r={radius} />
          ))}
        </g>
        <g fill={TROPICAL.pinText} fontSize={radius + 1} fontWeight="700" textAnchor="middle">
          {dots.map(({ x, y }, i) => (
            <text key={i} x={x} y={y} dy=".35em">
              {i + 1}
            </text>
          ))}
        </g>
      </svg>
    </div>
  );
}
