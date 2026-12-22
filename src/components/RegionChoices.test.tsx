import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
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
