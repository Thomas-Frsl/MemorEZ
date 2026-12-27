// Text-only notes: escape markup, then promote safe http(s) links.
export function escapeText(value) {
    return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}
export function renderNotes(value) {
    const text = String(value ?? '');
    const urls = /(?:https?:\/\/|www\.)[^\s<>"']+/gi;
    let html = '', cursor = 0, match;
    while ((match = urls.exec(text))) {
        html += escapeText(text.slice(cursor, match.index));
        let raw = match[0];
        // Closing punctuation is text, not part of an address.
        while (/[.,;:!?)}\]]$/.test(raw)) {
            const end = raw.slice(-1);
            if (end === ')' && (raw.match(/\(/g) || []).length >= (raw.match(/\)/g) || []).length)
                break;
            raw = raw.slice(0, -1);
        }
        const tail = match[0].slice(raw.length);
        try {
            const url = new URL(raw.startsWith('www.') ? `https://${raw}` : raw);
            if (!['https:', 'http:'].includes(url.protocol))
                throw Error('Protocol refused');
            html += `<a class="note-link" href="${escapeText(url.href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escapeText(raw)}</a>`;
        }
        catch {
            html += escapeText(raw);
        }
        html += escapeText(tail);
        cursor = urls.lastIndex;
    }
    return html + escapeText(text.slice(cursor));
}
