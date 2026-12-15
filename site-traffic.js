(() => {
    const config = window.VELORA_SUPABASE;
    if (!config || !['veloraprotect.com', 'www.veloraprotect.com'].includes(location.hostname)) return;
    if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;

    function recordVisit() {
        fetch(`${config.url}/rest/v1/rpc/record_site_visit`, {
            method: 'POST',
            headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' },
            body: '{}',
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            keepalive: true
        }).catch(() => {
            // A failed measurement should not interrupt the visit.
        });
    }

    if (document.prerendering) {
        document.addEventListener('prerenderingchange', recordVisit, { once: true });
    } else {
        recordVisit();
    }
})();
