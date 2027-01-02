/*
    WebPlotDigitizer - web based chart data extraction software (and more)

    Copyright (C) 2026 Ankit Rohatgi

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU Affero General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU Affero General Public License for more details.

    You should have received a copy of the GNU Affero General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>
*/

var wpd = wpd || {};

// Projects in the "projects" folder next to the app, e.g. index.html?project=name.tar.gz
// opens projects/name.tar.gz.
//
// Any web server can serve that folder read-only; projects/index.json lists
// the projects (`npm run build` writes it). WPD's own server (server.js) also
// answers api/config, and when it is started with project writes turned on
// the app can save projects back into the folder (PUT api/projects/<name>).
// URLs are relative, so this also works when WPD is served from a sub-path
// such as /wpd/.
wpd.serverProjects = (function() {

    // Same rules as server.js: Unicode names are allowed and nested folders
    // are separated by "/", e.g. 00_Inbox/VADBP69S/图5.tar.gz.
    const PROJECT_EXT = /\.(tar\.gz|tgz|tar|json)$/i;
    const PROJECT_SEGMENT = /^[\p{L}\p{N}_][\p{L}\p{N} _.+()\-]{0,150}$/u;
    const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

    let configPromise = null;
    let currentProject = null; // file name of the project loaded from (or saved to) the server
    let localProjectName = null; // project loaded from disk, not (yet) saved to the server
    const expandedFolders = new Set();
    const baseTitle = typeof document !== 'undefined' ? document.title : 'UninoPlot';

    function normalizeProjectName(name) {
        if (typeof name !== 'string') {
            return null;
        }
        const value = name.trim().replace(/\\/g, '/');
        if (!value || value.startsWith('/') || value.includes('\0') || value.length > 512) {
            return null;
        }
        const parts = value.split('/');
        if (parts.some((part) => !part || part === '.' || part === '..' || part.startsWith('.') ||
                part.endsWith('.') || part.endsWith(' '))) {
            return null;
        }
        if (!PROJECT_EXT.test(parts[parts.length - 1])) {
            return null;
        }
        for (const part of parts) {
            if (!PROJECT_SEGMENT.test(part)) {
                return null;
            }
            const base = part.replace(PROJECT_EXT, '');
            if (!base || WINDOWS_RESERVED.test(base)) {
                return null;
            }
        }
        return parts.join('/');
    }

    function isValidName(name) {
        return normalizeProjectName(name) !== null;
    }

    function projectURL(name) {
        const normalized = normalizeProjectName(name) || name;
        return 'projects/' + normalized.split('/').map(encodeURIComponent).join('/');
    }

    function isAvailable() {
        // the desktop app loads WPD from file://, with no server to ask
        return window.location.protocol === 'http:' || window.location.protocol === 'https:';
    }

    // {projectWrites: bool}; a server without api/config (any static host) is read-only
    function getConfig() {
        if (configPromise == null) {
            if (!isAvailable()) {
                configPromise = Promise.resolve({
                    projectWrites: false
                });
            } else {
                configPromise = fetch('api/config', {
                        cache: 'no-store'
                    })
                    .then((res) => res.ok ? res.json() : {})
                    .catch(() => ({}))
                    .then((config) => ({
                        projectWrites: config != null && config.projectWrites === true
                    }));
            }
        }
        return configPromise;
    }

    async function canSave() {
        return (await getConfig()).projectWrites;
    }

    // [{name, size}] from projects/index.json; [] if there is none
    async function list() {
        if (!isAvailable()) {
            return [];
        }
        try {
            const res = await fetch('projects/index.json', {
                cache: 'no-cache'
            });
            if (!res.ok) {
                return [];
            }
            const index = await res.json();
            const projects = Array.isArray(index.projects) ? index.projects : [];
            return projects.filter((p) => p != null && isValidName(p.name));
        } catch (err) {
            return [];
        }
    }

    function _baseName(name) {
        return name.replace(/\.(tar\.gz|tgz|tar|json)$/i, '');
    }

    function _isChineseUi() {
        const lang = (document.documentElement.lang || navigator.language || '').toLowerCase();
        return lang.startsWith('zh');
    }

    function _ensureProjectBanner() {
        if (typeof document === 'undefined') {
            return null;
        }
        let banner = document.getElementById('currentProjectBanner');
        if (banner != null) {
            return banner;
        }
        const anchor = document.getElementById('topContainer');
        if (anchor == null || anchor.parentNode == null) {
            return null;
        }
        banner = document.createElement('div');
        banner.id = 'currentProjectBanner';
        banner.className = 'current-project-banner';
        const caption = document.createElement('span');
        caption.className = 'current-project-caption';
        caption.textContent = _isChineseUi() ? '当前项目' : 'Current project';
        const name = document.createElement('strong');
        name.id = 'currentProjectName';
        const path = document.createElement('span');
        path.id = 'currentProjectPath';
        path.className = 'current-project-path';
        const sep = document.createElement('span');
        sep.className = 'current-project-sep';
        sep.textContent = '·';
        banner.appendChild(caption);
        banner.appendChild(name);
        banner.appendChild(sep);
        banner.appendChild(path);
        anchor.parentNode.insertBefore(banner, anchor.nextSibling);
        return banner;
    }

    function _updateProjectBanner() {
        const banner = _ensureProjectBanner();
        if (banner == null) {
            return;
        }
        const nameEl = document.getElementById('currentProjectName');
        const pathEl = document.getElementById('currentProjectPath');
        const caption = banner.querySelector('.current-project-caption');
        if (caption) {
            caption.textContent = _isChineseUi() ? '当前项目' : 'Current project';
        }
        if (currentProject) {
            const base = _baseName(currentProject);
            const name = base.split('/').pop();
            nameEl.textContent = name;
            pathEl.textContent = 'projects/' + currentProject;
            pathEl.title = 'projects/' + currentProject;
            banner.classList.add('has-project');
            banner.classList.remove('is-local');
            document.title = baseTitle + ' — ' + name;
        } else if (localProjectName) {
            const name = _baseName(localProjectName).split('/').pop();
            nameEl.textContent = name;
            pathEl.textContent = _isChineseUi() ? '本地文件（尚未保存到服务器）' : 'Local file (not saved to server yet)';
            pathEl.title = localProjectName;
            banner.classList.add('has-project', 'is-local');
            document.title = baseTitle + ' — ' + name;
        } else {
            nameEl.textContent = _isChineseUi() ? '未打开项目' : 'No project open';
            pathEl.textContent = _isChineseUi() ? 'projects/ 下选择或保存工程' : 'choose or save a project under projects/';
            pathEl.title = '';
            banner.classList.remove('has-project', 'is-local');
            document.title = baseTitle;
        }
    }

    function _setCurrentProject(name) {
        currentProject = name;
        localProjectName = null;
        document.getElementById('project-name-input').value = _baseName(name);
        _updateProjectBanner();
        // so that reloading the page opens the same project
        const url = new URL(window.location.href);
        url.searchParams.set('project', name);
        window.history.replaceState(window.history.state, '', url.toString());
    }

    function setLocalProject(name) {
        currentProject = null;
        localProjectName = name || null;
        if (localProjectName) {
            const input = document.getElementById('project-name-input');
            if (input) {
                input.value = _baseName(localProjectName);
            }
        }
        _updateProjectBanner();
    }

    function getCurrentProject() {
        return currentProject;
    }

    function _showLoadError(name, detail) {
        wpd.messagePopup.show(wpd.gettext('invalid-project'),
            wpd.gettext('server-project-load-failed') + '<br/><br/>' +
            wpd.utils.escapeHTML(name) + (detail ? ' (' + wpd.utils.escapeHTML(detail) + ')' : ''));
    }

    // Load projects/<name>. Resolves to true if the project was loaded.
    // `quiet` skips the "loaded" message (used when WPD opens with ?project=).
    async function load(name, quiet) {
        const normalized = normalizeProjectName(name);
        if (normalized == null) {
            _showLoadError(name);
            return false;
        }
        name = normalized;
        wpd.busyNote.show();
        let blob;
        try {
            const res = await fetch(projectURL(name), {
                cache: 'no-cache'
            });
            if (!res.ok) {
                throw new Error(res.status === 404 ? wpd.gettext('server-project-not-found') :
                    'HTTP ' + res.status);
            }
            blob = await res.blob();
        } catch (err) {
            _showLoadError(name, err.message);
            return false;
        } finally {
            wpd.busyNote.close();
        }

        const file = new File([blob], name);
        let loaded;
        if (name.toLowerCase().endsWith('.json')) {
            // a JSON-only project has no images: it goes on the image already open
            try {
                await wpd.saveResume.readJSONFileOnly(file, quiet, true);
                loaded = true;
            } catch (err) {
                console.log(err);
                _showLoadError(name, err.message);
                loaded = false;
            }
        } else {
            loaded = await wpd.saveResume.readProjectFile(file, quiet, true);
        }
        if (loaded) {
            _setCurrentProject(name);
        }
        return loaded;
    }

    // Save the current project to projects/<project name>.tar.gz.
    async function save(overwrite) {
        const projectName = wpd.saveResume.getProjectName();
        wpd.busyNote.show();
        let res, fileName, requestedName, saveError = '';
        try {
            const project = await wpd.saveResume.buildProjectFile(projectName);
            fileName = project.fileName;
            requestedName = normalizeProjectName(fileName);
            if (requestedName == null) {
                throw new Error('invalid project name: ' + fileName);
            }
            const headers = {
                'Content-Type': 'application/octet-stream',
                'X-WPD-Request': '1'
            };
            // saving over the project that is open needs no confirmation
            if (overwrite || requestedName === currentProject) {
                headers['X-WPD-Overwrite'] = '1';
            }
            res = await fetch('api/projects/' + requestedName.split('/').map(encodeURIComponent).join('/'), {
                method: 'PUT',
                headers: headers,
                body: project.bytes
            });
        } catch (err) {
            res = null;
            saveError = err && err.message ? err.message : String(err);
        } finally {
            wpd.busyNote.close();
        }

        if (res != null && res.status === 409) {
            wpd.okCancelPopup.show(wpd.gettext('server-project-exists'),
                wpd.utils.escapeHTML(fileName) + '<br/><br/>' + wpd.gettext('server-project-overwrite'),
                () => save(true), () => {}, wpd.gettext('server-project-overwrite-button'));
            return false;
        }
        if (res == null || !res.ok) {
            let detail = saveError;
            if (res != null) {
                try {
                    detail = (await res.json()).error || '';
                } catch (err) {
                    detail = 'HTTP ' + res.status;
                }
            }
            // Keep the save dialog open so the name/path can be corrected.
            wpd.messagePopup.show(wpd.gettext('server-project-save-failed'),
                wpd.gettext('server-project-save-failed-msg') +
                (detail ? '<br/><br/>(' + wpd.utils.escapeHTML(detail) + ')' : ''));
            return false;
        }
        let savedName = requestedName;
        try {
            const payload = await res.json();
            if (payload && typeof payload.name === 'string') {
                savedName = normalizeProjectName(payload.name) || requestedName;
            }
        } catch (err) {
            // the response body is optional for this UI update
        }
        wpd.popup.close('export-json-window');
        _setCurrentProject(savedName);
        wpd.messagePopup.show(wpd.gettext('server-project-saved'),
            wpd.gettext('server-project-saved-msg') + '<br/><br/>projects/' + wpd.utils.escapeHTML(savedName));
        return true;
    }

    // "Save" popup: offer "Save to Server" only when the server allows it
    async function updateSaveOptions() {
        const writable = await canSave();
        document.getElementById('save-to-server-button').style.display = writable ? '' : 'none';
        document.getElementById('save-to-server-note').style.display = writable ? '' : 'none';
    }

    function _formatSize(bytes) {
        if (!(bytes >= 0)) {
            return '';
        }
        if (bytes < 1024 * 1024) {
            return Math.max(1, Math.round(bytes / 1024)) + ' KB';
        }
        return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
    }

    function _projectSize(project) {
        return _formatSize(project.size);
    }

    function _appendProject(container, project, label) {
        const $item = document.createElement('li');
        $item.className = 'server-project-file';
        const $link = document.createElement('a');
        $link.href = '?project=' + encodeURIComponent(project.name);
        $link.textContent = label || project.name;
        $link.title = project.name;
        $link.onclick = (ev) => {
            ev.preventDefault();
            wpd.popup.close('server-projects-window');
            load(project.name);
        };
        $item.appendChild($link);
        const size = _projectSize(project);
        if (size) {
            const $size = document.createElement('span');
            $size.className = 'server-project-size';
            $size.textContent = size;
            $item.appendChild($size);
        }
        container.appendChild($item);
    }

    function _countProjects(node) {
        let count = node.projects.length;
        for (const child of node.folders.values()) {
            count += _countProjects(child);
        }
        return count;
    }

    // Render a folder tree of <details>/<summary> groups so a large projects
    // folder does not dump every path at once. Folders start collapsed; open
    // state is remembered while the page stays open.
    function _renderTree(container, node, prefix) {
        const folderNames = [...node.folders.keys()].sort((a, b) => a.localeCompare(b));
        for (const folder of folderNames) {
            const child = node.folders.get(folder);
            const path = prefix ? prefix + '/' + folder : folder;
            const $item = document.createElement('li');
            $item.className = 'server-project-group';
            const $details = document.createElement('details');
            $details.className = 'server-project-folder';
            $details.dataset.path = path;
            if (expandedFolders.has(path)) {
                $details.open = true;
            }
            $details.addEventListener('toggle', () => {
                if ($details.open) {
                    expandedFolders.add(path);
                } else {
                    expandedFolders.delete(path);
                }
            });
            const $summary = document.createElement('summary');
            $summary.appendChild(document.createTextNode(folder));
            const $count = document.createElement('span');
            $count.className = 'server-project-count';
            $count.textContent = '(' + _countProjects(child) + ')';
            $summary.appendChild($count);
            $summary.title = path;
            $details.appendChild($summary);
            const $children = document.createElement('ul');
            _renderTree($children, child, path);
            $details.appendChild($children);
            $item.appendChild($details);
            container.appendChild($item);
        }
        const projects = node.projects.slice().sort((a, b) => a.name.localeCompare(b.name));
        for (const project of projects) {
            _appendProject(container, project, prefix ? project.name.split('/').pop() : project.name);
        }
    }

    // "Load Project From Server" popup
    async function showList() {
        const $list = document.getElementById('server-projects-list');
        const $empty = document.getElementById('server-projects-empty');
        $list.innerHTML = '';
        $empty.style.display = 'none';
        wpd.popup.show('server-projects-window');

        const projects = await list();
        if (projects.length === 0) {
            $empty.style.display = '';
            return;
        }
        const tree = {
            folders: new Map(),
            projects: []
        };
        for (const project of projects) {
            const parts = project.name.split('/');
            let node = tree;
            for (let i = 0; i < parts.length - 1; i++) {
                if (!node.folders.has(parts[i])) {
                    node.folders.set(parts[i], {
                        folders: new Map(),
                        projects: []
                    });
                }
                node = node.folders.get(parts[i]);
            }
            node.projects.push(project);
        }
        _renderTree($list, tree, '');
    }

    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            // capture phase, before main.js's capture listener runs initialLayout
            document.addEventListener('DOMContentLoaded', _updateProjectBanner, true);
        } else {
            _updateProjectBanner();
        }
    }

    return {
        isValidName: isValidName,
        normalizeProjectName: normalizeProjectName,
        isAvailable: isAvailable,
        getConfig: getConfig,
        canSave: canSave,
        list: list,
        load: load,
        save: save,
        getCurrentProject: getCurrentProject,
        setLocalProject: setLocalProject,
        updateSaveOptions: updateSaveOptions,
        showList: showList
    };
})();
