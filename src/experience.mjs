// Returns true only when an explicit validation completes all of today's scheduled reviews.
export function completesToday(revisions, id, day) {
    const item = revisions.find(r => r.id === id);
    if (!item || item.done || item.due !== day)
        return false;
    const due = revisions.filter(r => r.due === day);
    return due.length > 0 && due.every(r => r.done || r.id === id);
}
