-- What people send with the Feedback button (src/lib/feedback). No IP address and no account:
-- the email is there only when someone typed one, for a reply. Kept for 12 months.
create table feedback (
  id text not null primary key,
  created text not null,
  message text not null,
  rating integer check (rating between 1 and 5),
  page_path text not null,
  browser text not null,
  email text
);
create index feedback_created on feedback (created);
