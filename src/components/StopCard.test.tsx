import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { KlookDestination } from "@/lib/klook";
import { getPlace } from "@/lib/place-index";
import { StopCard } from "./StopCard";

const place = getPlace("agoda-17198")!;
const noop = () => {};
const render = (klook?: KlookDestination) =>
  renderToStaticMarkup(
    <StopCard number={1} place={place} nights={3} dates={{ checkIn: "2027-02-01", checkOut: "2027-02-04" }} hotelsHref="/trip/hotels" isFirst isLast onChangeNights={noop} onMove={noop} onRemove={noop} klook={klook} />,
  );

// Klook is only ever a link: nothing is asked of it, so nothing on the card can fail to load.
it("has a working Klook link when we have no Klook page for the place, or a bad one", () => {
  const broken = { placeId: place.id, klookId: 0, kind: "city", slug: "Not a slug", sourceUrl: "" } as KlookDestination;
  for (const html of [render(), render(broken)]) {
    expect(html).toContain('href="https://www.klook.com/search/result/?query=Koh+Samui&amp;aid=151376"');
    expect(html).toContain("Things to do in Koh Samui on Klook");
  }
});
