import { test, expect, vi, beforeEach } from "vitest";

const { mockCookieSet, mockCookieGet, mockCookieDelete, mockSign, mockJwtVerify, mockSetProtectedHeader, mockSetExpirationTime, mockSetIssuedAt } = vi.hoisted(() => {
  const mockCookieSet = vi.fn();
  const mockCookieGet = vi.fn();
  const mockCookieDelete = vi.fn();
  const mockSign = vi.fn().mockResolvedValue("mock-jwt-token");
  const mockJwtVerify = vi.fn();
  const mockSetProtectedHeader = vi.fn();
  const mockSetExpirationTime = vi.fn();
  const mockSetIssuedAt = vi.fn();
  return { mockCookieSet, mockCookieGet, mockCookieDelete, mockSign, mockJwtVerify, mockSetProtectedHeader, mockSetExpirationTime, mockSetIssuedAt };
});

vi.mock("server-only", () => ({}));

vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue({
    set: mockCookieSet,
    get: mockCookieGet,
    delete: mockCookieDelete,
  }),
}));

vi.mock("jose", () => {
  const chain = {
    setProtectedHeader: mockSetProtectedHeader.mockReturnThis(),
    setExpirationTime: mockSetExpirationTime.mockReturnThis(),
    setIssuedAt: mockSetIssuedAt.mockReturnThis(),
    sign: mockSign,
  };
  return {
    SignJWT: vi.fn().mockImplementation(() => chain),
    jwtVerify: mockJwtVerify,
  };
});

import { createSession, getSession, deleteSession, verifySession } from "@/lib/auth";
import { SignJWT } from "jose";
import { NextRequest } from "next/server";

beforeEach(() => {
  vi.clearAllMocks();
});

test("creates a JWT with the correct payload", async () => {
  await createSession("user-123", "test@example.com");

  expect(SignJWT).toHaveBeenCalledWith(
    expect.objectContaining({
      userId: "user-123",
      email: "test@example.com",
      expiresAt: expect.any(Date),
    })
  );
});

test("sets the auth cookie with the signed token", async () => {
  await createSession("user-123", "test@example.com");

  expect(mockCookieSet).toHaveBeenCalledWith(
    "auth-token",
    "mock-jwt-token",
    expect.objectContaining({
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      expires: expect.any(Date),
    })
  );
});

test("sets expiration to 7 days from now", async () => {
  const before = Date.now();
  await createSession("user-123", "test@example.com");
  const after = Date.now();

  const cookieOptions = mockCookieSet.mock.calls[0][2];
  const expiresMs = cookieOptions.expires.getTime();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  expect(expiresMs).toBeGreaterThanOrEqual(before + sevenDaysMs);
  expect(expiresMs).toBeLessThanOrEqual(after + sevenDaysMs);
});

test("sets secure flag to false in development", async () => {
  const originalEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "development";

  await createSession("user-123", "test@example.com");

  const cookieOptions = mockCookieSet.mock.calls[0][2];
  expect(cookieOptions.secure).toBe(false);

  process.env.NODE_ENV = originalEnv;
});

test("sets secure flag to true in production", async () => {
  const originalEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";

  await createSession("user-123", "test@example.com");

  const cookieOptions = mockCookieSet.mock.calls[0][2];
  expect(cookieOptions.secure).toBe(true);

  process.env.NODE_ENV = originalEnv;
});

test("signs JWT with HS256 algorithm and 7d expiration", async () => {
  await createSession("user-123", "test@example.com");

  expect(mockSetProtectedHeader).toHaveBeenCalledWith({ alg: "HS256" });
  expect(mockSetExpirationTime).toHaveBeenCalledWith("7d");
  expect(mockSetIssuedAt).toHaveBeenCalled();
});

// getSession tests

test("getSession returns session payload when token is valid", async () => {
  const sessionData = { userId: "user-123", email: "test@example.com", expiresAt: new Date() };
  mockCookieGet.mockReturnValue({ value: "valid-token" });
  mockJwtVerify.mockResolvedValue({ payload: sessionData });

  const result = await getSession();

  expect(result).toEqual(sessionData);
  expect(mockJwtVerify).toHaveBeenCalledWith("valid-token", expect.anything());
});

test("getSession returns null when no token cookie exists", async () => {
  mockCookieGet.mockReturnValue(undefined);

  const result = await getSession();

  expect(result).toBeNull();
  expect(mockJwtVerify).not.toHaveBeenCalled();
});

test("getSession returns null when token verification fails", async () => {
  mockCookieGet.mockReturnValue({ value: "invalid-token" });
  mockJwtVerify.mockRejectedValue(new Error("JWT expired"));

  const result = await getSession();

  expect(result).toBeNull();
});

// deleteSession tests

test("deleteSession removes the auth cookie", async () => {
  await deleteSession();

  expect(mockCookieDelete).toHaveBeenCalledWith("auth-token");
});

// verifySession tests

test("verifySession returns session payload for valid request token", async () => {
  const sessionData = { userId: "user-456", email: "user@example.com", expiresAt: new Date() };
  mockJwtVerify.mockResolvedValue({ payload: sessionData });

  const request = new NextRequest("http://localhost:3000/api/test", {
    headers: { cookie: "auth-token=valid-token" },
  });

  const result = await verifySession(request);

  expect(result).toEqual(sessionData);
  expect(mockJwtVerify).toHaveBeenCalledWith("valid-token", expect.anything());
});

test("verifySession returns null when request has no auth cookie", async () => {
  const request = new NextRequest("http://localhost:3000/api/test");

  const result = await verifySession(request);

  expect(result).toBeNull();
  expect(mockJwtVerify).not.toHaveBeenCalled();
});

test("verifySession returns null when request token is invalid", async () => {
  mockJwtVerify.mockRejectedValue(new Error("JWT invalid"));

  const request = new NextRequest("http://localhost:3000/api/test", {
    headers: { cookie: "auth-token=bad-token" },
  });

  const result = await verifySession(request);

  expect(result).toBeNull();
});
