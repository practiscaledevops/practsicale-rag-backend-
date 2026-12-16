-- Store a private Fathom pointer only when it matches the verified numeric ID.
alter table public.scoring_recording_times
  drop constraint scoring_recording_times_recording_url_check,
  add constraint scoring_recording_times_recording_url_check check (
    recording_url ~ '^https://fathom[.]video/share/[A-Za-z0-9_-]+$' or
    (recording_id ~ '^[1-9][0-9]*$' and recording_url = 'https://fathom.video/calls/' || recording_id)
  );
