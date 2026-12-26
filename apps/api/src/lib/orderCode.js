import crypto from 'node:crypto';

const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

/**
 * Generates an unambiguous uppercase alphanumeric order code: ORD-XXXXXX
 */
export function generateOrderCode() {
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  }
  return `ORD-${code}`;
}

/**
 * Strips all non-digit characters from a phone string.
 */
export function normalizePhoneDigits(phone) {
  return String(phone || '').replace(/\D+/g, '');
}

/**
 * Verifies lookup contact against order phone (last 9 digits) or email (case-insensitive).
 */
export function matchesOrderContact(order, rawContact) {
  const contact = String(rawContact || '').trim();
  if (!contact || !order) return false;

  if (contact.includes('@') && order.customerEmail) {
    if (order.customerEmail.toLowerCase() === contact.toLowerCase()) {
      return true;
    }
  }

  const inputDigits = normalizePhoneDigits(contact);
  const orderDigits = normalizePhoneDigits(order.customerPhone);
  if (inputDigits.length >= 9 && orderDigits.length >= 9) {
    return orderDigits.slice(-9) === inputDigits.slice(-9);
  }

  return false;
}
