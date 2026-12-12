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

async function createInvite(organization, type, issuedBy) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000;
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = Array.from({ length: 7 }, () => alphabet[randomInt(alphabet.length)]).join('');
    try {
      await organization.collection('invites').doc(inviteId(code)).create({
        roles: inviteRoles.get(type), issuedBy, expiresAt,
      });
      return { code, expiresAt };
    } catch (error) {
      if (error.code !== 6) throw error;
    }
  }
  throw new Error('Could not allocate an invitation code.');
}

module.exports = { projectId, organizationId, inviteRoles, inviteId, createInvite };
