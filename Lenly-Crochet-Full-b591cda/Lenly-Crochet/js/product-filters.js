import { products } from './products.js';
import { renderProducts } from './product-list.js';

const normalize = (value = '') => value.trim().toLowerCase()
  .normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/đ/g, 'd');
const colorLabels = variant => (variant.color || '').split(/,|\s+phối\s+/i).map(label => label.trim()).filter(Boolean);
const materials = product => (product.material || '').split(',').map(label => label.trim())
  .filter(Boolean).map(label => /cotton milk|milk cotton/.test(normalize(label)) ? 'Len Milk Cotton' : label);

// Gợi ý cho 15 mẫu Lenly. Độ khó xét theo số chi tiết, cách tạo dáng và công ráp.
const finishedProductTags = {
  'KC-001': { difficulty: 'intermediate', occasions: ['birthday', 'graduation'] },
  'KC-002': { difficulty: 'easy', occasions: ['birthday', 'graduation', 'anniversary'] },
  'KC-003': { difficulty: 'intermediate', occasions: ['birthday', 'anniversary'] },
  'KC-004': { difficulty: 'intermediate', occasions: ['birthday', 'graduation'] },
  'TL-001': { difficulty: 'advanced', occasions: ['birthday', 'anniversary'] },
  'TL-002': { difficulty: 'advanced', occasions: ['birthday', 'anniversary'] },
  'TL-003': { difficulty: 'intermediate', occasions: ['birthday'] },
  'TL-004': { difficulty: 'intermediate', occasions: ['birthday'] },
  'HL-001': { difficulty: 'intermediate', occasions: ['graduation', 'anniversary'] },
  'HL-002': { difficulty: 'advanced', occasions: ['birthday', 'graduation', 'anniversary'] },
  'HL-003': { difficulty: 'intermediate', occasions: ['birthday', 'graduation'] },
  'HL-004': { difficulty: 'easy', occasions: ['graduation', 'anniversary'] },
  'PK-001': { difficulty: 'easy', occasions: ['birthday'] },
  'PK-002': { difficulty: 'easy', occasions: ['birthday'] },
  'PK-003': { difficulty: 'intermediate', occasions: ['birthday', 'graduation'] },
};

function primaryColors(product) {
  const variants = product.variants?.length ? product.variants : [product];
  return variants.map(variant => {
    const color = colorLabels(variant)[0]?.toLocaleLowerCase('vi') ?? '';
    if (color === 'trắng kem') return 'Kem';
    const family = color.replace(/ (pastel|nhạt|đậm|nghệ|dâu)$/, '');
    return family.charAt(0).toLocaleUpperCase('vi') + family.slice(1);
  }).filter(Boolean);
}

/**
 * Lọc và sắp xếp danh sách sản phẩm mà không làm thay đổi mảng gốc.
 * @param {Array} list - Mảng sản phẩm ban đầu
 * @param {Object} options - Từ khóa, danh mục, thứ tự và các thuộc tính lọc
 * @returns {Array} Mảng sản phẩm mới đã lọc và sắp xếp
 */
