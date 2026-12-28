import { TROPICAL } from "@/lib/map-style";
import { routeSketch, SKETCH } from "@/lib/route-sketch";
import type { Place } from "@/lib/types";

/** The route as a still drawing in the map's colours. Made on the server; nothing to load in the browser. */
export function RouteSketch({ stops }: { stops: Place[] }) {
  const { dots, path, radius } = routeSketch(stops);
  return (
    <svg
      role="img"
      aria-label={`Route: ${stops.map((s) => s.name).join(", ")}`}
      viewBox={`0 0 ${SKETCH.width} ${SKETCH.height}`}
      className="block w-full rounded-t-xl"
      style={{ background: TROPICAL.water }}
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
  );
}
