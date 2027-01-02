/* UninoPlot colour schemes shared by the launcher and the WPD pages. */
(() => {
    const STORAGE_KEY = 'uninoplot.theme.v1';
    const THEMES = [
        { id: 'ocean', name: '默认配色' },
        { id: 'claude', name: 'Claude' },
        { id: 'parchment', name: '羊皮纸' },
        { id: 'forest', name: '森林' },
        { id: 'dusk', name: '暮色' },
        { id: 'rose', name: '蔷薇' },
    ];
    const DEFAULT_THEME = THEMES[0].id;
    const ids = new Set(THEMES.map(theme => theme.id));

    function stored() {
        try {
            const value = localStorage.getItem(STORAGE_KEY);
            return ids.has(value) ? value : DEFAULT_THEME;
        } catch {
            return DEFAULT_THEME;
        }
    }

    function sync() {
        const current = stored();
        document.querySelectorAll('.uninoplot-theme-option, .uninoplot-theme-item').forEach(element => {
            const active = element.dataset.uninoplotTheme === current;
            if (element.classList.contains('uninoplot-theme-option')) {
                element.setAttribute('aria-pressed', String(active));
            } else {
                element.setAttribute('aria-checked', String(active));
            }
            element.classList.toggle('is-active', active);
        });
    }

    function apply(id) {
        if (!ids.has(id)) id = DEFAULT_THEME;
        document.documentElement.setAttribute('data-uninoplot-theme', id);
        try {
            localStorage.setItem(STORAGE_KEY, id);
        } catch {
            // The theme still applies for this page when storage is unavailable.
        }
        sync();
    }

    // Apply before first paint; this script is loaded in <head>.
    document.documentElement.setAttribute('data-uninoplot-theme', stored());

    function dot() {
        const span = document.createElement('span');
        span.className = 'uninoplot-theme-dot';
        span.setAttribute('aria-hidden', 'true');
        return span;
    }

    function renderPicker(container) {
        for (const theme of THEMES) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'uninoplot-theme-option';
            button.dataset.uninoplotTheme = theme.id;
            button.title = theme.name + ' 配色';
            button.append(dot(), document.createTextNode(theme.name));
            button.addEventListener('click', () => apply(theme.id));
            container.appendChild(button);
        }
    }

    function renderMenu(list) {
        for (const theme of THEMES) {
            const item = document.createElement('li');
            item.className = 'uninoplot-theme-item';
            item.dataset.uninoplotTheme = theme.id;
            item.setAttribute('role', 'menuitemradio');
            item.tabIndex = 0;
            const check = document.createElement('span');
            check.className = 'uninoplot-theme-check';
            check.setAttribute('aria-hidden', 'true');
            check.textContent = '✓';
            item.append(dot(), document.createTextNode(theme.name), check);
            item.addEventListener('click', () => apply(theme.id));
            item.addEventListener('keydown', event => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                event.preventDefault();
                apply(theme.id);
            });
            list.appendChild(item);
        }
    }

    function init() {
        const picker = document.getElementById('uninoplot-theme-picker');
        if (picker) renderPicker(picker);
        const list = document.getElementById('uninoplot-theme-menu-list');
        if (list) renderMenu(list);
        sync();
    }

    window.uninoplotTheme = {
        themes: THEMES,
        get current() {
            return stored();
        },
        set: apply,
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
