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

    const customerRows = document.getElementById('adminCustomerRows');
    const customerTable = document.getElementById('adminCustomerTable');
    const customerMessage = document.getElementById('adminCustomerMessage');
    const customersRefresh = document.getElementById('adminCustomersRefresh');
    const customersMore = document.getElementById('adminCustomersMore');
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
            select: 'full_name,email,promo_code,registered_at',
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
    loadTraffic();
    loadEngagement();
    }
}());
