-- How often a few things happen each day (src/lib/counts). Totals only: no IP address, no
-- account, nothing about a trip or which link was followed.
create table daily_counts (
  day text not null,
  event text not null,
  count integer not null,
  primary key (day, event)
) without rowid;
