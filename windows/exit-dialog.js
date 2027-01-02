// Runs inside the WPD page so the confirmation inherits its theme and focus order.
(() => {
    const box = document.createElement('dialog');
    box.id = 'dsh-exit';
    box.setAttribute('aria-labelledby', 'exit-title');
    box.setAttribute('aria-describedby', 'exit-detail');
    box.innerHTML = `
        <style>
        #dsh-exit {
            width: min(368px, 88vw); padding: 0; margin: auto; overflow: hidden;
            background: var(--wpd-surface-color); color: var(--wpd-text-color, #20374a);
            border: 1px solid var(--wpd-border-color); border-radius: 12px;
            box-shadow: 0 14px 46px #142f492e; font: 14px/1.6 var(--wpd-font-family);
        }
        #dsh-exit::backdrop { background: rgb(19 40 59 / 28%); }
        #dsh-exit header { display: flex; gap: 12px; align-items: center; padding: 22px 22px 0; }
        #dsh-exit i { display: grid; place-items: center; width: 36px; height: 36px;
            background: var(--wpd-accent-soft); color: var(--wpd-accent-dark);
            border-radius: 10px; font-size: 19px; }
        #exit-title { font-size: 17px; font-weight: 600; }
        #exit-detail { margin: 10px 22px 20px; color: var(--wpd-text-secondary, #50677b); }
        #dsh-exit form { display: flex; justify-content: flex-end; gap: 10px; margin: 0;
            padding: 14px 20px; border-top: 1px solid var(--wpd-border-color);
            background: var(--wpd-panel-background); }
        #dsh-exit button { display: inline-flex; align-items: center; justify-content: center; height: 42px;
            font: inherit; line-height: 1.2; border-radius: 6px; cursor: pointer; min-width: 128px; padding: 0 24px;
            color: var(--wpd-text-color, #374e61); background: var(--wpd-surface-color, white); border: 1px solid var(--wpd-border-color); }
        #dsh-exit button:hover { color: #a3362d; background: #fff4f2; border-color: #efc9c3; }
        #dsh-exit button[value=stay] { color: white; background: var(--wpd-accent); border-color: transparent; }
        #dsh-exit button[value=stay]:hover { background: var(--wpd-accent-dark); }
        #dsh-exit button:focus-visible { outline: 2px solid var(--wpd-accent); outline-offset: 2px; }
        </style>
        <header><i class="bi bi-box-arrow-right" aria-hidden="true"></i><span id="exit-title">Call it a day?</span></header>
        <p id="exit-detail">One last check—did you save your work? Quitting will discard any unsaved changes.</p>
        <form method="dialog">
            <button value="exit">Quit</button>
            <button value="stay" autofocus>Keep plotting!</button>
        </form>`;
    document.body.append(box);
    box.onkeydown = event => event.stopPropagation();
    return new Promise(resolve => {
        box.onclose = () => {
            box.remove();
            resolve(box.returnValue === 'exit');
        };
        box.showModal();
    });
})()
