import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { klookDestinationsFor } from "@/lib/klook-data";
import { getPlace, regionPicker } from "@/lib/place-index";
import { pickerQuestion, splitNote } from "@/lib/regions";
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
    expect(html).toContain('href="https://www.klook.com/destination/c7-phuket/1-things-to-do/?aid=111906"');
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="sponsored noopener noreferrer"');
    expect(html).toContain("Affiliate link: we may earn a commission at no extra cost to you.");
  });

  it("searches Klook for a place without an id", () => {
    const html = card("area-malapascua");
    expect(html).toContain("Things to do in Malapascua on Klook");
    expect(html).toContain('href="https://www.klook.com/search/result/?query=Malapascua&amp;aid=111906"');
  });

  it("links each Gili island to the Gili Islands page, and says so", () => {
    for (const id of ["area-gili-trawangan", "area-gili-meno", "area-gili-air"]) {
      const html = card(id, { klook: klookDestinationsFor([id])[id] });
      expect(html, id).toContain("Things to do in the Gili Islands on Klook");
      expect(html, id).toContain(
        'href="https://www.klook.com/destination/p50292740-gili-islands/1-things-to-do/?aid=111906"',
      );
    }
  });

  it("gives a region still to be split no things-to-do row", () => {
    const html = card("agoda-16185", { split: regionPicker("agoda-16185"), onReplace: noop });
    expect(html).toContain("Palawan is now split");
    expect(html).not.toContain("Klook");
    expect(html).not.toContain("Affiliate link");
  });
});
