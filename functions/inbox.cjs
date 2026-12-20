const inbox = (organization, uid) => organization.collection('inboxes').doc(uid).collection('items');
const recentInbox = (organization, uid) => inbox(organization, uid).orderBy('createdAt', 'desc').limit(50);

module.exports = { inbox, recentInbox };
