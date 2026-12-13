export function updateAccountShortcut(account) {
    let link = document.querySelector('[data-account-shortcut]');
    if (!link) {
        link = document.querySelector(':is(.site-nav, .order-links) a[href$="account-m4.html"]');
        const cart = document.querySelector('.site-header .header-top > .header-cart');
        if (!link && !cart) return false;
        link ??= document.createElement('a');
        link.dataset.accountShortcut = '';
        link.classList.add('account-shortcut');
        if (cart) {
            const actions = document.createElement('div');
            actions.className = 'header-actions';
            cart.before(actions);
            actions.append(link, cart);
        }
        const icon = document.createElement('span');
        icon.className = 'account-shortcut-icon';
        icon.setAttribute('aria-hidden', 'true');
        const label = document.createElement('span');
        label.textContent = 'Tài khoản';
        link.replaceChildren(icon, label);
    }
    const target = new URL('../account-m4.html', import.meta.url);
    if (account?.role === 'customer') target.hash = 'lich-su-don';
    link.href = target.href;

    let adminLink = link.parentElement.querySelector('[data-admin-shortcut]');
    if (account?.role !== 'admin') {
        adminLink?.remove();
    } else if (!adminLink) {
        adminLink = document.createElement('a');
        adminLink.dataset.adminShortcut = '';
        adminLink.className = 'header-admin-shortcut';
        adminLink.href = new URL('../admin-m4.html', import.meta.url).href;
        adminLink.textContent = 'Về quản lý';
        link.before(adminLink);
    }
    return true;
}
