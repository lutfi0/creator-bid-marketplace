-- What a profile shows besides its figures: a picture and a line of text.
--
-- A picture is either a path on this site (/img/...) or a small data URL. The app shrinks an
-- uploaded photo to about 160 px before sending it, so a few kilobytes in a column is enough for
-- a demo. A real product would store the file in object storage and keep only its address here.

ALTER TABLE creators
  ADD COLUMN avatar_url text CHECK (avatar_url IS NULL OR length(avatar_url) <= 200000),
  ADD COLUMN bio text CHECK (bio IS NULL OR length(bio) <= 280);

ALTER TABLE advertisers
  ADD COLUMN logo_url text CHECK (logo_url IS NULL OR length(logo_url) <= 200000),
  ADD COLUMN about text CHECK (about IS NULL OR length(about) <= 280);
