CREATE TABLE desk_setup (
 business text PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
 revision integer NOT NULL DEFAULT 1 CHECK(revision > 0),
 payload bytea NOT NULL CHECK(octet_length(payload) BETWEEN 29 AND 57000)
);
GRANT SELECT,INSERT,UPDATE ON desk_setup TO api;
