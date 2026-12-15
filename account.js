(function () {
    'use strict';

    const byId = id => document.getElementById(id);
    const status = byId('accountStatus');
    const config = window.VELORA_SUPABASE;

    function announce(message, isError = false) {
        status.textContent = message;
        status.classList.toggle('is-error', isError);
    }

    if (!window.supabase || !config?.url || !config.publishableKey) {
        announce('Профилът временно е недостъпен. Опитайте отново след малко.', true);
        return;
    }

    const client = window.supabase.createClient(config.url, config.publishableKey, {
        auth: { flowType: 'pkce' }
    });
    const callbackUrl = new URL('account.html', window.location.href).href;
    const authPanel = byId('accountAuth');
    const profilePanel = byId('accountProfile');
    const authForm = byId('accountAuthForm');
    const promoForm = byId('accountPromoForm');
    const engagementPanel = byId('accountEngagement');
    const engagementToggle = byId('accountEngagementToggle');
    const dailyEngagementPanel = byId('accountDailyEngagement');
    const dailyEngagementToggle = byId('accountDailyEngagementToggle');
    const googleButton = byId('accountGoogle');
    const switchButton = byId('accountSwitch');
    const forgotButton = byId('accountForgot');
    const email = authForm.elements.email;
    const password = authForm.elements.password;
    const controls = document.querySelectorAll('.account-card button');
    const titles = {
        login: 'Вход в профила',
        signup: 'Създайте профил',
        reset: 'Възстановяване на парола',
        recovery: 'Задайте нова парола'
    };
    let mode = 'login';
    let userId = null;
    const duplicatePromoMessage = 'Този промокод вече съществува.';
    let engagementEnabled = false;
    let dailyEngagementEnabled = false;

    function showDailyEngagementPreference(enabled, clientId = null) {
        dailyEngagementEnabled = enabled;
        dailyEngagementToggle.textContent = enabled ? 'Спрете и изтрийте дневния отчет' : 'Позволете дневен отчет по страници';
        try {
            if (enabled && clientId) {
                localStorage.setItem('velora-daily-engagement-user', clientId);
            } else {
                localStorage.removeItem('velora-daily-engagement-user');
            }
        } catch {
            // Sharing cannot start in a browser that blocks local storage.
        }
    }

    function showEngagementPreference(enabled, clientId = null) {
        engagementEnabled = enabled;
        engagementToggle.textContent = enabled ? 'Спрете споделянето и изтрийте отчета' : 'Позволете споделяне';
        dailyEngagementPanel.hidden = !enabled;
        if (!enabled) showDailyEngagementPreference(false);
        try {
            if (enabled && clientId) {
                localStorage.setItem('velora-engagement-user', clientId);
            } else {
                localStorage.removeItem('velora-engagement-user');
            }
        } catch {
            // Sharing cannot start in a browser that blocks local storage.
        }
    }

    function showField(id, visible) {
        const label = byId(id);
        label.hidden = !visible;
        label.querySelector('input').disabled = !visible;
    }

    function showForm(nextMode) {
        mode = nextMode;
        const registering = mode === 'signup';
        const recovering = mode === 'recovery';
        authPanel.hidden = false;
        profilePanel.hidden = true;
        byId('accountTitle').textContent = titles[mode];
        showField('accountNameField', registering);
        authForm.elements.name.required = registering;
        showField('accountRegistrationPromo', registering);
        showField('accountEmailField', !recovering);
        showField('accountPasswordField', mode !== 'reset');
        password.value = '';
        password.minLength = registering || recovering ? 8 : 0;
        password.autocomplete = registering || recovering ? 'new-password' : 'current-password';
        byId('accountPasswordLabel').textContent = registering || recovering ? 'Парола (поне 8 знака)' : 'Парола';
        byId('accountSubmit').textContent = mode === 'reset' ? 'Изпратете линк' :
            recovering ? 'Запазете паролата' : registering ? 'Регистрация' : 'Вход';
        googleButton.hidden = mode === 'reset' || recovering;
        forgotButton.hidden = mode !== 'login';
        switchButton.hidden = recovering;
        switchButton.textContent = mode === 'login' ? 'Създайте профил' : 'Обратно към входа';
    }

    async function perform(action, fallbackMessage) {
        controls.forEach(button => { button.disabled = true; });
        announce('Моля, изчакайте…');
        try {
            await action();
        } catch (error) {
            const messages = {
                email_not_confirmed: 'Потвърдете имейла си чрез линка в съобщението за регистрация.',
                invalid_credentials: 'Проверете имейла и паролата си.',
                weak_password: 'Изберете по-силна парола.',
                over_email_send_rate_limit: 'Изчакайте малко, преди да поискате нов имейл.'
            };
            announce(messages[error?.code] || fallbackMessage, true);
        } finally {
            controls.forEach(button => { button.disabled = false; });
        }
    }

    async function showProfile(user) {
        authPanel.hidden = true;
        profilePanel.hidden = false;
        promoForm.hidden = true;
        engagementPanel.hidden = true;
        promoForm.reset();
        byId('accountTitle').textContent = 'Клиентски профил';
        byId('profileName').textContent = '—';
        byId('profileEmail').textContent = user.email || '—';
        if (user.app_metadata?.velora_admin === true) {
            showEngagementPreference(false);
            announce('Влезли сте с администраторски профил.');
            return;
        }

        announce('Зареждаме профила…');
        const { data, error } = await client.from('customer_profiles')
            .select('full_name,email,promo_code,promo_code_conflict,engagement_enabled,daily_engagement_enabled').eq('user_id', user.id).maybeSingle();
        if (userId !== user.id) return;
        if (error || !data) {
            announce('Профилът не се зареди. Презаредете страницата и опитайте отново.', true);
            return;
        }
        byId('profileName').textContent = data.full_name || '—';
        byId('profileEmail').textContent = data.email;
        promoForm.elements.promo.value = data.promo_code || '';
        promoForm.hidden = false;
        showEngagementPreference(data.engagement_enabled === true, user.id);
        showDailyEngagementPreference(data.engagement_enabled === true && data.daily_engagement_enabled === true, user.id);
        engagementPanel.hidden = false;
        announce(data.promo_code_conflict ? duplicatePromoMessage : '', data.promo_code_conflict);
    }

    switchButton.addEventListener('click', () => {
        showForm(mode === 'login' ? 'signup' : 'login');
        announce('');
    });
    forgotButton.addEventListener('click', () => {
        showForm('reset');
        announce('');
        email.focus();
    });

    authForm.addEventListener('submit', event => {
        event.preventDefault();
        perform(async () => {
            const address = email.value.trim();
            if (mode === 'signup') {
                const name = authForm.elements.name.value.trim();
                if (!name) {
                    announce('Въведете името си.', true);
                    authForm.elements.name.focus();
                    return;
                }
                const promoCode = authForm.elements.promo.value.trim() || null;
                if (promoCode) {
                    const { data: taken, error } = await client.rpc('promo_code_taken', { candidate: promoCode });
                    if (error) throw error;
                    if (taken) {
                        announce(duplicatePromoMessage, true);
                        authForm.elements.promo.focus();
                        return;
                    }
                }
                const { data, error } = await client.auth.signUp({
                    email: address,
                    password: password.value,
                    options: {
                        emailRedirectTo: callbackUrl,
                        data: { full_name: name, promo_code: promoCode }
                    }
                });
                if (error) throw error;
                authForm.reset();
                if (!data.session) {
                    email.value = address;
                    showForm('login');
                    announce('Проверете пощата си за линк за потвърждение.');
                }
            } else if (mode === 'reset') {
                const { error } = await client.auth.resetPasswordForEmail(address, { redirectTo: callbackUrl });
                if (error) throw error;
                announce('Ако имейлът е регистриран, ще получите линк. Отворете го в този браузър.');
            } else if (mode === 'recovery') {
                const { data, error } = await client.auth.updateUser({ password: password.value });
                if (error) throw error;
                mode = 'login';
                password.value = '';
                userId = data.user.id;
                await showProfile(data.user);
            } else {
                const { error } = await client.auth.signInWithPassword({ email: address, password: password.value });
                if (error) throw error;
                password.value = '';
            }
        }, 'Заявката не успя. Опитайте отново след малко.');
    });

    googleButton.addEventListener('click', () => {
        perform(async () => {
            const settings = await fetch(`${config.url}/auth/v1/settings`, {
                headers: { apikey: config.publishableKey }
            });
            if (!settings.ok || !(await settings.json()).external?.google) {
                throw new Error('Google provider unavailable');
            }
            const { data, error } = await client.auth.signInWithOAuth({
                provider: 'google',
                options: { redirectTo: callbackUrl, skipBrowserRedirect: true }
            });
            if (error) throw error;
            window.location.assign(data.url);
        }, 'Входът с Google временно е недостъпен.');
    });

    promoForm.addEventListener('submit', event => {
        event.preventDefault();
        perform(async () => {
            const code = promoForm.elements.promo.value.trim() || null;
            const { error } = await client.from('customer_profiles').update({ promo_code: code })
                .eq('user_id', userId).select('promo_code').single();
            if (error?.code === '23505') {
                announce(duplicatePromoMessage, true);
                promoForm.elements.promo.focus();
                return;
            }
            if (error) throw error;
            promoForm.elements.promo.value = code || '';
            announce(code ? 'Промокодът е запазен.' : 'Промокодът е премахнат.');
        }, 'Промокодът не се запази. Опитайте отново.');
    });

    engagementToggle.addEventListener('click', () => {
        perform(async () => {
            const clientId = userId;
            const { data: enabled, error } = await client.rpc('set_client_engagement', { enabled: !engagementEnabled });
            if (error) throw error;
            if (userId !== clientId) return;
            showEngagementPreference(enabled, clientId);
            announce(enabled ? 'Споделянето е включено.' : 'Споделянето е спряно и отчетът ви е изтрит.');
        }, 'Настройката не се запази. Опитайте отново.');
    });

    dailyEngagementToggle.addEventListener('click', () => {
        perform(async () => {
            const clientId = userId;
            const { data: enabled, error } = await client.rpc('set_daily_engagement', { enabled: !dailyEngagementEnabled });
            if (error) throw error;
            if (userId !== clientId) return;
            showDailyEngagementPreference(enabled, clientId);
            announce(enabled ? 'Дневният отчет е включен.' : 'Дневният отчет е спрян и данните са изтрити.');
        }, 'Настройката не се запази. Опитайте отново.');
    });

    byId('accountLogout').addEventListener('click', () => {
        perform(async () => {
            const { error } = await client.auth.signOut({ scope: 'local' });
            if (error) throw error;
        }, 'Изходът не успя. Опитайте отново.');
    });

    const callback = new URL(window.location.href);
    const callbackError = callback.searchParams.has('error') ||
        new URLSearchParams(callback.hash.slice(1)).has('error');
    const returnedWithCode = callback.searchParams.has('code');

    client.auth.onAuthStateChange((event, session) => {
        // Supabase holds an Auth lock while notifying listeners.
        window.setTimeout(() => {
            if (event === 'PASSWORD_RECOVERY') {
                userId = null;
                showForm('recovery');
                announce('');
            } else if (event === 'SIGNED_OUT' || (event === 'INITIAL_SESSION' && !session)) {
                userId = null;
                showEngagementPreference(false);
                showForm('login');
                const failed = event === 'INITIAL_SESSION' && (callbackError || returnedWithCode);
                announce(failed ? 'Линкът или входът не можа да се завърши. Опитайте да влезете отново.' : '', failed);
                if (failed) window.history.replaceState(null, '', callbackUrl);
            } else if (session?.user.id !== userId && session?.user && mode !== 'recovery') {
                userId = session.user.id;
                showProfile(session.user);
            }
        }, 0);
    });
}());
