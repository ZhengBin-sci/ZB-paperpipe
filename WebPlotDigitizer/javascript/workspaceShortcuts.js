// Workspace commands also work after a toolbar click moves focus off the canvas.
window.addEventListener('keydown', function(event) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.isComposing || event.keyCode === 229) return;
    const target = event.target;
    if (target.isContentEditable || target.closest?.('textarea,select,input:not([type=button]):not([type=submit]),[role=textbox]')) return;

    let id;
    if (event.altKey && event.code === 'KeyX') id = 'extended-crosshair-btn';
    if (!event.altKey && event.code === 'KeyA') id = 'manual-select-button';
    if (!event.altKey && event.code === 'KeyS') id = 'manual-adjust-button';
    if (!event.altKey && event.code === 'KeyD') id = 'delete-point-button';
    if (event.altKey && event.code === 'KeyE') id = 'edit-data-labels';
    if (!id) return;
    const button = document.getElementById(id);
    if (!button || button.disabled || !button.getClientRects().length ||
        getComputedStyle(button).visibility !== 'visible') return;
    if ([...document.querySelectorAll('.popup,dialog[open],[role=dialog]')].some(
        popup => popup.getClientRects().length && getComputedStyle(popup).visibility === 'visible')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) button.click();
}, true);
