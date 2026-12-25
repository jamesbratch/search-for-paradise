// The city a flight change is in, by airport code, for "usually 1 stop via Ho Chi
// Minh City". Written by hand: OurAirports names the town the airport stands in
// ("Sepang" for Kuala Lumpur, "Cabatuan" for Iloilo). Where a city has several
// airports the code is part of the name. An airport not listed shows as its code.

const CITIES: Record<string, string> = {
  // Vietnam, Cambodia, Laos, Myanmar
  SGN: "Ho Chi Minh City",
  HAN: "Hanoi",
  DAD: "Da Nang",
  CXR: "Nha Trang",
  PQC: "Phu Quoc",
  HPH: "Hai Phong",
  KTI: "Phnom Penh",
  PNH: "Phnom Penh",
  SAI: "Siem Reap",
  VTE: "Vientiane",
  LPQ: "Luang Prabang",
  RGN: "Yangon",
  // Thailand
  BKK: "Bangkok (BKK)",
  DMK: "Bangkok (DMK)",
  HKT: "Phuket",
  CNX: "Chiang Mai",
  USM: "Koh Samui",
  KBV: "Krabi",
  // Philippines
  MNL: "Manila",
  CRK: "Clark",
  CEB: "Cebu",
  DVO: "Davao",
  ILO: "Iloilo",
  PPS: "Puerto Princesa",
  // Indonesia
  CGK: "Jakarta (CGK)",
  HLP: "Jakarta (HLP)",
  DPS: "Bali",
  SUB: "Surabaya",
  UPG: "Makassar",
  KNO: "Medan",
  LOP: "Lombok",
  YIA: "Yogyakarta",
  // Malaysia, Singapore, Brunei
  KUL: "Kuala Lumpur (KUL)",
  SZB: "Kuala Lumpur (SZB)",
  PEN: "Penang",
  LGK: "Langkawi",
  BKI: "Kota Kinabalu",
  KCH: "Kuching",
  JHB: "Johor Bahru",
  SIN: "Singapore",
  BWN: "Bandar Seri Begawan",
  // Further away
  HKG: "Hong Kong",
  MFM: "Macau",
  CAN: "Guangzhou",
  SZX: "Shenzhen",
  TPE: "Taipei (TPE)",
  ICN: "Seoul (ICN)",
  NRT: "Tokyo (NRT)",
  HND: "Tokyo (HND)",
  DOH: "Doha",
  DXB: "Dubai (DXB)",
};

export const flightCity = (iata: string): string => CITIES[iata] ?? iata;
