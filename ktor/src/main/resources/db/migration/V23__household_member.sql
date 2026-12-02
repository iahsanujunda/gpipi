-- Who may use the bot. A Slack user without a row is ignored, so a guest or Slack Connect
-- partner in a shared channel can neither log expenses nor mint a web login link.
-- display_name is what the expense model sees as the sender.
--
-- Rows are managed by hand in the SQL editor, never from Slack or the web app. Slack user IDs
-- are unique across workspaces, so no workspace column is needed.
create table household_member (
    slack_user_id text        primary key,
    display_name  text        not null,
    created_at    timestamptz not null default now(),
    constraint household_member_user_id_not_blank
        check (btrim(slack_user_id) <> ''),
    constraint household_member_display_name_not_blank
        check (btrim(display_name) <> '')
);
