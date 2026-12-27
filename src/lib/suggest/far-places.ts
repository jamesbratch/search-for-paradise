// SERVER ONLY. Well-known places outside Southeast Asia, so that one named in a
// description is listed as "Not covered yet" even when the AI leaves it out. Names that
// are also everyday words or people's names (Nice, Reading, Jordan, Chad) are left to the AI.

import { normalizeWords } from "../place-search";

const CITIES = `Tokyo, Kyoto, Osaka, Hiroshima, Sapporo, Fukuoka, Okinawa, Hokkaido, Seoul, Busan, Jeju, Beijing, Shanghai,
Guangzhou, Shenzhen, Chengdu, Xian, Guilin, Hong Kong, Macau, Taipei, Kaohsiung, Ulaanbaatar, Delhi, New Delhi, Mumbai, Goa, Jaipur,
Kolkata, Chennai, Bangalore, Kerala, Kathmandu, Pokhara, Colombo, Kandy, Maldives, Dhaka, Dubai, Abu Dhabi, Doha, Muscat, Istanbul,
Cappadocia, Tel Aviv, Jerusalem, Petra, Cairo, Luxor, Marrakech, Casablanca, Nairobi, Zanzibar, Cape Town, Johannesburg, Lagos,
Paris, London, Edinburgh, Dublin, Amsterdam, Brussels, Bruges, Berlin, Munich, Hamburg, Frankfurt, Zurich, Geneva, Vienna, Salzburg,
Prague, Budapest, Warsaw, Krakow, Rome, Venice, Milan, Naples, Sicily, Sardinia, Tuscany, Amalfi, Athens, Santorini, Mykonos, Crete,
Corfu, Barcelona, Madrid, Seville, Valencia, Ibiza, Mallorca, Majorca, Tenerife, Canary Islands, Lisbon, Madeira, Azores, Copenhagen,
Stockholm, Oslo, Helsinki, Lapland, Reykjavik, Dubrovnik, Moscow, St Petersburg, Europe, Africa, South America, New York, Los Angeles,
San Francisco, Las Vegas, Chicago, Miami, Orlando, Boston, Seattle, Hawaii, Honolulu, Maui, Alaska, California, Florida, Toronto,
Vancouver, Montreal, Mexico City, Cancun, Tulum, Havana, Caribbean, Rio de Janeiro, Sao Paulo, Buenos Aires, Patagonia, Machu Picchu,
Cusco, Bogota, Cartagena, Galapagos, Sydney, Melbourne, Brisbane, Cairns, Perth, Adelaide, Tasmania, Gold Coast, Uluru, Auckland,
Queenstown, Fiji, Tahiti, Bora Bora, Samoa, Tonga, Vanuatu, Palau, Guam, Japan, South Korea, Korea, China, Taiwan, Mongolia, India,
Nepal, Bhutan, Sri Lanka, Bangladesh, Pakistan, United Arab Emirates, Qatar, Oman, Saudi Arabia, Israel, Egypt, Morocco, Tunisia,
Kenya, Tanzania, South Africa, Namibia, Madagascar, Mauritius, Seychelles, Ethiopia, Ghana, Nigeria, France, England, Scotland, Ireland,
United Kingdom, Netherlands, Belgium, Germany, Switzerland, Austria, Czech Republic, Hungary, Poland, Italy, Greece, Spain, Portugal,
Denmark, Sweden, Norway, Finland, Iceland, Croatia, Slovenia, Montenegro, Albania, Romania, Bulgaria, Malta, Cyprus, Russia, Ukraine,
United States, Canada, Mexico, Costa Rica, Panama, Cuba, Jamaica, Brazil, Argentina, Chile, Peru, Bolivia, Colombia, Ecuador, Australia,
New Zealand, Papua New Guinea`
  .split(/,\s*/)
  .map((name) => ({ name, words: normalizeWords(name) }));

/** Those named in a text, as whole words, a longer name before one inside it. */
export function farPlacesIn(text: string): string[] {
  let said = ` ${normalizeWords(text).join(" ")} `;
  const found: string[] = [];
  for (const { name, words } of CITIES.toSorted((a, b) => b.words.length - a.words.length)) {
    const as = ` ${words.join(" ")} `;
    if (!said.includes(as)) continue;
    found.push(name);
    said = said.replaceAll(as, " | ");
  }
  return found;
}

const FAR = new Set(CITIES.map((c) => c.words.join(" ")));
export const isFarPlace = (name: string) => FAR.has(normalizeWords(name).join(" "));
