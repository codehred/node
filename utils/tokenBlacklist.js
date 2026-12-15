'use strict';

const MAX_REVOKED_TOKENS = 10000;
const revokedTokens = new Map();

function pruneExpired(nowSeconds = Math.floor(Date.now() / 1000)) {
  for (const [jti, expSeconds] of revokedTokens.entries()) {
    if (expSeconds <= nowSeconds) {
      revokedTokens.delete(jti);
    }
  }
}

function revokeToken(jti, expSeconds) {
  if (typeof jti !== 'string' || !jti) {
    return;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  pruneExpired(nowSeconds);

  const expiry = Number.isInteger(expSeconds) && expSeconds > nowSeconds
    ? expSeconds
    : nowSeconds + 3600;

  if (revokedTokens.size >= MAX_REVOKED_TOKENS) {
    const oldestKey = revokedTokens.keys().next().value;
    if (oldestKey !== undefined) {
      revokedTokens.delete(oldestKey);
    }
  }

  revokedTokens.set(jti, expiry);
}

function isTokenRevoked(jti) {
  if (typeof jti !== 'string' || !jti) {
    return false;
  }

  const expSeconds = revokedTokens.get(jti);
  if (expSeconds === undefined) {
    return false;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (expSeconds <= nowSeconds) {
    revokedTokens.delete(jti);
    return false;
  }

  return true;
}

function clearBlacklist() {
  revokedTokens.clear();
}

module.exports = {
  revokeToken,
  isTokenRevoked,
  clearBlacklist
};
