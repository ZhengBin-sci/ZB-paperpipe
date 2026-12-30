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
            const file = new File([blob], 'DSHPlot-start.' + (blob.type === 'image/jpeg' ? 'jpg' : 'png'), {type: blob.type});
            wpd.imageManager.initializeFileManager([file]);
            await wpd.imageManager.loadFromFile(file);
            wpd.busyNote.close();
            if (showPopup && !wpd.browserInfo.isElectronBrowser()) wpd.popup.show('loadNewImage');
        } catch {
            originalLoad(showPopup);
        }
    };

    const panel = document.querySelector('#start-sidebar center');
    if (!panel) return;
    const settings = document.createElement('details');
    settings.innerHTML = '<summary style="cursor:pointer">启动图设置</summary><p><label>内置启动图 <select><option value="">选择图案</option><option value="dino">恐龙</option><option value="away">点云</option><option value="h_lines">水平线</option><option value="v_lines">垂直线</option><option value="x_shape">交叉线</option><option value="star">星星</option><option value="circle">圆环</option><option value="bullseye">靶心</option><option value="dots">点阵</option><option value="high_lines">高位线</option><option value="wide_lines">宽间距线</option><option value="slant_up">上斜线</option><option value="slant_down">下斜线</option><option value="meadow">高山草甸</option></select></label></p><p><label>选择本地图片 <input type="file" accept="image/png,image/jpeg,image/webp"></label></p><button type="button">恢复默认启动图</button><p role="status" aria-live="polite"></p>';
    panel.append(settings);
    const status = settings.querySelector('[role=status]');
    const picker = settings.querySelector('input');
    settings.querySelector('select').onchange = event => {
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
    settings.querySelector('button').onclick = () => {
        try {
            localStorage.removeItem(key);
            status.textContent = '已恢复默认，下次打开空白工作区时显示。';
        } catch {
            status.textContent = '浏览器存储不可用。';
        }
    };
})();
