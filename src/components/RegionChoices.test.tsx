import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { klookDestinationsFor } from "@/lib/klook-data";
import { getPlace, isKnownPlace, regionPicker, splitsFor } from "@/lib/place-index";
import { parseTripParams } from "@/lib/trip-url";
import { pickerQuestion, splitNote } from "@/lib/regions";
import { AFFILIATE_FOOTNOTE } from "./SiteFooter";
import { ChosenPlaces } from "./ChosenPlaces";
import { ItineraryPanel } from "./ItineraryPanel";
import { RegionChoices } from "./RegionChoices";
import { StopCard } from "./StopCard";

const noop = () => {};

describe("RegionChoices", () => {
  it("asks where you will stay in Palawan, with no way to add Palawan itself", () => {
    const palawan = regionPicker("agoda-16185")!;
    const html = renderToStaticMarkup(
      <RegionChoices picker={palawan} heading={pickerQuestion("Palawan", palawan.kind)} onChoose={noop} />,
    );
    expect(html).toContain("Palawan is a province: where will you stay?");
    for (const town of ["El Nido", "Coron", "Puerto Princesa", "Port Barton", "Long Beach (San Vicente)", "Nacpan Beach"]) {
      expect(html).toContain(town);
    }
    expect(html).not.toContain("Not sure yet");
  });

  it("offers 'Not sure yet: all of Bali' for Bali", () => {
    const bali = regionPicker("agoda-17193")!;
    const html = renderToStaticMarkup(
      <RegionChoices picker={bali} heading={pickerQuestion("Bali", bali.kind)} onChoose={noop} />,
    );
    expect(html).toContain("Bali is an island: where will you stay?");
    expect(html).toContain("Not sure yet: all of Bali");
    expect(html).toContain("Sidemen");
  });

  it("marks towns already in the trip", () => {
    const html = renderToStaticMarkup(
      <RegionChoices
        picker={regionPicker("area-gili-islands")!}
        heading="x"
        chosenIds={["area-gili-air"]}
        onChoose={noop}
      />,
    );
    expect(html).toContain("Gili Air<span class=\"sr-only\"> (added)</span>");
  });
});

describe("StopCard from an older link", () => {
  const card = (id: string, split = regionPicker(id)) =>
    renderToStaticMarkup(
      <StopCard
        number={1}
        place={getPlace(id)!}
        nights={3}
        dates={{ checkIn: "2027-01-02", checkOut: "2027-01-05" }}
        hotelsHref="/trip/hotels"
        isFirst
        isLast
        onChangeNights={noop}
        onMove={noop}
        onRemove={noop}
        split={split}
        onReplace={noop}
      />,
    );

  it("says a split region is now split and offers its towns", () => {
    const html = card("area-gili-islands");
    expect(html).toContain(splitNote("Gili Islands"));
    expect(splitNote("Gili Islands")).toBe("Gili Islands is now split: pick where you’ll stay");
    expect(html).toContain("Gili Trawangan");
    expect(html).not.toContain("Not sure yet");
  });

  it("shows no note on an ordinary stop", () => {
    expect(card("area-el-nido", undefined)).not.toContain("now split");
  });
});

describe("Your places, opened from an older link", () => {
  const list = (id: string, splits = splitsFor([id])) =>
    renderToStaticMarkup(<ChosenPlaces places={[getPlace(id)!]} splits={splits} onReplace={noop} onRemove={noop} onMove={noop} />);

  it("says a split region is now split and offers its towns", () => {
    const html = list("agoda-16185");
    expect(html).toContain("Palawan is now split: pick where you’ll stay");
    expect(html).toContain("El Nido");
    expect(html).not.toContain("Not sure yet");
  });

  it("shows no note on a place that isn't, Bali included", () => {
    for (const id of ["area-el-nido", "agoda-17193"]) expect(list(id)).not.toContain("now split");
  });
});

describe("the trip page's affiliate sentence", () => {
  const panel = (stops: string) => {
    const trip = parseTripParams(new URLSearchParams(`start=2027-02-01&end=2027-02-07&stops=${stops}`), isKnownPlace)!;
    const ids = trip.stops.map((s) => s.destinationId);
    return renderToStaticMarkup(
      <ItineraryPanel
        trip={trip}
        places={ids.map((id) => getPlace(id)!)}
        transport={{}}
        splits={splitsFor(ids)}
        snap="half"
        onSnap={noop}
        onEditStops={noop}
        undoStops={null}
        onSuggestOrder={noop}
        onCoveredHeightChange={noop}
      />,
    );
  };

  it("is there once, after the last stop, however many links there are", () => {
    for (const stops of ["phuket:6", "phuket:2,koh-phi-phi:2,koh-lanta:2"]) {
      const html = panel(stops);
      expect(html.split(AFFILIATE_FOOTNOTE)).toHaveLength(2);
      expect(html.indexOf(AFFILIATE_FOOTNOTE)).toBeGreaterThan(html.lastIndexOf("on Klook"));
    }
  });

  it("is only the footer's when the page has no such link", () => {
    const html = panel("agoda-16185:6");
    expect(html.split(AFFILIATE_FOOTNOTE)).toHaveLength(2);
    expect(html.replace(AFFILIATE_FOOTNOTE, "")).not.toMatch(/Affiliate|commission/);
  });
});

