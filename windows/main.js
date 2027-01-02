const { app, BrowserWindow, Menu, dialog, shell, session } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { createServer } = require('./web/server');

const smoke = process.argv.includes('--smoke-test');

if (smoke) app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'DSHPlot-test-')));
const config = path.join(app.getPath('userData'), 'projects.txt');
let win, server;
const exitScript = fs.readFileSync(path.join(__dirname, 'exit-dialog.js'), 'utf8');
let testPrompts = 0;
app.on('browser-window-created', (_, window) => {
    const contents = window.webContents;
    let pending = false, confirmed = false;
    window.on('close', event => {
        if (confirmed || contents.isDestroyed() || contents.isCrashed() ||
            !/\/index(?:\.[\w-]+)?\.html$/.test(new URL(contents.getURL() || 'about:blank').pathname)) return;
        event.preventDefault();
        if (pending) return;
        pending = true;
        const answer = contents.executeJavaScript(exitScript);
        if (smoke) {
            testPrompts++;
            testExitDialog(contents, testPrompts).catch(fail);
        }
        answer.catch(error => {
            if (smoke) return fail(error);
            return !window.isDestroyed() && confirmLeave(window);
        }).then(leave => {
            pending = false;
            if (window.isDestroyed()) return;
            if (leave) {
                confirmed = true;
                window.close();
            } else if (smoke) setImmediate(() => app.quit());
        });
    });
    contents.on('will-prevent-unload', event => {
        if (confirmed || (!pending && confirmLeave(window))) event.preventDefault();
    });
});

// Keep a native fallback for page navigation and renderer failures.
function confirmLeave(window) {
    return dialog.showMessageBoxSync(window, {
        title: 'DSHPlot LTS', message: '离开当前取数页？', detail: '未保存的修改会丢失。',
        buttons: ['离开', '取消'], defaultId: 1, cancelId: 1
    }) === 0;
}
async function testExitDialog(contents, step) {
    const rect = await contents.executeJavaScript(`(async () => {
        const box = document.querySelector('#dsh-exit');
        if (!box.open || document.activeElement.value !== 'stay') throw Error('Unsafe initial focus');
        await document.fonts.ready;
        const {x,y,width,height} = box.getBoundingClientRect();
        return {x:Math.round(x)-32,y:Math.round(y)-32,width:Math.round(width)+64,height:Math.round(height)+64};
    })()`);
    if (step === 1) {
        await contents.capturePage(rect, {stayHidden:true});
        await new Promise(resolve => setTimeout(resolve, 600));
        const image = await contents.capturePage(rect, {stayHidden:true});
        fs.writeFileSync(path.join(path.dirname(process.execPath), '..', 'exit-preview.png'), image.toPNG());
        contents.sendInputEvent({type:'keyDown',keyCode:'Escape'});
        contents.sendInputEvent({type:'keyUp',keyCode:'Escape'});
    } else {
        const choice = step === 2 ? 'stay' : 'exit';
        await contents.executeJavaScript(`document.querySelector('#dsh-exit button[value="${choice}"]').click()`);
    }
}

function fail(error) {
    if (smoke) fs.writeFileSync(path.join(path.dirname(process.execPath), 'test.log'), String(error.stack || error));
    else dialog.showErrorBox('DSHPlot LTS 启动失败', error.message);
    app.exit(1);
}

async function start() {
    const projectsDir = fs.existsSync(config) ? fs.readFileSync(config, 'utf8') :
        path.join(smoke ? app.getPath('userData') : app.getPath('documents'), 'DSHPlot', 'projects');
    fs.mkdirSync(projectsDir, { recursive: true });
    const host = '127.0.0.1';
    const token = randomUUID();
    server = createServer({ host, projectsDir, allowProjectWrites: true });
    // Only the desktop session can access the local project library.
    const [handle] = server.listeners('request');
    server.off('request', handle);
    server.on('request', (req, res) => {
        if (req.headers['x-dshplot'] !== token) return res.writeHead(403).end();
        return handle(req, res);
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(smoke ? 0 : 18082, host, resolve);
    });
    const origin = 'http://' + host + ':' + server.address().port;
    session.defaultSession.webRequest.onBeforeSendHeaders((details, done) => {
        if (new URL(details.url).origin === origin) details.requestHeaders['X-DSHPlot'] = token;
        done({ requestHeaders: details.requestHeaders });
    });
    win = new BrowserWindow({ width: 1360, height: 900, show: !smoke, title: 'DSHPlot LTS',
        webPreferences: { backgroundThrottling: !smoke, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const page = win.webContents;
    page.on('will-navigate', (event, url) => {
        if (new URL(url).origin !== origin) event.preventDefault();
    });
    page.setWindowOpenHandler(({url}) => new URL(url).origin === origin ?
        {action: 'allow'} : {action: 'deny'});
    Menu.setApplicationMenu(Menu.buildFromTemplate([
        { label: '工程', submenu: [
            { label: '打开工程目录', click: () => shell.openPath(projectsDir) },
            { label: '选择工程目录…', click: async () => {
                const result = await dialog.showOpenDialog(win, {defaultPath: projectsDir, properties: ['openDirectory']});
                if (result.canceled) return;
                fs.writeFileSync(config, result.filePaths[0]);
                dialog.showMessageBox(win, {message: '下次启动时使用新目录。请先保存当前工程。'});
            }},
            {role: 'quit', label: '退出'}
        ]},
        { label: '编辑', submenu: ['undo','redo','cut','copy','paste','selectAll'].map(role => ({role})) },
        { label: '查看', submenu: ['zoomIn','zoomOut','resetZoom','togglefullscreen'].map(role => ({role})) },
        { label: '使用手册', click: () => page.executeJavaScript("window.open('/docs/')") }
    ]));
    await win.loadURL(origin + '/dshplot-start/');
    if (smoke) {
        const link = await page.executeJavaScript("document.querySelector('a').href");
        await win.loadURL(link);
        await page.executeJavaScript(`(async () => {
            if (!window.wpd || !window.tarball || !window.pdfjsLib) throw Error('Missing scripts');
            const data = JSON.stringify({version:[4,2],axesColl:[],datasetColl:[],measurementColl:[]});
            const url = '/api/projects/test/demo.json';
            const saved = await fetch(url,{method:'PUT',headers:{'X-WPD-Request':'1'},body:data});
            if (!saved.ok) throw Error(await saved.text());
            if (await (await fetch('/projects/test/demo.json')).text() !== data) throw Error('Read failed');
            if (!(await (await fetch('/projects/index.json')).text()).includes('demo.json')) throw Error('List failed');
        })()`);
        win.once('closed', () => {
            if (testPrompts !== 3) fail(new Error('Expected cancel and confirm before closing'));
        });
        win.close();
    }
}

if (!app.requestSingleInstanceLock()) app.exit(smoke ? 1 : 0);
else {
    app.on('second-instance', () => { if (win && !win.isDestroyed()) { win.restore(); win.focus(); } });
    app.on('window-all-closed', () => app.quit());
    app.on('before-quit', () => server?.close());
    app.whenReady().then(start).catch(fail);
}
