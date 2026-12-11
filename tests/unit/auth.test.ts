/**
 * Unit tests for auth utilities — bcrypt hashing, timing-safe compare,
 * session_version checks, and OTP generation/hashing.
 */

import { describe, it, expect } from "vitest";
import { hashPassword, verifyPassword, timingSafeCompare } from "@/lib/auth";
import {
  generateOtp,
  hashOtp,
  verifyOtpCode,
  generateSalt,
  getOtpExpiry,
  isOtpExpired,
  hasAttemptsExceeded,
  DEFAULT_OTP_TTL_MINUTES,
  OTP_DIGIT_COUNT,
} from "@/lib/otp";

describe("bcrypt password hashing", () => {
  it("should hash a password", async () => {
    const hash = await hashPassword("TestPass123!");
    expect(hash).toBeDefined();
    expect(hash).toMatch(/^\$2b\$12\$/); // cost 12 prefix
    expect(hash.length).toBe(60); // bcrypt hash length
  });

  it("should verify a correct password", async () => {
    const plain = "CorrectPassword1!";
    const hash = await hashPassword(plain);
    const result = await verifyPassword(plain, hash);
    expect(result).toBe(true);
  });

  it("should reject a wrong password", async () => {
    const hash = await hashPassword("CorrectPassword1!");
    const result = await verifyPassword("WrongPassword1!", hash);
    expect(result).toBe(false);
  });

  it("should handle catch on invalid hash", async () => {
    const result = await verifyPassword("test", "not-a-valid-bcrypt-hash");
    expect(result).toBe(false);
  });

  it("should use cost factor 12", async () => {
    const hash = await hashPassword("TestPass123!");
    // Extract cost from $2b$<cost>$...
    const match = hash.match(/\$2b\$(\d+)\$/);
    expect(match).toBeTruthy();
    expect(parseInt(match![1], 10)).toBe(12);
  });
});

describe("timing-safe compare", () => {
  it("should return true for equal strings", () => {
    expect(timingSafeCompare("abc", "abc")).toBe(true);
  });

  it("should return false for different strings", () => {
    expect(timingSafeCompare("abc", "def")).toBe(false);
    expect(timingSafeCompare("abc", "ABC")).toBe(false);
  });

  it("should return false for different lengths", () => {
    expect(timingSafeCompare("abc", "abcd")).toBe(false);
    expect(timingSafeCompare("a", "")).toBe(false);
  });

  it("should return false for non-strings", () => {
    expect(timingSafeCompare("abc", 123 as unknown as string)).toBe(false);
    expect(timingSafeCompare(null as unknown as string, "abc")).toBe(false);
  });
});

describe("OTP generation", () => {
  it("should generate a 6-digit OTP", () => {
    const otp = generateOtp();
    expect(otp).toMatch(/^\d{6}$/);
    expect(otp.length).toBe(OTP_DIGIT_COUNT);
  });

  it("should generate unique OTPs", () => {
    const otps = new Set<string>();
    for (let i = 0; i < 100; i++) {
      otps.add(generateOtp());
    }
    // All should be unique with high probability
    expect(otps.size).toBe(100);
  });
});

describe("OTP hashing", () => {
  it("should produce consistent hashes for the same input", () => {
    const salt = generateSalt();
    const code = "123456";
    const hash1 = hashOtp(code, salt);
    const hash2 = hashOtp(code, salt);
    expect(hash1).toBe(hash2);
  });

  it("should produce different hashes for different codes", () => {
    const salt = generateSalt();
    const hash1 = hashOtp("123456", salt);
    const hash2 = hashOtp("654321", salt);
    expect(hash1).not.toBe(hash2);
  });

  it("should produce different hashes for different salts", () => {
    const salt1 = generateSalt();
    const salt2 = generateSalt();
    const hash1 = hashOtp("123456", salt1);
    const hash2 = hashOtp("123456", salt2);
    expect(hash1).not.toBe(hash2);
  });

  it("should produce hex output", () => {
    const hash = hashOtp("123456", generateSalt());
    expect(hash).toMatch(/^[0-9a-f]+$/);
  });
});

describe("OTP verification", () => {
  it("should verify a correct code", () => {
    const salt = generateSalt();
    const code = "123456";
    const storedHash = hashOtp(code, salt);
    expect(verifyOtpCode(code, storedHash, salt)).toBe(true);
  });

  it("should reject a wrong code", () => {
    const salt = generateSalt();
    const storedHash = hashOtp("123456", salt);
    expect(verifyOtpCode("654321", storedHash, salt)).toBe(false);
  });
});

describe("OTP TTL", () => {
  it("should create expiry within TTL minutes", () => {
    const expiry = getOtpExpiry(10);
    const now = new Date();
    const diffMinutes = (expiry.getTime() - now.getTime()) / (1000 * 60);
    expect(diffMinutes).toBeGreaterThan(9);
    expect(diffMinutes).toBeLessThanOrEqual(11);
  });

  it("should use default TTL of 10 minutes", () => {
    const expiry = getOtpExpiry();
    const now = new Date();
    const diffMinutes = (expiry.getTime() - now.getTime()) / (1000 * 60);
    expect(diffMinutes).toBeGreaterThan(9);
    expect(diffMinutes).toBeLessThanOrEqual(11);
    expect(DEFAULT_OTP_TTL_MINUTES).toBe(10);
  });

  it("should detect expired OTP", () => {
    const expiredDate = new Date(Date.now() - 60000); // 1 min ago
    expect(isOtpExpired(expiredDate)).toBe(true);

    const validDate = new Date(Date.now() + 600000); // 10 min from now
    expect(isOtpExpired(validDate)).toBe(false);
  });

  it("should detect attempts exhaustion", () => {
    expect(hasAttemptsExceeded(0)).toBe(false);
    expect(hasAttemptsExceeded(4)).toBe(false);
    expect(hasAttemptsExceeded(5)).toBe(true);
    expect(hasAttemptsExceeded(10)).toBe(true);
  });
});
