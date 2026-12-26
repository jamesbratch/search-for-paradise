-- Better Auth 1.7.32's own tables, as it generates them for src/lib/accounts/auth.ts.
-- name, image, ipAddress, userAgent, password and the token columns are part of its
-- layout: auth.ts leaves them empty.
create table "user" ("id" text not null primary key, "name" text not null, "email" text not null unique, "emailVerified" integer not null, "image" text, "createdAt" date not null, "updatedAt" date not null);
create table "session" ("id" text not null primary key, "expiresAt" date not null, "token" text not null unique, "createdAt" date not null, "updatedAt" date not null, "ipAddress" text, "userAgent" text, "userId" text not null references "user" ("id") on delete cascade);
create table "account" ("id" text not null primary key, "accountId" text not null, "providerId" text not null, "userId" text not null references "user" ("id") on delete cascade, "accessToken" text, "refreshToken" text, "idToken" text, "accessTokenExpiresAt" date, "refreshTokenExpiresAt" date, "scope" text, "password" text, "createdAt" date not null, "updatedAt" date not null);
create table "verification" ("id" text not null primary key, "identifier" text not null, "value" text not null, "expiresAt" date not null, "createdAt" date not null, "updatedAt" date not null);
create index "session_userId_idx" on "session" ("userId");
create index "account_userId_idx" on "account" ("userId");
create index "verification_identifier_idx" on "verification" ("identifier");

-- Ours. Times are ISO text, as in Better Auth's tables.
create table trips (
  id text not null primary key,
  user_id text not null references "user" (id) on delete cascade,
  title text not null,
  -- What follows "/trip?", as serializeTrip writes it.
  trip_url text not null,
  created text not null,
  updated text not null
);
-- Saving the same trip twice keeps one.
create unique index trips_user_url on trips (user_id, trip_url);

create table share_links (
  token text not null primary key,
  trip_id text not null references trips (id) on delete cascade,
  created text not null,
  expires text,
  revoked text
);
create index share_links_trip on share_links (trip_id);
