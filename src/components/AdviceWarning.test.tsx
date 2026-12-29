import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { getPlace } from "@/lib/place-index";
import { AdviceWarning } from "./AdviceWarning";
import { ChosenPlaces } from "./ChosenPlaces";
import { StopCard } from "./StopCard";

const noop = () => {};
const warning = (id: string) => renderToStaticMarkup(<AdviceWarning place={getPlace(id)!} />);
const card = (id: string) =>
  renderToStaticMarkup(
    <StopCard number={1} place={getPlace(id)!} nights={3} dates={{ checkIn: "2027-02-01", checkOut: "2027-02-04" }} hotelsHref="/trip/hotels" isFirst isLast onChangeNights={noop} onMove={noop} onRemove={noop} />,
  );

describe("the UK travel advice warning", () => {
  it("says what GOV.UK advises against, with the country's page", () => {
    expect(warning("agoda-9360")).toContain("UK travel advice: advises against all but essential travel here.");
    expect(warning("agoda-9360")).toContain('href="https://www.gov.uk/foreign-travel-advice/philippines"');
    expect(warning("agoda-5781")).toContain("UK travel advice: advises against all travel here.");
    expect(warning("agoda-16597")).toContain('href="https://www.gov.uk/foreign-travel-advice/myanmar"');
  });

  it("says when it is only part of the place: Trat", () => {
    expect(warning("agoda-17798")).toContain("advises against all but essential travel to parts of this area.");
  });

  it("is on the trip card and under Your places, and on no other place's", () => {
    const listed = (id: string) => renderToStaticMarkup(<ChosenPlaces places={[getPlace(id)!]} onRemove={noop} onMove={noop} />);
    for (const html of [card("agoda-9360"), listed("agoda-9360")]) expect(html).toContain("UK travel advice");
    for (const html of [card("agoda-17023"), listed("agoda-17023"), warning("agoda-17023")]) expect(html).not.toContain("UK travel advice");
  });
});
