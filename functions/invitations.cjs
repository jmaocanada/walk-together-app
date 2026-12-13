const { createHash, randomInt } = require('node:crypto');

const projectId = 'demo-walk-together';
const organizationId = 'demo-church';
const inviteRoles = new Map([
  ['user', ['participant']],
  ['admin', ['admin']],
  ['both', ['participant', 'admin']],
]);

function inviteId(code) {
  return createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

async function createInviteBatch(organization, issuedBy) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const issuedAt = Date.now();
  const expiresAt = issuedAt + 30 * 86_400_000;
  for (let attempt = 0; attempt < 5; attempt++) {
    const codes = Object.fromEntries([...inviteRoles.keys()].map((type) => [
      type, Array.from({ length: 7 }, () => alphabet[randomInt(alphabet.length)]).join(''),
    ]));
    if (new Set(Object.values(codes)).size !== inviteRoles.size) continue;
    const batch = organization.firestore.batch();
    for (const [type, roles] of inviteRoles) {
      batch.create(organization.collection('invites').doc(inviteId(codes[type])), {
        roles, issuedBy, issuedAt, expiresAt, reusable: true,
      });
    }
    try {
      await batch.commit();
      return { codes, expiresAt };
    } catch (error) {
      if (error.code !== 6) throw error;
    }
  }
  throw new Error('Could not allocate an invitation code.');
}

module.exports = { projectId, organizationId, inviteId, createInviteBatch };
