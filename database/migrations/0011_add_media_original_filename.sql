ALTER TABLE media_assets ADD CONSTRAINT media_assets_original_filename_check
  CHECK (original_filename IS NULL OR char_length(original_filename) BETWEEN 1 AND 255);
