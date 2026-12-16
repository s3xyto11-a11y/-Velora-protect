(function () {
    'use strict';

    const login = document.getElementById('adminLogin');
    const loginForm = document.getElementById('adminLoginForm');
    const passwordInput = document.getElementById('adminPassword');
    const loginMessage = document.getElementById('adminLoginMessage');
    const loginButton = loginForm.querySelector('button[type="submit"]');
    const config = window.VELORA_SUPABASE || {};
    const supabaseUrl = String(config.url || '').replace(/\/$/, '');
    const supabaseKey = String(config.publishableKey || '');
    const adminEmail = 'protectvelora@gmail.com';
    const supabaseReady = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(supabaseUrl) && supabaseKey.length > 20;
    let accessToken = '';
    let expiresAt = 0;

    loginForm.addEventListener('submit', async event => {
        event.preventDefault();
        if (!supabaseReady || loginButton.disabled) return;
        loginButton.disabled = true;
        loginMessage.textContent = 'Проверяваме достъпа…';
        const credentials = { email: adminEmail, password: passwordInput.value };
        passwordInput.value = '';

        try {
            const response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=password`, {
                method: 'POST',
                headers: { apikey: supabaseKey, 'Content-Type': 'application/json' },
                body: JSON.stringify(credentials)
            });
            if (!response.ok) throw new Error('Входът е неуспешен.');
            const session = await response.json();
            if (session.user?.app_metadata?.velora_admin !== true || !session.access_token ||
                !Number.isFinite(session.expires_in) || session.expires_in <= 0) {
                throw new Error('Липсва администраторски достъп.');
            }
            accessToken = session.access_token;
            expiresAt = Date.now() + session.expires_in * 1000;
            loginMessage.textContent = '';
            document.body.classList.remove('is-locked');
            login.hidden = true;
            window.setTimeout(endSession, session.expires_in * 1000);
            document.getElementById('adminLogout').focus();
            initializeAdmin();
        } catch {
            loginMessage.textContent = 'Входът е неуспешен. Проверете паролата и администраторския достъп.';
            passwordInput.focus();
        } finally {
            loginButton.disabled = false;
        }
    });

    function endSession() {
        accessToken = '';
        expiresAt = 0;
        window.location.reload();
    }

    document.getElementById('adminLogout').addEventListener('click', endSession);
    if (!supabaseReady) {
        loginButton.disabled = true;
        loginMessage.textContent = 'Входът в админ панела в момента е недостъпен.';
    }

    function initializeAdmin() {
    const MAX_SIZE = 8 * 1024 * 1024;
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    const form = document.getElementById('uploadForm');
    const input = document.getElementById('imageInput');
    const dropZone = document.getElementById('dropZone');
    const preview = document.getElementById('imagePreview');
    const changeImage = document.getElementById('changeImage');
    const message = document.getElementById('formMessage');
    const submitButton = document.getElementById('submitButton');
    const projectsContainer = document.getElementById('adminProjects');
    const emptyState = document.getElementById('adminEmpty');
    const projectCount = document.getElementById('projectCount');
    const template = document.getElementById('adminProjectTemplate');
    const adminReviews = document.getElementById('adminReviews');
    const adminReviewsEmpty = document.getElementById('adminReviewsEmpty');
    const adminReviewMessage = document.getElementById('adminReviewMessage');
    const adminReviewTemplate = document.getElementById('adminReviewTemplate');
    const reviewCount = document.getElementById('reviewCount');
    let selectedFile = null;
    let previewUrl = null;
    let renderedUrls = [];
    let currentFolderId = null;
    let galleryRenderVersion = 0;
    const folderForm = document.getElementById('folderForm');
    const folderList = document.getElementById('folderList');
    const breadcrumbs = document.getElementById('folderBreadcrumbs');
    const folderMessage = document.getElementById('folderMessage');

    function openFolder(id) {
        currentFolderId = id;
        folderMessage.textContent = '';
        showMessage('');
        renderProjects();
    }

    function renderFolders(folders) {
        const path = [];
        const visited = new Set();
        let folder = folders.find(item => item.id === currentFolderId);
        while (folder && !visited.has(folder.id)) {
            visited.add(folder.id);
            path.unshift(folder);
            folder = folders.find(item => item.id === folder.parentId);
        }
        breadcrumbs.replaceChildren();
        [{ id: null, name: 'Галерия' }, ...path].forEach((item, index, items) => {
            if (index) {
                const separator = document.createElement('span');
                separator.textContent = ' / ';
                separator.setAttribute('aria-hidden', 'true');
                breadcrumbs.appendChild(separator);
            }
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = item.name;
            if (index === items.length - 1) button.setAttribute('aria-current', 'location');
            button.addEventListener('click', () => openFolder(item.id));
            breadcrumbs.appendChild(button);
        });
        document.getElementById('uploadFolderPath').textContent = ['Галерия', ...path.map(item => item.name)].join(' / ');
        folderList.replaceChildren();
        const children = folders.filter(item => (item.parentId || null) === currentFolderId)
            .sort((a, b) => a.name.localeCompare(b.name, 'bg'));
        document.getElementById('foldersEmpty').hidden = children.length > 0;
        children.forEach(item => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'folder-button';
            const icon = document.createElement('span');
            icon.textContent = '▱';
            icon.setAttribute('aria-hidden', 'true');
            const label = document.createElement('span');
            label.textContent = item.name;
            button.append(icon, label);
            button.addEventListener('click', () => openFolder(item.id));
            folderList.appendChild(button);
        });
    }

    folderForm.addEventListener('submit', async event => {
        event.preventDefault();
        const button = folderForm.querySelector('button');
        button.disabled = true;
        folderMessage.textContent = '';
        folderMessage.classList.remove('is-error');
        try {
            await window.VeloraGallery.addFolder(folderForm.elements.folderName.value, currentFolderId);
            folderForm.reset();
            await renderProjects();
            folderMessage.textContent = 'Папката е създадена. Отворете я, за да добавите подпапки или снимки.';
        } catch (error) {
            folderMessage.textContent = error.message;
            folderMessage.classList.add('is-error');
        } finally {
            button.disabled = false;
        }
    });

    function showMessage(text, isError = false) {
        message.textContent = text;
        message.classList.toggle('is-error', isError);
    }

    function clearPreview() {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = null;
        selectedFile = null;
        input.value = '';
        preview.removeAttribute('src');
        dropZone.classList.remove('has-image');
        changeImage.hidden = true;
    }

    function selectFile(file) {
        showMessage('');
        if (!file) return;
        if (!allowedTypes.includes(file.type)) {
            showMessage('Изберете JPG, PNG или WebP снимка.', true);
            return;
        }
        if (file.size > MAX_SIZE) {
            showMessage('Снимката е по-голяма от 8 MB.', true);
            return;
        }
        clearPreview();
        selectedFile = file;
        previewUrl = URL.createObjectURL(file);
        preview.src = previewUrl;
        dropZone.classList.add('has-image');
        changeImage.hidden = false;
    }

    input.addEventListener('change', () => selectFile(input.files[0]));
    changeImage.addEventListener('click', event => {
        event.preventDefault();
        input.click();
    });

    ['dragenter', 'dragover'].forEach(eventName => dropZone.addEventListener(eventName, event => {
        event.preventDefault();
        dropZone.classList.add('is-dragging');
    }));
    ['dragleave', 'drop'].forEach(eventName => dropZone.addEventListener(eventName, event => {
        event.preventDefault();
        dropZone.classList.remove('is-dragging');
    }));
    dropZone.addEventListener('drop', event => selectFile(event.dataTransfer.files[0]));

    function formatDate(timestamp) {
        return new Intl.DateTimeFormat('bg-BG', { day: '2-digit', month: 'short', year: 'numeric' }).format(timestamp);
    }

    async function requestAdminData(table, query, options = {}) {
        if (!accessToken || Date.now() >= expiresAt) {
            endSession();
            throw new Error('Сесията е изтекла.');
        }
        const headers = {
            apikey: supabaseKey,
            Authorization: `Bearer ${accessToken}`,
            ...options.headers
        };
        const search = query ? `?${query}` : '';
        const response = await fetch(`${supabaseUrl}/rest/v1/${table}${search}`, { ...options, headers });
        if (response.status === 401) endSession();
        if (!response.ok) throw new Error('Не успяхме да обработим заявката.');
        return response.json();
    }

    const trafficToday = document.getElementById('adminTrafficToday');
    const trafficMonth = document.getElementById('adminTrafficMonth');
    const trafficMessage = document.getElementById('adminTrafficMessage');
    const trafficRefresh = document.getElementById('adminTrafficRefresh');
    const trafficNumber = new Intl.NumberFormat('bg-BG');

    async function loadTraffic() {
        trafficRefresh.disabled = true;
        trafficMessage.classList.remove('is-error');
        trafficMessage.textContent = 'Зареждаме посещаемостта…';

        try {
            const { today, month } = await requestAdminData('rpc/site_traffic_totals', '', { cache: 'no-store' });
            trafficToday.textContent = trafficNumber.format(today);
            trafficMonth.textContent = trafficNumber.format(month);
            trafficMessage.textContent = '';
        } catch {
            trafficToday.textContent = '—';
            trafficMonth.textContent = '—';
            trafficMessage.classList.add('is-error');
            trafficMessage.textContent = 'Посещаемостта в момента е недостъпна.';
        } finally {
            trafficRefresh.disabled = false;
        }
    }

    trafficRefresh.addEventListener('click', loadTraffic);

    const engagementRows = document.getElementById('adminEngagementRows');
    const engagementTable = document.getElementById('adminEngagementTable');
    const engagementMessage = document.getElementById('adminEngagementMessage');
    const engagementRefresh = document.getElementById('adminEngagementRefresh');
    const engagementSections = {
        home: 'Начало', surfaces: 'Повърхности', process: 'Процес', films: 'Фолиа', useful: 'Полезно',
        gallery: 'Галерия', about: 'За нас', faq: 'Въпроси', reviews: 'Мнения', contact: 'Контакт'
    };

    function formatEngagementTime(seconds) {
        const hours = Math.floor(seconds / 3600);
        const minutes = Math.floor(seconds / 60) % 60;
        if (hours) return `${hours} ч. ${minutes} мин.`;
        if (minutes) return `${minutes} мин. ${seconds % 60} сек.`;
        return `${seconds} сек.`;
    }

    async function loadEngagement() {
        engagementRefresh.disabled = true;
        engagementMessage.classList.remove('is-error');
        engagementMessage.textContent = 'Зареждаме активността…';

        try {
            const clients = await requestAdminData('rpc/client_engagement_report', '', { cache: 'no-store' });
            engagementRows.replaceChildren();
            for (const client of clients) {
                const row = engagementRows.insertRow();
                row.insertCell().textContent = client.client_name ? `${client.client_name} (${client.client_email})` : client.client_email;
                row.insertCell().textContent = engagementSections[client.section];
                row.insertCell().textContent = formatEngagementTime(client.section_seconds);
                row.insertCell().textContent = formatEngagementTime(client.total_seconds);
            }
            engagementTable.hidden = clients.length === 0;
            engagementMessage.textContent = clients.length ? '' : 'Още няма споделена активност за този месец.';
        } catch {
            engagementTable.hidden = true;
            engagementMessage.classList.add('is-error');
            engagementMessage.textContent = 'Отчетът в момента е недостъпен.';
        } finally {
            engagementRefresh.disabled = false;
        }
    }

    engagementRefresh.addEventListener('click', loadEngagement);

    const dailyEngagementRows = document.getElementById('adminDailyEngagementRows');
    const dailyEngagementTable = document.getElementById('adminDailyEngagementTable');
    const dailyEngagementMessage = document.getElementById('adminDailyEngagementMessage');
    const dailyEngagementRefresh = document.getElementById('adminDailyEngagementRefresh');
    const dailyEngagementMore = document.getElementById('adminDailyEngagementMore');
    const dailyFilters = document.getElementById('adminDailyEngagementFilters');
    const dailyTopPages = document.getElementById('adminDailyPages');
    const dailyPagesMessage = document.getElementById('adminDailyPagesMessage');
    const dailyClientCount = document.getElementById('adminDailyClients');
    const dailyOpenCount = document.getElementById('adminDailyOpens');
    const dailyActiveTime = document.getElementById('adminDailyTime');
    const dailyEngagementPageSize = 30;
    const dailyTime = new Intl.DateTimeFormat('bg-BG', { timeStyle: 'medium', timeZone: 'Europe/Sofia' });
    let dailyReportVersion = 0;
    let dailySummaryVersion = 0;
    let appliedDailyFilters = { client_query: '', page_filter: '' };
    const engagementPages = {
        index: engagementSections.home, surfaces: engagementSections.surfaces, worktops: 'Кухненски плотове',
        tables: 'Маси', bars: 'Бар-плотове', 'other-surfaces': 'Други повърхности',
        process: engagementSections.process, guides: engagementSections.films, films: 'Матово и прозрачно фолио',
        useful: engagementSections.useful, preparation: 'Подготовка', care: 'Поддръжка',
        gallery: engagementSections.gallery, about: engagementSections.about, faq: engagementSections.faq,
        reviews: engagementSections.reviews, contact: engagementSections.contact
    };

    for (const [page, label] of Object.entries(engagementPages)) {
        const option = document.createElement('option');
        option.value = `${page}.html`;
        option.textContent = label;
        dailyFilters.elements.page.append(option);
    }

    function engagementPageName(page) {
        return engagementPages[page.replace(/\.html$/, '')] || page;
    }

    async function loadDailySummary() {
        const version = ++dailySummaryVersion;
        dailyPagesMessage.classList.remove('is-error');
        dailyPagesMessage.textContent = 'Зареждаме обобщението…';
        try {
            const summary = await requestAdminData('rpc/daily_engagement_summary', '', { cache: 'no-store' });
            if (version !== dailySummaryVersion) return;
            dailyClientCount.textContent = trafficNumber.format(summary.clients);
            dailyOpenCount.textContent = trafficNumber.format(summary.opens);
            dailyActiveTime.textContent = formatEngagementTime(summary.active_seconds);
            dailyTopPages.replaceChildren();
            dailyPagesMessage.textContent = summary.top_pages.length ? '' : 'Още няма отчетени отваряния за днес.';

            for (const page of summary.top_pages) {
                const item = document.createElement('li');
                const button = document.createElement('button');
                const label = document.createElement('span');
                const count = document.createElement('span');
                const bar = document.createElement('progress');
                button.type = 'button';
                label.textContent = engagementPageName(page.page);
                count.textContent = trafficNumber.format(page.opens);
                bar.max = summary.top_pages[0].opens;
                bar.value = page.opens;
                bar.setAttribute('aria-hidden', 'true');
                button.setAttribute('aria-label', `${label.textContent}, отваряния ${count.textContent}. Покажете клиентите.`);
                button.addEventListener('click', () => {
                    dailyFilters.elements.page.value = page.page;
                    loadDailyEngagement(true);
                });
                button.append(label, count, bar);
                item.append(button);
                dailyTopPages.append(item);
            }
        } catch {
            if (version !== dailySummaryVersion) return;
            dailyClientCount.textContent = '—';
            dailyOpenCount.textContent = '—';
            dailyActiveTime.textContent = '—';
            dailyTopPages.replaceChildren();
            dailyPagesMessage.classList.add('is-error');
            dailyPagesMessage.textContent = 'Обобщението в момента е недостъпно.';
        }
    }

    async function loadDailyEngagement(reset = false) {
        const version = ++dailyReportVersion;
        if (reset) {
            appliedDailyFilters = { client_query: dailyFilters.elements.client.value.trim(), page_filter: dailyFilters.elements.page.value };
        }
        dailyEngagementRefresh.disabled = true;
        dailyEngagementMore.disabled = true;
        dailyEngagementMessage.classList.remove('is-error');
        dailyEngagementMessage.textContent = 'Зареждаме активността за днес…';
        const query = new URLSearchParams({
            ...appliedDailyFilters,
            order: 'last_opened_at.desc.nullslast,active_seconds.desc,client_email.asc,page.asc',
            offset: String(reset ? 0 : dailyEngagementRows.rows.length),
            limit: String(dailyEngagementPageSize + 1)
        });

        try {
            const entries = await requestAdminData('rpc/daily_engagement_report', query, { cache: 'no-store' });
            if (version !== dailyReportVersion) return;
            if (reset) dailyEngagementRows.replaceChildren();
            for (const entry of entries.slice(0, dailyEngagementPageSize)) {
                const row = dailyEngagementRows.insertRow();
                const clientCell = row.insertCell();
                clientCell.textContent = entry.client_name || entry.client_email;
                if (entry.client_name) {
                    const email = document.createElement('span');
                    email.className = 'admin-activity-client-email';
                    email.textContent = entry.client_email;
                    clientCell.append(email);
                }
                row.insertCell().textContent = engagementPageName(entry.page);
                row.insertCell().textContent = trafficNumber.format(entry.opens);
                row.insertCell().textContent = entry.last_opened_at ? dailyTime.format(new Date(entry.last_opened_at)) : '—';
                row.insertCell().textContent = formatEngagementTime(entry.active_seconds);
            }
            dailyEngagementTable.hidden = dailyEngagementRows.rows.length === 0;
            dailyEngagementMore.hidden = entries.length <= dailyEngagementPageSize;
            dailyEngagementMessage.textContent = dailyEngagementTable.hidden
                ? (appliedDailyFilters.client_query || appliedDailyFilters.page_filter
                    ? 'Няма активност, която да отговаря на филтрите.' : 'Още няма споделена активност за днес.')
                : '';
        } catch {
            if (version !== dailyReportVersion) return;
            if (reset) {
                dailyEngagementTable.hidden = true;
                dailyEngagementMore.hidden = true;
            }
            dailyEngagementMessage.classList.add('is-error');
            dailyEngagementMessage.textContent = 'Дневният отчет в момента е недостъпен.';
        } finally {
            if (version === dailyReportVersion) {
                dailyEngagementRefresh.disabled = false;
                dailyEngagementMore.disabled = false;
            }
        }
    }

    function refreshDailyEngagement() {
        loadDailySummary();
        loadDailyEngagement(true);
    }

    dailyEngagementRefresh.addEventListener('click', refreshDailyEngagement);
    dailyEngagementMore.addEventListener('click', () => loadDailyEngagement());
    dailyFilters.addEventListener('submit', event => {
        event.preventDefault();
        loadDailyEngagement(true);
    });

    const customerRows = document.getElementById('adminCustomerRows');
    const customerTable = document.getElementById('adminCustomerTable');
    const customerMessage = document.getElementById('adminCustomerMessage');
    const customersRefresh = document.getElementById('adminCustomersRefresh');
    const customersMore = document.getElementById('adminCustomersMore');
    const customerDeleteDialog = document.getElementById('adminCustomerDelete');
    const customerDeleteForm = document.getElementById('adminCustomerDeleteForm');
    const customerDeleteEmail = document.getElementById('adminCustomerDeleteEmail');
    const customerDeleteConfirmation = document.getElementById('adminCustomerDeleteConfirmation');
    const customerDeleteMessage = document.getElementById('adminCustomerDeleteMessage');
    const customerDeleteCancel = document.getElementById('adminCustomerDeleteCancel');
    const customerDeleteSubmit = document.getElementById('adminCustomerDeleteSubmit');
    let customerToDelete = null;
    let deletingCustomer = false;
    const customerPageSize = 25;
    const registrationDate = new Intl.DateTimeFormat('bg-BG', {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Sofia'
    });

    async function loadCustomers(reset = false) {
        customersRefresh.disabled = true;
        customersMore.disabled = true;
        customerMessage.classList.remove('is-error');
        customerMessage.textContent = 'Зареждаме клиентите…';
        const query = new URLSearchParams({
            select: 'user_id,full_name,email,promo_code,registered_at',
            order: 'registered_at.desc,user_id.desc',
            is_admin: 'eq.false',
            offset: String(reset ? 0 : customerRows.rows.length),
            limit: String(customerPageSize + 1)
        });

        try {
            const customers = await requestAdminData('customer_profiles', query);
            if (reset) customerRows.replaceChildren();
            customers.slice(0, customerPageSize).forEach(customer => {
                const row = customerRows.insertRow();
                row.insertCell().textContent = customer.full_name || '—';
                row.insertCell().textContent = customer.email;
                row.insertCell().textContent = customer.promo_code || '—';
                const time = document.createElement('time');
                time.dateTime = customer.registered_at;
                time.textContent = registrationDate.format(new Date(customer.registered_at));
                row.insertCell().append(time);
                const deleteButton = document.createElement('button');
                deleteButton.type = 'button';
                deleteButton.className = 'admin-gallery-link admin-customer-danger';
                deleteButton.textContent = 'Изтрий';
                deleteButton.setAttribute('aria-label', `Изтрий профила на ${customer.email}`);
                deleteButton.addEventListener('click', () => {
                    customerToDelete = customer;
                    customerDeleteEmail.textContent = customer.email;
                    customerDeleteConfirmation.value = '';
                    customerDeleteMessage.classList.remove('is-error');
                    customerDeleteMessage.textContent = '';
                    customerDeleteSubmit.disabled = true;
                    customerDeleteDialog.showModal();
                });
                row.insertCell().append(deleteButton);
            });
            customerTable.hidden = customerRows.rows.length === 0;
            customersMore.hidden = customers.length <= customerPageSize;
            customerMessage.textContent = customerTable.hidden ? 'Все още няма регистрирани клиенти.' : '';
        } catch {
            customerMessage.textContent = 'Клиентските профили не се заредиха. Опитайте отново.';
            customerMessage.classList.add('is-error');
        } finally {
            customersRefresh.disabled = false;
            customersMore.disabled = false;
        }
    }

    customersRefresh.addEventListener('click', () => loadCustomers(true));
    customersMore.addEventListener('click', () => loadCustomers());

    const enquiriesList = document.getElementById('adminEnquiriesList');
    const enquiriesStatus = document.getElementById('adminEnquiriesStatus');
    const enquiriesRefresh = document.getElementById('adminEnquiriesRefresh');
    const enquiriesMore = document.getElementById('adminEnquiriesMore');
    const enquiryPageSize = 15;

    async function loadEnquiries(reset = false) {
        enquiriesRefresh.disabled = true;
        enquiriesMore.disabled = true;
        enquiriesStatus.classList.remove('is-error');
        enquiriesStatus.textContent = 'Зареждаме запитванията…';
        const query = new URLSearchParams({
            select: 'name,email,phone,message,created_at',
            order: 'created_at.desc,id.desc',
            offset: String(reset ? 0 : enquiriesList.children.length),
            limit: String(enquiryPageSize + 1)
        });

        try {
            const enquiries = await requestAdminData('contact_enquiries', query, { cache: 'no-store' });
            if (reset) enquiriesList.replaceChildren();
            for (const enquiry of enquiries.slice(0, enquiryPageSize)) {
                const article = document.createElement('article');
                const name = document.createElement('h3');
                name.textContent = enquiry.name;
                const contact = document.createElement('p');
                contact.className = 'admin-enquiry-contact';
                const time = document.createElement('time');
                time.dateTime = enquiry.created_at;
                time.textContent = registrationDate.format(new Date(enquiry.created_at));
                const emailLink = document.createElement('a');
                emailLink.textContent = enquiry.email;
                emailLink.href = `mailto:${encodeURIComponent(enquiry.email).replace('%40', '@')}`;
                contact.append(time, ' · ', emailLink);
                if (enquiry.phone) contact.append(' · ', enquiry.phone);
                const message = document.createElement('p');
                message.className = 'admin-enquiry-text';
                message.textContent = enquiry.message;
                article.append(name, contact, message);
                enquiriesList.append(article);
            }
            enquiriesMore.hidden = enquiries.length <= enquiryPageSize;
            enquiriesStatus.textContent = enquiriesList.children.length ? '' : 'Още няма запитвания през формата.';
        } catch {
            enquiriesStatus.classList.add('is-error');
            enquiriesStatus.textContent = 'Запитванията не се заредиха. Опитайте отново.';
        } finally {
            enquiriesRefresh.disabled = false;
            enquiriesMore.disabled = false;
        }
    }

    enquiriesRefresh.addEventListener('click', () => loadEnquiries(true));
    enquiriesMore.addEventListener('click', () => loadEnquiries());

    customerDeleteConfirmation.addEventListener('input', () => {
        customerDeleteSubmit.disabled = deletingCustomer || customerDeleteConfirmation.value !== 'DELETE';
    });
    customerDeleteCancel.addEventListener('click', () => customerDeleteDialog.close());
    customerDeleteDialog.addEventListener('close', () => { customerToDelete = null; });
    customerDeleteDialog.addEventListener('cancel', event => {
        if (deletingCustomer) event.preventDefault();
    });

    customerDeleteForm.addEventListener('submit', async event => {
        event.preventDefault();
        const confirmation = customerDeleteConfirmation.value;
        if (deletingCustomer || !customerToDelete || confirmation !== 'DELETE') return;

        const customer = customerToDelete;
        deletingCustomer = true;
        customerDeleteSubmit.disabled = true;
        customerDeleteCancel.disabled = true;
        customerDeleteConfirmation.disabled = true;
        customerDeleteMessage.classList.remove('is-error');
        customerDeleteMessage.textContent = 'Изтриваме профила…';

        try {
            const deleted = await requestAdminData('rpc/delete_customer', '', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ target_id: customer.user_id, target_email: customer.email, confirmation })
            });
            customerDeleteDialog.close();
            if (deleted) {
                for (const row of customerRows.rows) {
                    if (row.cells[1].textContent === customer.email) {
                        row.remove();
                        break;
                    }
                }
                loadEngagement();
                refreshDailyEngagement();
            }
            await loadCustomers(true);
            if (!customerMessage.classList.contains('is-error')) {
                customerMessage.textContent = deleted ? 'Клиентският профил е изтрит.' : 'Профилът вече липсва или данните му са променени.';
            }
            customersRefresh.focus();
        } catch {
            customerDeleteMessage.classList.add('is-error');
            customerDeleteMessage.textContent = 'Профилът не можа да се изтрие. Опитайте отново.';
        } finally {
            deletingCustomer = false;
            customerDeleteCancel.disabled = false;
            customerDeleteConfirmation.disabled = false;
            customerDeleteSubmit.disabled = customerDeleteConfirmation.value !== 'DELETE';
        }
    });

    function showReviewMessage(text, isError = false) {
        adminReviewMessage.textContent = text;
        adminReviewMessage.classList.toggle('is-error', isError);
    }

    async function moderateReview(reviewId, action, article) {
        if (action === 'delete' && !window.confirm('Да изтрия ли този отзив окончателно?')) return;
        article.querySelectorAll('button').forEach(button => { button.disabled = true; });
        showReviewMessage('Запазване…');

        try {
            const headers = { 'Content-Type': 'application/json', Prefer: 'return=representation' };
            const query = `id=eq.${encodeURIComponent(reviewId)}&select=id`;
            const updated = await requestAdminData('reviews', query, action === 'delete'
                ? { method: 'DELETE', headers }
                : { method: 'PATCH', headers, body: JSON.stringify({ approved: action === 'approve' }) });
            if (!updated.length) throw new Error('Отзивът липсва или нямате права за тази промяна.');
            await loadReviewModeration();
            showReviewMessage(action === 'approve' ? 'Отзивът е публикуван.' : action === 'hide' ? 'Отзивът е скрит.' : 'Отзивът е изтрит.');
        } catch (error) {
            showReviewMessage(error.message, true);
            article.querySelectorAll('button').forEach(button => { button.disabled = false; });
        }
    }

    async function loadReviewModeration() {
        showReviewMessage('Зареждане на мненията…');
        adminReviews.replaceChildren();
        try {
            const reviews = await requestAdminData('reviews', 'select=id,name,project_type,comment,approved,likes_count,created_at&order=created_at.desc');
            reviewCount.textContent = reviews.length;
            adminReviewsEmpty.hidden = reviews.length > 0;

            reviews.forEach(review => {
                const fragment = adminReviewTemplate.content.cloneNode(true);
                const article = fragment.querySelector('.admin-review');
                const status = fragment.querySelector('.admin-review-status');
                const time = fragment.querySelector('time');
                const approveButton = fragment.querySelector('.approve-review');
                const hideButton = fragment.querySelector('.hide-review');
                const removeButton = fragment.querySelector('.remove-review');

                status.textContent = review.approved ? 'ПУБЛИКУВАН' : 'ЧАКА ОДОБРЕНИЕ';
                status.classList.toggle('is-approved', review.approved);
                time.dateTime = new Date(review.created_at).toISOString();
                time.textContent = formatDate(new Date(review.created_at));
                fragment.querySelector('blockquote').textContent = review.comment;
                fragment.querySelector('.admin-review-avatar').textContent = review.name.trim().charAt(0).toLocaleUpperCase('bg');
                fragment.querySelector('.admin-review-person b').textContent = review.name;
                fragment.querySelector('.admin-review-person span').textContent = review.project_type;
                fragment.querySelector('.admin-review-likes b').textContent = Number(review.likes_count) || 0;
                approveButton.hidden = review.approved;
                hideButton.hidden = !review.approved;
                approveButton.addEventListener('click', () => moderateReview(review.id, 'approve', article));
                hideButton.addEventListener('click', () => moderateReview(review.id, 'hide', article));
                removeButton.addEventListener('click', () => moderateReview(review.id, 'delete', article));
                adminReviews.appendChild(fragment);
            });
            showReviewMessage('');
        } catch (error) {
            adminReviewsEmpty.hidden = true;
            showReviewMessage(error.message, true);
        }
    }

    async function renderProjects() {
        const renderVersion = ++galleryRenderVersion;
        const folderId = currentFolderId;

        try {
            const [allProjects, folders] = await Promise.all([
                window.VeloraGallery.getAll(), window.VeloraGallery.getFolders()
            ]);
            if (renderVersion !== galleryRenderVersion) return;
            renderFolders(folders);
            renderedUrls.forEach(url => URL.revokeObjectURL(url));
            renderedUrls = [];
            projectsContainer.replaceChildren();
            const projects = allProjects.filter(project => (project.folderId || null) === folderId);
            projectCount.textContent = projects.length;
            emptyState.hidden = projects.length > 0;

            projects.forEach(project => {
                const fragment = template.content.cloneNode(true);
                const article = fragment.querySelector('.admin-project');
                const image = fragment.querySelector('img');
                const category = fragment.querySelector('span');
                const title = fragment.querySelector('h3');
                const time = fragment.querySelector('time');
                const deleteButton = fragment.querySelector('.delete-project');
                const imageUrl = URL.createObjectURL(project.image);
                renderedUrls.push(imageUrl);

                image.src = imageUrl;
                image.alt = project.alt || project.title;
                category.textContent = project.category;
                title.textContent = project.title;
                time.dateTime = new Date(project.createdAt).toISOString();
                time.textContent = formatDate(project.createdAt);
                deleteButton.addEventListener('click', async () => {
                    const confirmed = window.confirm(`Да изтрия ли „${project.title}“ от галерията?`);
                    if (!confirmed) return;
                    deleteButton.disabled = true;
                    try {
                        await window.VeloraGallery.remove(project.id);
                        article.remove();
                        await renderProjects();
                        showMessage('Проектът беше изтрит.');
                    } catch (error) {
                        showMessage(error.message, true);
                    }
                });
                projectsContainer.appendChild(fragment);
            });
        } catch (error) {
            showMessage(error.message, true);
        }
    }

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const title = form.elements.title.value.trim();
        const category = form.elements.category.value.trim();
        const alt = form.elements.alt.value.trim();

        if (!selectedFile) {
            showMessage('Първо изберете снимка.', true);
            return;
        }
        if (!title || !category) {
            showMessage('Добавете заглавие и категория.', true);
            return;
        }

        submitButton.disabled = true;
        showMessage('Снимката се добавя…');
        try {
            await window.VeloraGallery.add({ image: selectedFile, title, category, alt, folderId: currentFolderId });
            form.reset();
            clearPreview();
            await renderProjects();
            showMessage('Готово — проектът вече е в галерията.');
        } catch (error) {
            showMessage(error.message, true);
        } finally {
            submitButton.disabled = false;
        }
    });

    window.addEventListener('beforeunload', () => {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        renderedUrls.forEach(url => URL.revokeObjectURL(url));
    });

    renderProjects();
    loadReviewModeration();
    loadCustomers(true);
    loadEnquiries(true);
    loadTraffic();
    loadEngagement();
    refreshDailyEngagement();
    }
}());
