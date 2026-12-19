-- SELECT FOR UPDATE serialises attempts to redeem the same code.
GRANT UPDATE (expires) ON access_codes TO api;
