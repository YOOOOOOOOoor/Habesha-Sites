ALTER TABLE websites
  ADD CONSTRAINT websites_published_version_same_website_fk
  FOREIGN KEY (id, published_version_id)
  REFERENCES website_versions (website_id, id)
  ON UPDATE RESTRICT ON DELETE RESTRICT
  DEFERRABLE INITIALLY DEFERRED;
