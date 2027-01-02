/* Local WPD startup artwork and per-browser preferences. */
(() => {
    const key = 'dshplot.startImage.v1';
    const artwork = 'dshplot-start/dino.png';
    const originalLoad = wpd.loadDefaultImage;

    wpd.loadDefaultImage = async function(showPopup = true) {
        try {
            let source = artwork;
            try { source = localStorage.getItem(key) || artwork; } catch {}
            const response = await fetch(source);
            if (!response.ok) throw new Error('Image unavailable');
            const blob = await response.blob();
            const file = new File([blob], 'DSHPlot-LTS-start.' + (blob.type === 'image/jpeg' ? 'jpg' : 'png'), {type: blob.type});
            wpd.imageManager.initializeFileManager([file]);
            await wpd.imageManager.loadFromFile(file);
            wpd.busyNote.close();
            if (showPopup && !wpd.browserInfo.isElectronBrowser()) wpd.popup.show('loadNewImage');
        } catch {
            originalLoad(showPopup);
        }
    };

    // 启动图片设置放在「帮助 → 启动图片设置」弹窗里，不再挂在启动侧栏。
    const popupId = 'dshplot-start-image-settings';
    const settings = document.createElement('div');
    settings.id = popupId;
    settings.className = 'popup';
    settings.style.width = '420px';
    settings.innerHTML =
        '<div class="popupheading">启动图片设置</div>' +
        '<p><label>内置启动图 <select><option value="">选择图案</option><option value="dino">恐龙</option><option value="away">点云</option><option value="h_lines">水平线</option><option value="v_lines">垂直线</option><option value="x_shape">交叉线</option><option value="star">星星</option><option value="circle">圆环</option><option value="bullseye">靶心</option><option value="dots">点阵</option><option value="high_lines">高位线</option><option value="wide_lines">宽间距线</option><option value="slant_up">上斜线</option><option value="slant_down">下斜线</option><option value="meadow">高山草甸</option></select></label></p>' +
        '<p><label>选择本地图片 <input type="file" accept="image/png,image/jpeg,image/webp"></label></p>' +
        '<button type="button">恢复默认启动图</button>' +
        '<p role="status" aria-live="polite"></p>' +
        '<p align="center"><input type="button" value="关闭"></p>';
    document.body.appendChild(settings);

    const status = settings.querySelector('[role=status]');
    const picker = settings.querySelector('input[type=file]');
    const builtin = settings.querySelector('select');

    wpd.startImageSettings = {
        show() {
            status.textContent = '';
            try {
                const saved = localStorage.getItem(key) || '';
                const name = saved.startsWith('dshplot-start/') && saved.endsWith('.png')
                    ? saved.slice('dshplot-start/'.length, -'.png'.length)
                    : '';
                builtin.value = name;
                if (builtin.value !== name) builtin.value = '';
            } catch {
                builtin.value = '';
            }
            wpd.popup.show(popupId);
        }
    };
    settings.querySelector('input[type=button]').onclick = () => wpd.popup.close(popupId);
    builtin.onchange = event => {
        if (!event.target.value) return;
        try {
            localStorage.setItem(key, 'dshplot-start/' + event.target.value + '.png');
            status.textContent = '已保存，下次打开空白工作区时显示。';
        } catch {
            status.textContent = '浏览器存储不可用。';
        }
    };
    picker.addEventListener('change', async () => {
        const file = picker.files[0];
        if (!file) return;
        try {
            const bitmap = await createImageBitmap(file);
            const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(bitmap.width * scale));
            canvas.height = Math.max(1, Math.round(bitmap.height * scale));
            const context = canvas.getContext('2d');
            context.fillStyle = '#fff';
            context.fillRect(0, 0, canvas.width, canvas.height);
            context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            localStorage.setItem(key, canvas.toDataURL('image/jpeg', 0.85));
            status.textContent = '已保存，下次打开空白工作区时显示。';
        } catch {
            status.textContent = '保存失败，请检查图片格式和浏览器存储空间。';
        }
        picker.value = '';
    });
    settings.querySelector('button[type=button]').onclick = () => {
        try {
            localStorage.removeItem(key);
            builtin.value = '';
            status.textContent = '已恢复默认，下次打开空白工作区时显示。';
        } catch {
            status.textContent = '浏览器存储不可用。';
        }
    };
})();
