import { updateCartBadge } from './cart.js';
import { initProductMenu } from './product-menu.js';
import { updateAccountShortcut } from './account-shortcut.js';
import { api } from './m4-ui.js';
import { usesSampleCatalog } from './purchase-catalog.js';

// Mỗi trang dùng cùng giỏ và cùng số món, không tạo thêm trạng thái riêng.
updateCartBadge();
initProductMenu();
const sampleMode = usesSampleCatalog();
if (sampleMode) {
  for (const page of ['account-m4', 'custom-m4']) {
    const target = new URL('../pages/' + page + '.html', import.meta.url);
    for (const link of document.querySelectorAll(`:is(.site-nav, .order-links) a[href$="${page}.html"]`)) {
      link.href = target.href;
    }
  }
}
if (!sampleMode && updateAccountShortcut() && !document.querySelector('[data-account]')) {
  api('/account').then(updateAccountShortcut).catch(() => {});
}

const shopZaloUrl = 'https://zalo.me/0824924747';
if (document.querySelector('.site-header') && !document.querySelector('[data-cart-lines]')) {
  const contact = document.createElement('a');
  contact.className = 'shop-contact-shortcut';
  contact.href = shopZaloUrl;
  contact.target = '_blank';
  contact.rel = 'noopener noreferrer';
  contact.setAttribute('aria-label', 'Nhắn Zalo đặt làm');
  contact.title = 'Nhắn Zalo đặt làm';

  const icon = document.createElement('span');
  icon.className = 'shop-contact-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = 'Zalo';
  contact.append(icon);
  document.body.append(contact);
}
for (const link of document.querySelectorAll('[data-shop-zalo]')) link.href = shopZaloUrl;

// products-page.js xử lý tìm trực tiếp tại danh sách. Các trang khác chuyển
// từ khóa sang danh sách bằng tham số q, không giữ nút tìm minh họa bị khóa.
if (!document.querySelector('[data-products-list]')) {
  const input = document.getElementById('site-search');
  const button = document.querySelector('.search-control button');
  if (input && button) {
    button.disabled = false;
    const note = document.getElementById('search-note');
    if (note) note.textContent = 'Tìm theo tên hoặc mã sản phẩm.';
    const search = () => {
      const target = new URL('../products.html', import.meta.url);
      const query = input.value.trim();
      if (query) target.searchParams.set('q', query);
      window.location.assign(target.href);
    };
    button.addEventListener('click', search);
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        search();
      }
    });
  }
}
