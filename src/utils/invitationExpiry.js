const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export const nextExpiry = (now = new Date()) => new Date(now.getTime() + INVITATION_TTL_MS);

// Rows created before expires_at existed fall back to created_at + 7 days.
export const effectiveExpiry = (invitation) => {
  if (invitation.expires_at) return invitation.expires_at;
  return invitation.created_at ? nextExpiry(invitation.created_at) : null;
};

export const isExpired = (invitation, now = new Date()) => {
  if (invitation.status !== "PENDING") return false;
  const expiry = effectiveExpiry(invitation);
  return expiry !== null && expiry <= now;
};
