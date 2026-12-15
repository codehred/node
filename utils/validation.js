'use strict';

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

function parseId(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function normalizeSingleLine(value) {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim().replace(/\s+/g, ' ');
}

function isValidEmail(email) {
  return (
    typeof email === 'string' &&
    email.length >= 5 &&
    email.length <= 254 &&
    EMAIL_REGEX.test(email)
  );
}

function escapeLikePattern(term) {
  return term.replace(/[\\%_]/g, '\\$&');
}

module.exports = {
  parseId,
  normalizeSingleLine,
  isValidEmail,
  escapeLikePattern
};
