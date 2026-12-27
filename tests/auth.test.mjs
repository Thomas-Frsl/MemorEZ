import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recoverPassword } from '../src/sync.mjs';

const cases = [
    ['GitHub Pages', 'https://example.github.io/MemorEZ/', 'https://example.github.io/MemorEZ/'],
    ['Page index', 'https://example.github.io/MemorEZ/index.html?source=example#test', 'https://example.github.io/MemorEZ/'],
    ['Domaine dédié', 'https://example.org/', 'https://example.org/'],
    ['Développement local', 'http://localhost:8080/index.html', 'http://localhost:8080/'],
];

for (const [name, page, expected] of cases) {
    test(`Récupération du mot de passe : ${name}`, async t => {
        const previousWindow = globalThis.window;
        globalThis.window = {
            location: { href: page },
            MEMOREZ_CONFIG: { url: 'https://example.supabase.co', anonKey: 'public-test-key' },
        };
        t.after(() => {
            if (previousWindow === undefined)
                delete globalThis.window;
            else
                globalThis.window = previousWindow;
        });

        const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
        Object.defineProperty(globalThis, 'localStorage', {
            configurable: true,
            value: { getItem: () => null },
        });
        t.after(() => {
            if (storageDescriptor)
                Object.defineProperty(globalThis, 'localStorage', storageDescriptor);
            else
                delete globalThis.localStorage;
        });

        const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('{}'));
        await recoverPassword('example@example.org');
        assert.equal(fetchMock.mock.callCount(), 1);
        const [target, options] = fetchMock.mock.calls[0].arguments;
        const url = new URL(target);
        assert.equal(url.origin, 'https://example.supabase.co');
        assert.equal(url.pathname, '/auth/v1/recover');
        assert.equal(url.searchParams.get('redirect_to'), expected);
        assert.equal(options.method, 'POST');
        assert.deepEqual(JSON.parse(options.body), { email: 'example@example.org' });
    });
}