describe("StopCard: things to do", () => {
  const card = (id: string, extra: Partial<Parameters<typeof StopCard>[0]> = {}) =>
    renderToStaticMarkup(
      <StopCard
        number={1}
        place={getPlace(id)!}
        nights={3}
        dates={{ checkIn: "2027-01-02", checkOut: "2027-01-05" }}
        hotelsHref="/trip/hotels"
        isFirst
        isLast
        onChangeNights={noop}
        onMove={noop}
        onRemove={noop}
        {...extra}
      />,
    );

  it("links a place with a Klook id to its destination page, as an affiliate link", () => {
    const html = card("phuket", {
      klook: { placeId: "phuket", klookId: 7, kind: "city", slug: "phuket", sourceUrl: "https://www.klook.com/destination/c7-phuket/" },
    });
    expect(html).toContain("Things to do in Phuket on Klook");
    expect(html).toContain('href="https://www.klook.com/destination/c7-phuket/1-things-to-do/?aid=151376"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
    expect(html).toMatch(/on Klook.*>Affiliate<\/span>/);
    expect(html).not.toContain("commission");
  });

  it("searches Klook for a place without an id", () => {
    const html = card("area-malapascua");
    expect(html).toContain("Things to do in Malapascua on Klook");
    expect(html).toContain('href="https://www.klook.com/search/result/?query=Malapascua&amp;aid=151376"');
  });

  it("links each Gili island to the Gili Islands page, and says so", () => {
    for (const id of ["area-gili-trawangan", "area-gili-meno", "area-gili-air"]) {
      const html = card(id, { klook: klookDestinationsFor([id])[id] });
      expect(html, id).toContain("Things to do in the Gili Islands on Klook");
      expect(html, id).toContain(
        'href="https://www.klook.com/destination/p50292740-gili-islands/1-things-to-do/?aid=151376"',
      );
    }
  });

  it("gives a region still to be split no things-to-do row", () => {
    const html = card("agoda-16185", { split: regionPicker("agoda-16185"), onReplace: noop });
    expect(html).toContain("Palawan is now split");
    expect(html).not.toContain("Klook");
    expect(html).not.toContain("Affiliate");
  });
});

describe("StopCard: a region and one of its towns", () => {
  const card = (id: string, townInside?: string) =>
    renderToStaticMarkup(
      <StopCard
        number={1}
        place={getPlace(id)!}
        nights={3}
        dates={{ checkIn: "2027-01-02", checkOut: "2027-01-05" }}
        hotelsHref="/trip/hotels"
        isFirst
        isLast={false}
        onChangeNights={noop}
        onMove={noop}
        onRemove={noop}
        townInside={townInside}
      />,
    );

  it("asks whether to remove all of Lombok when Gili Trawangan is a stop too", () => {
    const html = card("agoda-16842", "Gili Trawangan");
    expect(html).toContain("Gili Trawangan is in Lombok. Remove ‘all of Lombok’?");
    expect(html).toContain('aria-label="Remove all of Lombok"');
  });

  it("shows no note without a town of the region", () => {
    const html = card("agoda-16842");
    expect(html).not.toContain("is in Lombok");
    expect(html).not.toContain("Remove all of");
  });
});

describe("dragging stops into a new order", () => {
  it("gives each place in 'Your places' a grip handle when there are two or more", () => {
    const places = ["agoda-16842", "area-ubud", "area-gili-trawangan"].map((id) => getPlace(id)!);
    const html = renderToStaticMarkup(
      <ChosenPlaces places={places} onRemove={noop} onMove={noop} />,
    );
    expect(html.match(/aria-roledescription="sortable"/g)).toHaveLength(3);
    expect(html).toContain('aria-label="Reorder Gili Trawangan"');
    expect(html).toContain("⋮⋮");
    // 44×44px, and a drag on it never scrolls the page.
    expect(html).toMatch(/class="[^"]*size-11[^"]*touch-none/);
    expect(html).toContain('aria-describedby="your-places"');
  });

  it("has no handle for a single place", () => {
    const html = renderToStaticMarkup(
      <ChosenPlaces places={[getPlace("area-ubud")!]} onRemove={noop} onMove={noop} />,
    );
    expect(html).not.toContain("Reorder");
  });

  it("gives every stop on the route a handle and keeps the arrows", () => {
    const trip = parseTripParams(
      new URLSearchParams(
        "start=2027-01-02&end=2027-01-12&stops=agoda-16842:3,area-ubud:3,area-gili-trawangan:4&adults=2&currency=USD",
      ),
      isKnownPlace,
    )!;
    const html = renderToStaticMarkup(
      <ItineraryPanel
        trip={trip}
        places={trip.stops.map((s) => getPlace(s.destinationId)!)}
        transport={{}}
        snap="half"
        onSnap={noop}
        onEditStops={noop}
        undoStops={null}
        onSuggestOrder={noop}
        onCoveredHeightChange={noop}
      />,
    );
    for (const name of ["Lombok", "Ubud", "Gili Trawangan"]) {
      expect(html).toContain(`aria-label="Reorder ${name}"`);
      expect(html).toContain(`aria-label="Move ${name} up"`);
    }
    // Lombok is a stop and so is Gili Trawangan: the note is on Lombok only.
    expect(html).toContain("Gili Trawangan is in Lombok. Remove ‘all of Lombok’?");
    expect(html.match(/ is in /g)).toHaveLength(1);
  });
});
