(() => {
    const nav = document.getElementById('nav');
    const languageToggle = document.getElementById('languageToggle');
    const utilities = languageToggle.parentElement;
    const actions = utilities.closest('.header-actions');
    const accountLink = document.body.classList.contains('home-page')
        ? actions.querySelector('.nav-account-button')
        : null;
    const mobileLayout = window.matchMedia('(max-width: 900px)');

    function placeControls() {
        if (mobileLayout.matches) {
            if (accountLink) nav.append(accountLink);
            nav.append(languageToggle);
        } else {
            if (accountLink) actions.prepend(accountLink);
            utilities.prepend(languageToggle);
        }
    }

    placeControls();
    mobileLayout.addEventListener('change', placeControls);
})();
