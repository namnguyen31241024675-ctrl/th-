import { fetchProductCards } from './product-api.js';
import { usesSampleCatalog } from './purchase-catalog.js';
import { renderMaterials, renderProducts } from './product-list.js';
import { initProductFilters } from './product-filters.js';
import { addSingleItems, updateCartBadge } from './cart.js';
import { groupRetailYarn, isYarn } from './yarn.js';
import { giftPackagingRetailCategory, isGiftPackaging } from './gift-packaging.js';
import { renderRecentlyViewed } from './product-shelf.js';

const materialCategories = new Map([
  ['len-soi', 'Len sợi'],
  ['phu-lieu', 'Phụ liệu'],
  ['dung-cu', 'Dụng cụ'],
  [giftPackagingRetailCategory, 'Gói quà'],
]);

export function initProductsPage() {
  const list = document.querySelector('[data-products-list]');
  if (!list || list.dataset.productsPageReady === 'true') return;

  // Chỉ khởi tạo một lần; render lại danh sách không gắn thêm sự kiện.
  list.dataset.productsPageReady = 'true';
  const parameters = new URLSearchParams(location.search);
  const sampleMode = usesSampleCatalog();
  updateCartBadge();

  const search = document.querySelector('[data-product-search]');
  const category = document.querySelector('[data-category-filter]');
  const sort = document.querySelector('[data-sort-select]');
  const siteSearch = document.getElementById('site-search');
  const searchButton = document.querySelector('[data-site-search-button]');
  const feedback = document.querySelector('[data-cart-feedback]');
  const status = document.querySelector('[data-products-status]');
  const retry = document.querySelector('[data-retry-products]');
  const views = document.querySelector('[data-catalog-views]');
  const groups = document.querySelector('[data-product-groups]');
  if (parameters.get('catalog') === 'static') {
    for (const link of views.querySelectorAll('a')) {
      const target = new URL(link.href);
      target.searchParams.set('catalog', 'static');
      link.href = target.href;
    }
  }
  let sourceProducts = [];
  let showMaterials = false;
  const initialQuery = parameters.get('q');
  if (initialQuery !== null) search.value = initialQuery;
  if (siteSearch) siteSearch.value = search.value;

  const applySiteSearch = () => {
    search.value = siteSearch.value;
    search.dispatchEvent(new Event('input', { bubbles: true }));
  };
  if (siteSearch && searchButton) {
    searchButton.addEventListener('click', applySiteSearch);
    siteSearch.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        applySiteSearch();
      }
    });
    search.addEventListener('input', () => { siteSearch.value = search.value; });
  }

  function addCategoryButtons(categories) {
    groups.replaceChildren();
    const buttons = showMaterials
      ? categories
      : [['', { label: 'Tất cả', count: sourceProducts.length }], ...categories];
    for (const [id, { label, count }] of buttons) {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.productGroup = id;
      button.textContent = `${label} (${count})`;
      button.addEventListener('click', () => {
        category.value = id;
        category.dispatchEvent(new Event('change'));
      });
      groups.append(button);
    }
    groups.setAttribute('aria-label', showMaterials ? 'Nhóm vật tư và dụng cụ' : 'Nhóm thành phẩm');
    groups.hidden = false;
    document.querySelector('[data-product-category-field]').hidden = true;
  }

  function addSelection(items, name) {
    const result = addSingleItems(items);
    if (feedback) feedback.textContent = result.ok
      ? items.length > 1 ? `Đã thêm nguyên liệu của ${name} vào giỏ.` : `Đã thêm ${name} vào giỏ.`
      : result.message;
  }

  // Bắt sự kiện trên vùng danh sách để nút mới sau khi lọc vẫn hoạt động.
  list.addEventListener('click', (event) => {
    const button = event.target.closest('[data-add-product]');
    if (!button || !list.contains(button) || button.disabled) return;
    const product = sourceProducts.find((item) => item.id === button.dataset.addProduct);
    if (!product || product.cartAvailable === false) return;
    const variantId = button.dataset.variantId ?? product.variantId;
    addSelection([{ productId: product.id, variantId, quantity: 1 }], product.name);
  });

  function showProducts() {
    list.setAttribute('aria-busy', 'false');
    if (searchButton) searchButton.disabled = false;
    initProductFilters({
      products: sourceProducts,
      renderProducts: (filtered, options) => {
        for (const button of groups?.querySelectorAll('button') ?? []) {
          button.setAttribute('aria-pressed', String(button.dataset.productGroup === category.value));
        }
        const render = showMaterials ? renderMaterials : renderProducts;
        render(filtered, {
          ...options,
          sort: sort.value,
          onAdd: addSelection,
          sampleMode,
          emptyMessage: sourceProducts.length === 0 ? 'Hiện chưa có sản phẩm.' : undefined,
        });
      },
      cartReady: true,
      detailReady: true,
      showAttributes: !showMaterials,
    });
    const anchor = document.getElementById(location.hash.slice(1));
    if (anchor) anchor.scrollIntoView();
  }

  async function loadProducts() {
    status.textContent = 'Đang tải sản phẩm…';
    retry.hidden = true;
    list.setAttribute('aria-busy', 'true');
    try {
      sourceProducts = (await fetchProductCards()).map(product => isGiftPackaging(product)
        ? { ...product, category: giftPackagingRetailCategory, saleUnit: `1 ${product.categoryLabel.toLowerCase()}` }
        : product);
    } catch {
      status.textContent = 'Không tải được danh sách sản phẩm. Vui lòng thử lại.';
      retry.hidden = false;
      list.setAttribute('aria-busy', 'false');
      return;
    }

    const materials = sourceProducts.filter(product => materialCategories.has(product.category));
    if (materials.length > 0) {
      const finished = sourceProducts.filter(product => !materialCategories.has(product.category));
      showMaterials = parameters.get('view') === 'materials';
      sourceProducts = showMaterials ? materials : finished;
      const finishedLink = views.querySelector('[data-catalog-finished]');
      const materialsLink = views.querySelector('[data-catalog-materials]');
      finishedLink.textContent = `Thành phẩm (${finished.length})`;
      const materialCount = materials.filter(product => !isYarn(product)).length + groupRetailYarn(materials).size;
      materialsLink.textContent = `Vật tư và dụng cụ (${materialCount})`;
      (showMaterials ? materialsLink : finishedLink).setAttribute('aria-current', 'page');
      views.hidden = false;
      if (showMaterials) {
        document.getElementById('products-title').textContent = 'Vật tư và dụng cụ đan móc';
        document.querySelector('[data-catalog-description]').textContent =
          'Mua lẻ len sợi, phụ liệu, dụng cụ và đồ gói quà của Lenly.';
        list.setAttribute('role', 'region');
        list.setAttribute('aria-label', 'Danh sách vật tư và dụng cụ');
      }
    }

    const categories = new Map();
    for (const product of sourceProducts) {
      const label = materialCategories.get(product.category) ?? product.categoryLabel;
      const group = categories.get(product.category) ?? { label, count: 0 };
      group.count += 1;
      categories.set(product.category, group);
    }
    if (showMaterials && categories.has('len-soi')) categories.get('len-soi').count = groupRetailYarn(materials).size;
    category.length = 1; // Giữ lựa chọn “Tất cả danh mục”.
    for (const [id, { label }] of categories) {
      const option = document.createElement('option');
      option.value = id;
      option.textContent = label;
      category.append(option);
    }
    const initialCategory = parameters.get('category') ?? location.hash.slice(1);
    if (categories.has(initialCategory)) category.value = initialCategory;
    if (categories.size > 0) addCategoryButtons(categories);
    status.textContent = sampleMode ? 'Bạn đang xem dữ liệu sản phẩm mẫu.' : '';
    showProducts();
    renderRecentlyViewed(sourceProducts);
  }

  retry.addEventListener('click', loadProducts);
  return loadProducts();
}

await initProductsPage();
