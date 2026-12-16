(() => {
    const form = document.getElementById('contactEnquiryForm');
    const status = document.getElementById('contactEnquiryStatus');
    const button = form.querySelector('button[type="submit"]');
    const inputs = form.querySelectorAll('input, textarea');
    const config = window.VELORA_SUPABASE;
    const messages = {
        accepted: ['Запитването е изпратено.', 'Your enquiry was sent.'],
        sending: ['Изпращаме запитването…', 'Sending your enquiry…'],
        invalid: ['Проверете името, имейла и текста на запитването.', 'Check your name, email and enquiry.'],
        limited: ['Изпратени са твърде много запитвания. Опитайте по-късно.', 'Too many enquiries were sent. Try again later.'],
        unavailable: ['Изпращането е недостъпно. Пишете ни на protectvelora@gmail.com.', 'Sending is unavailable. Email us at protectvelora@gmail.com.']
    };
    let submissionId;
    let sending = false;
    let message = '';

    function show(result) {
        message = result;
        if (!result) {
            status.textContent = '';
            return;
        }
        status.textContent = messages[result][document.documentElement.lang === 'en' ? 1 : 0];
        status.classList.toggle('is-error', result !== 'accepted' && result !== 'sending');
    }

    document.getElementById('languageToggle')?.addEventListener('click', () => show(message));
    if (!config || !window.crypto?.randomUUID) {
        show('unavailable');
        return;
    }

    button.disabled = false;
    form.addEventListener('input', () => {
        submissionId = undefined;
        if (!sending) show('');
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (sending) return;
        const fields = new FormData(form);
        const senderName = fields.get('name').trim();
        const enquiry = fields.get('message').trim();
        if (!senderName || !enquiry) {
            show('invalid');
            return;
        }
        submissionId ??= window.crypto.randomUUID();
        sending = true;
        button.disabled = true;
        inputs.forEach(input => { input.disabled = true; });
        show('sending');

        try {
            const response = await fetch(`${config.url}/rest/v1/rpc/submit_contact_enquiry`, {
                method: 'POST',
                headers: { apikey: config.publishableKey, 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    submission_id: submissionId, sender_name: senderName,
                    sender_email: fields.get('email').trim(), sender_phone: fields.get('phone').trim(),
                    enquiry, website: fields.get('website')
                })
            });
            if (!response.ok) throw new Error('Contact submission failed');
            const result = await response.json();
            if (result === 'accepted') {
                form.reset();
                submissionId = undefined;
            }
            show(Object.hasOwn(messages, result) ? result : 'unavailable');
        } catch {
            show('unavailable');
        } finally {
            sending = false;
            button.disabled = false;
            inputs.forEach(input => { input.disabled = false; });
        }
    });
})();
