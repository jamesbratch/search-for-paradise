// DEV ONLY (used by /dev/map-styles). The app's look (A, Tropical, from map-style.ts)
// beside the two that lost, B and C, for comparison. All adjust OpenFreeMap's liberty.

import type { StyleSpecification } from "maplibre-gl";
import {
  adjustStyle as adjustLiberty,
  contrastChecks as checksFor,
  type Palette,
  TROPICAL,
} from "@/lib/map-style";

export { contrast, ROADS_FROM_ZOOM } from "@/lib/map-style";
export type { Palette };

export const LIBERTY_STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export type Variant = { id: "tropical" | "clean" | "night"; letter: string; name: string; palette: Palette };

export const VARIANTS: Variant[] = [
  {
    id: "tropical",
    letter: "A",
    name: "Tropical",
    palette: TROPICAL,
  },
  {
    id: "clean",
    letter: "B",
    name: "Clean",
    palette: {
      land: "#f1f2f4",
      water: "#cfe1f2",
      waterLine: "#b5d0ea",
      park: "#e3eadf",
      wood: "#e1e8dd",
      sand: "#efede6",
      built: "#e6e8eb",
      boundary: "#a8b0bb",
      road: { fill: "#ffffff", casing: "#d9dde3" },
      labelText: "#4b5563",
      labelHalo: "#f8fafc",
      waterLabel: "#3d5b7a",
      relief: 0.08,
      route: "#1e3a8a",
      routeCasing: "#ffffff",
      pin: "#1e3a8a",
      pinSelected: "#1e3a8a",
      placePin: "#1e3a8a",
      pinRing: "#1e3a8a",
      pinText: "#ffffff",
      pinLabelBg: "#ffffff",
      pinLabelText: "#0f172a",
      iconBg: "#ffffff",
      iconBorder: "#1e3a8a",
    },
  },
  {
    id: "night",
    letter: "C",
    name: "Night",
    palette: {
      land: "#1e2636",
      water: "#0d1626",
      waterLine: "#16233a",
      park: "#1f2e2c",
      wood: "#1f2d2b",
      sand: "#262d3a",
      built: "#252e40",
      boundary: "#4b5871",
      road: { fill: "#334056", casing: "#1a2232" },
      labelText: "#b8c2d6",
      labelHalo: "#0d1626",
      waterLabel: "#6f86ad",
      relief: 0,
      route: "#fbbf24",
      routeCasing: "#0d1626",
      pin: "#fbbf24",
      pinSelected: "#fbbf24",
      placePin: "#fbbf24",
      pinRing: "#fbbf24",
      pinText: "#1c1917",
      pinLabelBg: "#0f172a",
      pinLabelText: "#fde68a",
      iconBg: "#0f172a",
      iconBorder: "#fbbf24",
    },
  },
];

export const adjustStyle = (liberty: StyleSpecification, variant: Variant) =>
  adjustLiberty(liberty, variant.palette);

export const contrastChecks = (variant: Variant) => checksFor(variant.palette);
