// Real HTTP calls against the live Docker stack (account signup/login, real
// DB writes) run slower than in-memory unit tests — the per-project
// testTimeout config alone wasn't reliably picked up, so set it explicitly here.
jest.setTimeout(30000);
