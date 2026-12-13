import { giftPackagingRetailCategory } from './gift-packaging.js';

const finishedCategories = [
  ['Móc khóa', 'moc-khoa'],
  ['Thú len', 'thu-len'],
  ['Hoa len', 'hoa-len'],
  ['Phụ kiện', 'phu-kien'],
];
const materialCategories = [
  ['Len sợi', 'len-soi'],
  ['Phụ liệu', 'phu-lieu'],
  ['Dụng cụ', 'dung-cu'],
  ['Gói quà', giftPackagingRetailCategory],
];

export function initProductMenu() {
  const originalLink = document.querySelector(
    ':is(.site-nav, .order-links) > a[href$="products.html"]',
  );
  if (!originalLink) return;

  const current = new URL(window.location.href);
  const catalog = new URL(originalLink.href);
  const onCatalog = current.pathname === catalog.pathname;
  const currentCategory = current.searchParams.get('category') ?? current.hash.slice(1);
  const currentView = current.searchParams.get('view');
  if (current.searchParams.get('catalog') === 'static') catalog.searchParams.set('catalog', 'static');

  const dropdown = document.createElement('div');
  dropdown.className = 'product-menu';
  dropdown.classList.toggle('product-menu-current', onCatalog);

  originalLink.classList.add('product-menu-link');
  originalLink.href = catalog.href;
  if (onCatalog && !currentView && !currentCategory) originalLink.setAttribute('aria-current', 'page');
  else originalLink.removeAttribute('aria-current');

  const panel = document.createElement('ul');
  panel.className = 'product-menu-panel';
  panel.id = 'product-menu-panel';
  panel.setAttribute('aria-label', 'Danh mục sản phẩm');
  panel.hidden = true;

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'product-menu-toggle';
  toggle.setAttribute('aria-label', 'Danh mục sản phẩm');
  toggle.setAttribute('aria-controls', panel.id);
  toggle.setAttribute('aria-expanded', 'false');

  let openBranch = null;
  let pinnedBranch = null;
  let menuPinned = false;

  function makeLink(label, selected, parameters = {}) {
    const url = new URL(catalog);
    for (const [name, value] of Object.entries(parameters)) url.searchParams.set(name, value);
    const anchor = document.createElement('a');
    anchor.href = url.href;
    anchor.textContent = label;
    if (onCatalog && selected) anchor.setAttribute('aria-current', 'page');
    return anchor;
  }

  function setBranch(branch) {
    if (openBranch === branch) return;
    pinnedBranch = null;
    if (openBranch) {
      openBranch.links.hidden = true;
      openBranch.button.setAttribute('aria-expanded', 'false');
    }
    openBranch = branch;
    if (branch) {
      branch.links.hidden = false;
      branch.button.setAttribute('aria-expanded', 'true');
    }
  }

  function addBranch({ id, label, categories, view }) {
    const item = document.createElement('li');
    item.className = 'product-menu-branch';
    const row = document.createElement('div');
    row.className = 'product-menu-branch-row';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'product-menu-branch-toggle';
    const links = document.createElement('ul');
    links.className = 'product-menu-links';
    links.id = `product-menu-${id}-links`;
    links.hidden = true;
    button.setAttribute('aria-controls', links.id);
    button.setAttribute('aria-expanded', 'false');

    const viewMatches = (currentView === 'materials') === (view === 'materials');
    const title = makeLink(label, viewMatches && !currentCategory, view ? { view } : {});
    button.classList.add('product-menu-branch-caret');
    button.setAttribute('aria-label', `Danh mục ${label.toLowerCase()}`);
    row.append(title);
    title.id = `product-menu-${id}-title`;
    links.setAttribute('aria-labelledby', title.id);

    for (const [name, category] of categories) {
      const entry = document.createElement('li');
      const parameters = view ? { view, category } : { category };
      entry.append(makeLink(name, viewMatches && currentCategory === category, parameters));
      links.append(entry);
    }
    row.append(button);
    item.append(row, links);
    panel.append(item);

    const branch = { item, button, links };
    item.addEventListener('pointerenter', event => {
      if (event.pointerType === 'mouse' && !openBranch?.links.querySelector(':focus-visible')) setBranch(branch);
    });
    button.addEventListener('click', event => {
      const close = openBranch === branch && (event.detail === 0 || pinnedBranch === branch);
      setBranch(close ? null : branch);
      if (!close) pinnedBranch = branch;
    });
  }

  addBranch({ id: 'finished', label: 'Thành phẩm móc len', categories: finishedCategories });
  addBranch({ id: 'materials', label: 'Vật tư và dụng cụ', categories: materialCategories, view: 'materials' });

  originalLink.replaceWith(dropdown);
  dropdown.append(originalLink, toggle, panel);

  function layoutMenu() {
    const viewport = document.documentElement.clientWidth;
    const edge = 8;
    const triggerLeft = dropdown.getBoundingClientRect().left;
    const width = panel.offsetWidth;
    const left = Math.max(edge, Math.min(triggerLeft, viewport - width - edge));
    panel.style.insetInlineStart = `${left - triggerLeft}px`;
    if (viewport < 700) panel.dataset.submenuSide = 'inline';
    else if (viewport - left - width >= width + edge) panel.dataset.submenuSide = 'right';
    else if (left >= width + edge) panel.dataset.submenuSide = 'left';
    else panel.dataset.submenuSide = 'inline';
  }

  function setMenuOpen(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) layoutMenu();
    else {
      menuPinned = false;
      setBranch(null);
    }
  }

  dropdown.addEventListener('pointerenter', event => {
    if (event.pointerType === 'mouse') setMenuOpen(true);
  });
  dropdown.addEventListener('pointerleave', event => {
    if (event.pointerType === 'mouse' && !panel.querySelector(':focus-visible')) setMenuOpen(false);
  });
  toggle.addEventListener('click', event => {
    const open = event.detail === 0 ? panel.hidden : !menuPinned;
    setMenuOpen(open);
    menuPinned = open;
  });
  window.addEventListener('resize', () => { if (!panel.hidden) layoutMenu(); });

  document.addEventListener('click', event => {
    if (!panel.hidden && !dropdown.contains(event.target)) setMenuOpen(false);
  });
  dropdown.addEventListener('focusout', event => {
    if (event.relatedTarget && !dropdown.contains(event.relatedTarget)) setMenuOpen(false);
  });
  dropdown.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || panel.hidden) return;
    event.preventDefault();
    if (openBranch?.item.contains(event.target)) {
      const { button } = openBranch;
      setBranch(null);
      button.focus();
    } else {
      setMenuOpen(false);
      toggle.focus();
    }
  });
}
