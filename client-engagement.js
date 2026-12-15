const sectionsByPage = {
    'surfaces.html': 'surfaces', 'worktops.html': 'surfaces', 'tables.html': 'surfaces',
    'bars.html': 'surfaces', 'other-surfaces.html': 'surfaces',
    'process.html': 'process', 'guides.html': 'films', 'films.html': 'films',
    'useful.html': 'useful', 'preparation.html': 'useful', 'care.html': 'useful',
    'gallery.html': 'gallery', 'about.html': 'about', 'faq.html': 'faq',
    'reviews.html': 'reviews', 'contact.html': 'contact'
};

const homeSections = {
    surfaces: 'surfaces', partnership: 'about', films: 'films', benefits: 'useful',
    process: 'process', reviews: 'reviews'
};

async function loadAuthClient(config) {
    if (!window.supabase) {
        await new Promise((resolve, reject) => {
            const script = document.createElement('script');
            script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0';
            script.onload = resolve;
            script.onerror = reject;
            document.head.append(script);
        });
    }
    return window.supabase.createClient(config.url, config.publishableKey, {
        auth: { flowType: 'pkce', detectSessionInUrl: false }
    });
}

export async function trackClientEngagement(config, storageKey) {
    const page = location.pathname.split('/').pop();
    const isHome = page === '' || page === 'index.html';
    const pageId = isHome ? 'index.html' : page;
    if (!isHome && !Object.hasOwn(sectionsByPage, page)) return;

    if (document.prerendering) {
        await new Promise(resolve => document.addEventListener('prerenderingchange', resolve, { once: true }));
    }
    const preferredUser = localStorage.getItem(storageKey);
    if (!preferredUser) return;
    const client = await loadAuthClient(config);
    const { data: { session: initialSession } } = await client.auth.getSession();
    if (initialSession?.user.id !== preferredUser) return;
    const dailyStorageKey = 'velora-daily-engagement-user';
    let session = initialSession;
    client.auth.onAuthStateChange((_, nextSession) => { session = nextSession; });

    const sections = isHome ? Array.from(document.querySelectorAll('main > section')) : [];
    const pending = new Map();
    const idleLimit = 60_000;
    let activeUntil = performance.now() + idleLimit;
    let lastSample = performance.now();
    let lastFlush = lastSample;
    let wasActive = false;
    let section = null;
    let pageRecorded = false;

    function currentSection() {
        if (!isHome) return sectionsByPage[page];
        const viewportCenter = innerHeight / 2;
        const current = sections.find(item => {
            const bounds = item.getBoundingClientRect();
            return bounds.top <= viewportCenter && bounds.bottom > viewportCenter;
        });
        if (!current) return null;
        if (current.classList.contains('contact-form-section')) return 'contact';
        return homeSections[current.id] || 'home';
    }

    function hasConsent() {
        return session?.user.id === preferredUser && localStorage.getItem(storageKey) === preferredUser;
    }

    function sharesPage() {
        return hasConsent() && localStorage.getItem(dailyStorageKey) === preferredUser;
    }

    function sendEngagement(sectionId, seconds, sharePage, pageOpened = false) {
        const rpc = sharePage ? 'record_client_page_engagement' : 'record_client_engagement';
        const payload = { section_id: sectionId, active_seconds: seconds };
        if (sharePage) {
            payload.page_id = pageId;
            if (pageOpened) payload.page_opened = true;
        }
        return fetch(`${config.url}/rest/v1/rpc/${rpc}`, {
            method: 'POST',
            headers: {
                apikey: config.publishableKey,
                Authorization: `Bearer ${session.access_token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(payload),
            keepalive: true,
            referrerPolicy: 'no-referrer',
            credentials: 'omit'
        }).then(async response => {
            if (sharePage && response.ok && await response.json() === false && sharesPage()) {
                localStorage.removeItem(dailyStorageKey);
            }
        }).catch(() => {});
    }

    function sample(now, pause = false) {
        const elapsed = Math.max(0, Math.min(5_000, now - lastSample, activeUntil - lastSample));
        if (section && wasActive && hasConsent()) {
            pending.set(section, (pending.get(section) || 0) + elapsed);
        }
        lastSample = now;
        wasActive = !pause && !document.hidden && document.hasFocus();
        section = wasActive ? currentSection() : null;
    }

    function flush(now) {
        lastFlush = now;
        if (!hasConsent()) {
            pending.clear();
            return;
        }

        for (const [sectionId, duration] of pending) {
            const seconds = Math.min(20, Math.floor(duration / 1_000));
            if (!seconds) continue;
            pending.set(sectionId, duration - seconds * 1_000);
            sendEngagement(sectionId, seconds, sharesPage());
        }
    }

    function resume() {
        const now = performance.now();
        sample(now);
        activeUntil = now + idleLimit;
        if (wasActive && !pageRecorded && sharesPage()) {
            pageRecorded = true;
            sendEngagement(section || 'home', 0, true, true);
        }
    }

    function pause() {
        const now = performance.now();
        sample(now, true);
        flush(now);
    }

    let lastInput = -Infinity;
    function markActivity(event) {
        const now = performance.now();
        if (!event.isTrusted || now - lastInput < 250) return;
        lastInput = now;
        resume();
    }

    for (const event of ['pointermove', 'pointerdown', 'keydown', 'scroll']) {
        window.addEventListener(event, markActivity, { passive: true });
    }
    window.addEventListener('focus', resume);
    window.addEventListener('blur', pause);
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', resume);
    document.addEventListener('visibilitychange', () => document.hidden ? pause() : resume());
    window.setInterval(() => {
        const now = performance.now();
        sample(now);
        if (now - lastFlush >= 15_000) flush(now);
    }, 5_000);
    resume();
}
