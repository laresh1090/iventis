/**
 * Runs before each test file.
 * `connection()` from next/server only works inside a real Next.js request;
 * in tests there is none, so replace it with a function that does nothing.
 */
import { vi } from "vitest";

vi.mock("next/server", () => ({ connection: async () => {} }));