export function filterAndSortProducts(list, {
  query = '', category = '', sort = 'default', color = '', material = '', size = '', range = '',
  primaryColor = '', occasion = '', promotion = '', difficulty = '',
} = {}) {
  if (!Array.isArray(list)) throw new TypeError('Danh sách sản phẩm phải là mảng.');
  
  // Tạo bản sao để không làm đổi thứ tự mảng gốc (products)
  let result = [...list];

  // 1. Lọc theo tên sản phẩm hoặc mã sản phẩm
  const trimmedQuery = normalize(query);
  if (trimmedQuery) {
    result = result.filter(p => 
      normalize(p.name).includes(trimmedQuery) ||
      normalize(p.id).includes(trimmedQuery)
    );
  }

  // 2. Lọc theo danh mục
  const trimmedCategory = category.trim();
  if (trimmedCategory) {
    result = result.filter(p => p.category === trimmedCategory);
  }

  if (color || material || size) {
    result = result.filter(product => {
      const variants = product.variants?.length ? product.variants : [product];
      const matchesMaterial = !material || materials(product).some(label => normalize(label) === material);
      return matchesMaterial && variants.some(variant =>
        (!color || colorLabels(variant).some(label => normalize(label) === color))
        && (!size || normalize(variant.size || '') === size));
    });
  }
  if (range) {
    const [minimum, maximum] = range.split('-');
    result = result.filter(product => {
      const price = product.salePrice ?? product.price;
      return price >= Number(minimum) && (!maximum || price <= Number(maximum));
    });
  }
  if (primaryColor) result = result.filter(product => primaryColors(product).includes(primaryColor));
  if (occasion) result = result.filter(product => finishedProductTags[product.id]?.occasions.includes(occasion));
  if (promotion === 'active') result = result.filter(product => product.promotionPercent > 0);
  if (difficulty) result = result.filter(product => finishedProductTags[product.id]?.difficulty === difficulty);

  // 3. Sắp xếp theo giá
  if (sort === 'price-asc') {
    result.sort((a, b) => (a.salePrice ?? a.price) - (b.salePrice ?? b.price));
  } else if (sort === 'price-desc') {
    result.sort((a, b) => (b.salePrice ?? b.price) - (a.salePrice ?? a.price));
  } else if (sort === 'name-asc') {
    result.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }
  // 'default' giữ nguyên thứ tự ban đầu

  return result;
}

/**
 * Khởi tạo bộ lọc và gắn sự kiện cho trang danh sách sản phẩm (products.html).
 * @param {Object} param0 - { products, renderProducts, cartReady, detailReady }
 */
export function initProductFilters({
  products: sourceProducts = products, renderProducts: render = renderProducts,
  cartReady = false, detailReady = false, showAttributes = true,
} = {}) {
  const searchInput = document.querySelector('[data-product-search]');
  const categorySelect = document.querySelector('[data-category-filter]');
  const sortSelect = document.querySelector('[data-sort-select]');
  const attributeFields = document.querySelector('[data-product-attribute-filters]');
  const attributes = showAttributes
    ? [...document.querySelectorAll('[data-product-attribute-filter]')]
    : [];
  if (attributeFields) attributeFields.hidden = !showAttributes;
  const primaryColorSelect = attributes.find(select => select.dataset.productAttributeFilter === 'primaryColor');
  if (primaryColorSelect) {
    const colors = [...new Set(sourceProducts.flatMap(primaryColors))];
    colors.sort((a, b) => a.localeCompare(b, 'vi'));
    for (const label of colors) {
      const option = document.createElement('option');
      option.value = label;
      option.textContent = label;
      primaryColorSelect.append(option);
    }
  }
  if (!searchInput || !categorySelect || !sortSelect) {
    return;
  }


  // Bỏ trạng thái disabled trên fieldset giao diện
  const fieldset = searchInput.closest('fieldset');
  if (fieldset) {
    fieldset.removeAttribute('disabled');
  }

  const handleUpdate = () => {
    const query = searchInput.value;
    const category = categorySelect.value;
    const sort = sortSelect.value;

    const values = Object.fromEntries(attributes.map(select => [select.dataset.productAttributeFilter, select.value]));
    const filtered = filterAndSortProducts(sourceProducts, { query, category, sort, ...values });
    render(filtered, { cartReady, detailReady });
  };

  searchInput.addEventListener('input', handleUpdate);
  categorySelect.addEventListener('change', handleUpdate);
  sortSelect.addEventListener('change', handleUpdate);
  for (const select of attributes) select.addEventListener('change', handleUpdate);

  document.querySelector('[data-reset-products]')?.addEventListener('click', () => {
    searchInput.value = '';
    categorySelect.value = '';
    sortSelect.value = 'default';
    for (const select of attributes) select.value = '';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  });

  // Render lần đầu khi khởi tạo
  handleUpdate();
}
