// Module này chỉ điều khiển hiệu ứng trên trang chủ Lenly.
const homepage = document.querySelector('.lenly-storefront');
const allowsMotion = window.matchMedia('(prefers-reduced-motion: no-preference)');

if (homepage && allowsMotion.matches) {
    // Tránh chạy lại hiệu ứng banner khi trình duyệt khôi phục vị trí cuộn sâu.
    if (window.scrollY < 80) {
        homepage.querySelector('.lenly-hero')?.classList.add('is-entering');
    }

    if ('IntersectionObserver' in window) {
        // Khi thẻ lọt vào vùng nhìn, CSS chạy hiệu ứng một lần rồi ngừng theo dõi.
        const observer = new IntersectionObserver((entries) => {
            for (const { isIntersecting, target } of entries) {
                if (!isIntersecting) continue;
                target.classList.add('is-revealed');
                observer.unobserve(target);
            }
        }, { threshold: 0.15 });

        function observeNewGroups(container) {
            const targets = container.querySelectorAll([
                '.lenly-section-heading',
                '.home-category-grid .home-category',
                '.home-product-grid .product-card',
                '.home-gift-panel',
                '.lenly-gift-details',
                '.lenly-story-panel',
            ].join(','));
            for (const target of targets) {
                if (!target.classList.contains('is-revealed') &&
                    target.getBoundingClientRect().bottom > 0) {
                    observer.observe(target);
                }
            }
        }

        observeNewGroups(homepage);

        // Module khuyến mãi có thể thay cả danh sách thẻ sau khi nhận phản hồi từ API.
        const products = homepage.querySelector('.home-product-grid');
        if (products && 'MutationObserver' in window) {
            new MutationObserver(() => observeNewGroups(products))
                .observe(products, { childList: true });
        }
    }
}
