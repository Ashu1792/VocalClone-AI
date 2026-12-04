const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password1',
  'password123',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'admin123',
  'welcome123',
  'letmein123',
  'changeme123',
]);

export function isValidEmail(email) {
  const cleaned = (email || '').trim().toLowerCase();
  if (!cleaned || cleaned.length > 150 || cleaned.includes('..')) return false;
  if (!EMAIL_REGEX.test(cleaned)) return false;
  const [local, domain] = cleaned.split('@');
  if (!local || local.length > 64 || local.startsWith('.') || local.endsWith('.')) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1];
  if (tld.length < 2 || !/^[a-z]+$/.test(tld)) return false;
  return labels.every((lbl) => lbl.length > 0 && !lbl.startsWith('-') && !lbl.endsWith('-'));
}

export function getPasswordChecks(password, email = '', name = '') {
  const pwd = password || '';
  const minLength = pwd.length >= 8;
  const maxBytes = new TextEncoder().encode(pwd).length <= 72;
  const hasUpper = /[A-Z]/.test(pwd);
  const hasLower = /[a-z]/.test(pwd);
  const hasNumber = /\d/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9]/.test(pwd);

  const lowered = pwd.toLowerCase();
  const isCommon = COMMON_WEAK_PASSWORDS.has(lowered);
  const emailLocal = email.includes('@') ? email.split('@')[0].trim().toLowerCase() : '';
  const containsEmail = emailLocal.length >= 4 && lowered.includes(emailLocal);
  const nameParts = (name || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((p) => p.length >= 4);
  const containsName = nameParts.some((part) => lowered.includes(part));

  let score = 0;
  if (minLength) score += 25;
  if (hasUpper && hasLower) score += 25;
  if (hasNumber) score += 25;
  if (hasSpecial || pwd.length >= 12) score += 25;

  let label = 'None';
  let color = 'bg-dark-600';
  if (pwd.length > 0) {
    if (!minLength) {
      label = 'Too Short';
      color = 'bg-red-500';
      score = Math.min(score, 20);
    } else if (score <= 25) {
      label = 'Weak';
      color = 'bg-red-500';
    } else if (score <= 50) {
      label = 'Fair';
      color = 'bg-amber-500';
    } else if (score <= 75) {
      label = 'Good';
      color = 'bg-blue-500';
    } else {
      label = 'Strong';
      color = 'bg-emerald-500';
    }
  }

  const isValid =
    minLength &&
    maxBytes &&
    hasUpper &&
    hasLower &&
    hasNumber &&
    !isCommon &&
    !containsEmail &&
    !containsName;

  let validationError = '';
  if (pwd) {
    if (!minLength) validationError = 'Password must be at least 8 characters long';
    else if (!maxBytes) validationError = 'Password must not exceed 72 bytes';
    else if (!hasUpper) validationError = 'Include at least one uppercase letter (A-Z)';
    else if (!hasLower) validationError = 'Include at least one lowercase letter (a-z)';
    else if (!hasNumber) validationError = 'Include at least one number (0-9)';
    else if (isCommon) validationError = 'Password is too common. Choose a more unique password';
    else if (containsEmail) validationError = 'Password must not contain your email username';
    else if (containsName) validationError = 'Password must not contain your name';
  }

  return {
    minLength,
    maxBytes,
    hasUpper,
    hasLower,
    hasNumber,
    hasSpecial,
    score,
    label,
    color,
    isValid,
    validationError,
  };
}

export function formatUtcDate(value, options = { dateStyle: 'medium', timeStyle: 'short' }) {
  if (!value) return '';
  const raw = String(value).trim();
  // Normalize SQLite "YYYY-MM-DD HH:MM:SS" strings as UTC
  const normalized =
    raw.includes('T') || raw.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(raw)
      ? raw
      : `${raw.replace(' ', 'T')}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return raw;
  return date.toLocaleString(undefined, options);
}

export function getInitials(name) {
  if (!name) return 'U';
  const cleaned = name.replace(/^(Dr\.|Mr\.|Ms\.|Mrs\.)\s+/i, '').trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase() || 'U';
}
