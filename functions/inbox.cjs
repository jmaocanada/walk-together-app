const inbox = (organization, uid) => organization.collection('inboxes').doc(uid).collection('items');
async function recentInbox(organization, uid, countOnly = false) {
  const limit = 50;
  const ordered = inbox(organization, uid).orderBy('createdAt', 'desc').limit(limit);
  const query = countOnly ? ordered.select('createdAt', 'kind', 'read', 'deleted') : ordered;
  const visible = [];
  let page = await query.get();
  while (!page.empty) {
    for (const item of page.docs) {
      if (item.get('deleted')) continue;
      visible.push(item);
      if (visible.length === limit) return visible;
    }
    if (page.size < limit) break;
    page = await query.startAfter(page.docs.at(-1)).get();
  }
  return visible;
}

module.exports = { inbox, recentInbox };
